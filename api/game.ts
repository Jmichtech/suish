// Lofi Run weekly leaderboard (Vercel Function + Neon Postgres).
//
// Anti-cheat is deliberately simple:
//  1. "start" hands out a session token (address + start time, HMAC-signed by the server).
//  2. "submit" checks the token, that the score is reachable in the time since start, and that
//     the player's Sui key signed the exact score message. Best score per address per week wins.
// It stops casual tampering, not a determined attacker — prizes stay small and are reviewed by hand.

import { neon } from "@neondatabase/serverless";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {};

const MAX_POINTS_PER_SEC = 75; // top speed is ~62 distance points/s plus snowflakes
const MAX_FLAKES_PER_SEC = 3;
const MAX_SESSION_MS = 60 * 60 * 1000;
const MIN_SESSION_MS = 2_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const hits = new Map<string, number[]>();
function limited(key: string, perMinute: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > perMinute;
}

/** ISO week like "2026-W50" (UTC). Weeks run Monday → Sunday. */
function isoWeek(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.GAME_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const scoreMessage = (score: number, flakes: number, token: string) => `Lofi Run score ${score} flakes ${flakes} session ${token}`;

function db() {
  if (!env.SUISH_DATABASE_URL) throw new Error("not_configured");
  return neon(env.SUISH_DATABASE_URL);
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const week = url.searchParams.get("week") || isoWeek();
  const me = url.searchParams.get("address");
  try {
    const sql = db();
    const top = await sql`select address, score, flakes from lofi_scores where week = ${week} order by score desc, updated_at asc limit 20`;
    let mine = null;
    if (me && isValidSuiAddress(me)) {
      const addr = normalizeSuiAddress(me);
      const rows = await sql`
        select score, (select count(*) + 1 from lofi_scores b where b.week = ${week} and b.score > a.score) as rank
        from lofi_scores a where a.week = ${week} and a.address = ${addr}`;
      if (rows[0]) mine = { score: Number(rows[0].score), rank: Number(rows[0].rank) };
    }
    return json({ week, top: top.map((r) => ({ address: r.address, score: Number(r.score), flakes: Number(r.flakes) })), mine, prize: env.LOFI_WEEKLY_PRIZE ?? null });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "failed" }, 500);
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!allowedOrigin(req)) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "content-type": "application/json" } });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  const body = await req.json().catch(() => null);
  if (!body || !isValidSuiAddress(body.address ?? "")) return json({ error: "Bad request" }, 400);
  if (!env.GAME_SECRET) return json({ error: "not_configured" }, 503);
  const address = normalizeSuiAddress(body.address);

  if (body.action === "start") {
    if (limited(`s:${ip}`, 40)) return json({ error: "Too many runs — slow down a bit." }, 429);
    const ts = Date.now();
    const token = `${ts}.${(await hmac(`${address}.${ts}`)).slice(0, 32)}`;
    return json({ token });
  }

  if (body.action === "submit") {
    if (limited(`p:${ip}`, 20)) return json({ error: "Too many submissions." }, 429);
    const score = Number(body.score);
    const flakes = Number(body.flakes);
    const token = String(body.token ?? "");
    if (!Number.isInteger(score) || !Number.isInteger(flakes) || score < 0 || flakes < 0) return json({ error: "Bad score" }, 400);

    const [tsStr, mac] = token.split(".");
    const ts = Number(tsStr);
    if (!ts || mac !== (await hmac(`${address}.${ts}`)).slice(0, 32)) return json({ error: "Invalid session" }, 400);
    const elapsed = Date.now() - ts;
    if (elapsed < MIN_SESSION_MS || elapsed > MAX_SESSION_MS) return json({ error: "Session expired" }, 400);
    const secs = elapsed / 1000;
    if (score > secs * MAX_POINTS_PER_SEC + 50 || flakes > secs * MAX_FLAKES_PER_SEC + 3 || flakes * 10 > score) {
      return json({ error: "That score doesn't add up for the time played." }, 400);
    }

    try {
      await verifyPersonalMessageSignature(new TextEncoder().encode(scoreMessage(score, flakes, token)), String(body.signature ?? ""), { address, offline: true } as never);
    } catch {
      return json({ error: "Signature check failed" }, 401);
    }

    const week = isoWeek();
    try {
      const sql = db();
      await sql`
        insert into lofi_scores (address, week, score, flakes) values (${address}, ${week}, ${score}, ${flakes})
        on conflict (address, week) do update
          set score = excluded.score, flakes = excluded.flakes, updated_at = now()
          where excluded.score > lofi_scores.score`;
      const rows = await sql`select count(*) + 1 as rank from lofi_scores where week = ${week} and score > ${score}`;
      return json({ ok: true, week, rank: Number(rows[0].rank) });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "failed" }, 500);
    }
  }

  return json({ error: "Unknown action" }, 400);
}

// Only accept browser calls from Suish itself (production, its preview deploys, local dev).
// This doesn't stop a determined script (headers can be faked), but it stops other websites
// from quietly using our AI key or leaderboard from their visitors' browsers.
const ALLOWED = [/^https:\/\/suish\.vercel\.app$/, /^https:\/\/suish-[a-z0-9-]+-michaeljvianney-4611s-projects\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/];

function allowedOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) return ALLOWED.some((re) => re.test(origin));
  // Same-origin GETs may omit Origin; fall back to the referer.
  const ref = req.headers.get("referer");
  if (!ref) return false;
  try {
    return ALLOWED.some((re) => re.test(new URL(ref).origin));
  } catch {
    return false;
  }
}
