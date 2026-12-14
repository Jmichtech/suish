// Lofi Run weekly leaderboard (Vercel Function + Neon Postgres).
// Source of api/game.js — bundled with esbuild (`pnpm build:api`) so the shared, deterministic
// game simulation (src/features/game/sim.ts) runs on the server exactly as in the browser.
//
// Anti-cheat:
//  1. "start" hands out a session token (address + start time, HMAC-signed by the server).
//  2. "submit" carries the run's REPLAY (jump inputs per step). The server re-simulates it on the
//     week's course and only accepts the score the replay actually produces. The run can't have
//     been played faster than real time since the session started, and the player's Sui key must
//     sign the exact score + replay hash.
//  3. The weekly #1 can store their record run on Walrus; the server checks the blob matches.

import { neon } from "@neondatabase/serverless";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";
import { STEP, isoWeek, replay as runReplay, validReplay, type Replay } from "../src/features/game/sim";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {};

const MAX_SESSION_MS = 70 * 60 * 1000;
const AGGREGATOR = "https://aggregator.walrus-mainnet.walrus.space";

const ALLOWED = [
  /^https:\/\/suish\.vercel\.app$/,
  /^https:\/\/suish-[a-z0-9-]+-michaeljvianney-4611s-projects\.vercel\.app$/,
  /^https:\/\/suish\.wal\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];

function originOf(req: Request): string | null {
  const origin = req.headers.get("origin");
  if (origin) return origin;
  const ref = req.headers.get("referer");
  if (!ref) return null;
  try {
    return new URL(ref).origin;
  } catch {
    return null;
  }
}
const allowed = (o: string | null) => !!o && ALLOWED.some((re) => re.test(o));

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin");
  return o && allowed(o) ? { "access-control-allow-origin": o, vary: "origin", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" } : {};
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req) } });

const hits = new Map<string, number[]>();
function limited(key: string, perMinute: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > perMinute;
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.GAME_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

/** Short hash of a replay's inputs, included in the signed score message. */
export async function replayHash(r: Replay): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.week}|${r.steps}|${r.presses.join(",")}`))).slice(0, 32);
}

export const scoreMessage = (score: number, flakes: number, steps: number, hash: string, token: string) =>
  `Lofi Run score ${score} flakes ${flakes} steps ${steps} replay ${hash} session ${token}`;
export const walrusMessage = (blobId: string, week: string) => `Lofi Run record replay on Walrus ${blobId} week ${week}`;

let migrated = false;
function db() {
  if (!env.SUISH_DATABASE_URL) throw new Error("not_configured");
  return neon(env.SUISH_DATABASE_URL);
}
async function migrate() {
  if (migrated) return;
  const sql = db();
  await sql`alter table lofi_scores add column if not exists replay jsonb`;
  await sql`alter table lofi_scores add column if not exists walrus_blob text`;
  migrated = true;
}

async function verifySig(message: string, signature: string, address: string) {
  await verifyPersonalMessageSignature(new TextEncoder().encode(message), signature, { address, offline: true } as never);
}

export function OPTIONS(req: Request): Response {
  return new Response(null, { status: allowed(req.headers.get("origin")) ? 204 : 403, headers: cors(req) });
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const week = url.searchParams.get("week") || isoWeek();
  try {
    const sql = db();
    await migrate();

    // The week's #1 run, for ghost races.
    if (url.searchParams.get("ghost")) {
      const rows = await sql`select address, score, replay, walrus_blob from lofi_scores where week = ${week} and replay is not null order by score desc, updated_at asc limit 1`;
      const r = rows[0];
      return json(req, r ? { week, address: r.address, score: Number(r.score), replay: r.replay, walrusBlob: r.walrus_blob ?? null } : { week, replay: null });
    }

    const me = url.searchParams.get("address");
    const top = await sql`select address, score, flakes, walrus_blob from lofi_scores where week = ${week} order by score desc, updated_at asc limit 20`;
    let mine = null;
    if (me && isValidSuiAddress(me)) {
      const addr = normalizeSuiAddress(me);
      const rows = await sql`
        select score, (select count(*) + 1 from lofi_scores b where b.week = ${week} and b.score > a.score) as rank
        from lofi_scores a where a.week = ${week} and a.address = ${addr}`;
      if (rows[0]) mine = { score: Number(rows[0].score), rank: Number(rows[0].rank) };
    }
    return json(req, {
      week,
      top: top.map((r) => ({ address: r.address, score: Number(r.score), flakes: Number(r.flakes), onWalrus: !!r.walrus_blob })),
      mine,
      prize: env.LOFI_WEEKLY_PRIZE ?? null,
    });
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "failed" }, 500);
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!allowed(originOf(req))) return json(req, { error: "Forbidden" }, 403);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  const body = await req.json().catch(() => null);
  if (!body || !isValidSuiAddress(body.address ?? "")) return json(req, { error: "Bad request" }, 400);
  if (!env.GAME_SECRET) return json(req, { error: "not_configured" }, 503);
  const address = normalizeSuiAddress(body.address);

  if (body.action === "start") {
    if (limited(`s:${ip}`, 40)) return json(req, { error: "Too many runs — slow down a bit." }, 429);
    const ts = Date.now();
    const token = `${ts}.${(await hmac(`${address}.${ts}`)).slice(0, 32)}`;
    return json(req, { token, week: isoWeek() });
  }

  if (body.action === "submit") {
    if (limited(`p:${ip}`, 20)) return json(req, { error: "Too many submissions." }, 429);
    const r = body.replay;
    if (!validReplay(r)) return json(req, { error: "Bad replay" }, 400);
    const week = isoWeek();
    if (r.week !== week) return json(req, { error: "That run was on last week's course." }, 400);

    const token = String(body.token ?? "");
    const [tsStr, mac] = token.split(".");
    const ts = Number(tsStr);
    if (!ts || mac !== (await hmac(`${address}.${ts}`)).slice(0, 32)) return json(req, { error: "Invalid session" }, 400);
    const elapsed = Date.now() - ts;
    if (elapsed > MAX_SESSION_MS) return json(req, { error: "Session expired" }, 400);
    // A run can't be played faster than real time.
    if (r.steps * STEP * 1000 > elapsed + 2_000) return json(req, { error: "That run finished faster than real time." }, 400);

    const out = runReplay(r);
    if (!out.dead || out.steps !== r.steps) return json(req, { error: "Replay doesn't end the way it should." }, 400);
    if (Number(body.score) !== out.score || Number(body.flakes) !== out.flakes) return json(req, { error: "Score doesn't match the replay." }, 400);

    try {
      await verifySig(scoreMessage(out.score, out.flakes, r.steps, await replayHash(r), token), String(body.signature ?? ""), address);
    } catch {
      return json(req, { error: "Signature check failed" }, 401);
    }

    try {
      const sql = db();
      await migrate();
      const stored = JSON.stringify(r);
      await sql`
        insert into lofi_scores (address, week, score, flakes, replay) values (${address}, ${week}, ${out.score}, ${out.flakes}, ${stored}::jsonb)
        on conflict (address, week) do update
          set score = excluded.score, flakes = excluded.flakes, replay = excluded.replay, walrus_blob = null, updated_at = now()
          where excluded.score > lofi_scores.score`;
      const rows = await sql`select count(*) + 1 as rank from lofi_scores where week = ${week} and score > ${out.score}`;
      return json(req, { ok: true, week, rank: Number(rows[0].rank), score: out.score, verified: true });
    } catch (e) {
      return json(req, { error: e instanceof Error ? e.message : "failed" }, 500);
    }
  }

  // The player stored their best run of the week on Walrus: check it and remember the blob id.
  if (body.action === "walrus") {
    if (limited(`w:${ip}`, 10)) return json(req, { error: "Slow down." }, 429);
    const blobId = String(body.blobId ?? "");
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(blobId)) return json(req, { error: "Bad blob id" }, 400);
    const week = isoWeek();
    try {
      await verifySig(walrusMessage(blobId, week), String(body.signature ?? ""), address);
    } catch {
      return json(req, { error: "Signature check failed" }, 401);
    }
    try {
      const sql = db();
      await migrate();
      const rows = await sql`select replay from lofi_scores where address = ${address} and week = ${week}`;
      const mine = rows[0]?.replay as Replay | undefined;
      if (!mine) return json(req, { error: "No score of yours this week." }, 404);
      const res = await fetch(`${AGGREGATOR}/v1/blobs/${encodeURIComponent(blobId)}`);
      if (!res.ok) return json(req, { error: `Walrus returned ${res.status}` }, 502);
      const onWalrus = (await res.json().catch(() => null)) as { replay?: Replay } | null;
      const w = onWalrus?.replay;
      if (!w || w.week !== mine.week || w.steps !== mine.steps || w.presses.join(",") !== mine.presses.join(",")) {
        return json(req, { error: "That Walrus blob doesn't match your best run." }, 400);
      }
      await sql`update lofi_scores set walrus_blob = ${blobId} where address = ${address} and week = ${week}`;
      return json(req, { ok: true });
    } catch (e) {
      return json(req, { error: e instanceof Error ? e.message : "failed" }, 500);
    }
  }

  return json(req, { error: "Unknown action" }, 400);
}
