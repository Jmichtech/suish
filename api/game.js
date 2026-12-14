// Generated from server/game.ts by `pnpm build:api` — do not edit by hand.

// server/game.ts
import { neon } from "@neondatabase/serverless";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";

// src/features/game/sim.ts
var STEP = 1 / 120;
var GROUND = 238;
var PLAYER_X = 70;
var R = 15;
var GRAVITY = 1900;
var JUMP_V = -640;
var SPAWN_X = 760;
var MAX_STEPS = 120 * 60 * 60;
function seedFrom(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function isoWeek(d = /* @__PURE__ */ new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
var ARC = { 1: [0], 2: [0, 0], 3: [0, 14, 0] };
var Sim = class {
  s;
  step = 0;
  dist = 0;
  speed = 230;
  flakes = 0;
  y = GROUND - R;
  vy = 0;
  jumps = 0;
  dead = false;
  obstacles = [];
  items = [];
  /** Things that happened since the renderer last drained them (for particles/sounds). */
  events = [];
  nextGap = 320;
  constructor(seed) {
    this.s = seed >>> 0;
  }
  /** mulberry32 → [0, 1) */
  rand() {
    this.s = this.s + 1831565813 >>> 0;
    let t = this.s;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  get score() {
    return Math.floor(this.dist / 10) + this.flakes * 10;
  }
  get time() {
    return this.step * STEP;
  }
  /** Jump (double-jump allowed). Returns whether the jump happened. */
  press() {
    if (this.dead || this.jumps >= 2) return false;
    this.vy = JUMP_V * (this.jumps === 0 ? 1 : 0.85);
    this.jumps++;
    this.events.push({ kind: "jump" });
    return true;
  }
  tick() {
    if (this.dead) return;
    this.step++;
    const t = this.step * STEP;
    this.speed = Math.min(620, 230 + t * 9);
    const dx = this.speed * STEP;
    this.dist += dx;
    this.vy += GRAVITY * STEP;
    this.y += this.vy * STEP;
    if (this.y >= GROUND - R) {
      if (this.vy > 300) this.events.push({ kind: "land" });
      this.y = GROUND - R;
      this.vy = 0;
      this.jumps = 0;
    }
    this.nextGap -= dx;
    if (this.nextGap <= 0) this.spawn(t);
    for (const o of this.obstacles) o.x -= dx;
    for (const f of this.items) f.x -= dx;
    this.obstacles = this.obstacles.filter((o) => o.x + o.w > -40);
    this.items = this.items.filter((f) => f.x > -20 && !f.taken);
    const px = PLAYER_X;
    const py = this.y;
    for (const o of this.obstacles) {
      const top = GROUND - o.h;
      const pad = o.kind === "tree" ? 6 : 4;
      const cx = Math.max(o.x + pad, Math.min(px, o.x + o.w - pad));
      const cy = Math.max(top + pad, Math.min(py, GROUND));
      const ddx = px - cx;
      const ddy = py - cy;
      if (ddx * ddx + ddy * ddy < (R - 3) * (R - 3)) {
        this.dead = true;
        this.events.push({ kind: "dead" });
        return;
      }
    }
    for (const f of this.items) {
      const ddx = px - f.x;
      const ddy = py - f.y;
      if (ddx * ddx + ddy * ddy < (R + 9) * (R + 9)) {
        f.taken = true;
        this.flakes++;
        this.events.push({ kind: "flake", x: f.x, y: f.y });
      }
    }
  }
  spawn(t) {
    const roll = this.rand();
    const kind = roll < 0.45 ? "rock" : roll < 0.85 ? "tree" : "ice";
    const o = kind === "rock" ? { x: SPAWN_X, w: 26 + this.rand() * 14, h: 18 + this.rand() * 10, kind } : kind === "tree" ? { x: SPAWN_X, w: 26, h: 44 + this.rand() * 18, kind } : { x: SPAWN_X, w: 54 + this.rand() * 20, h: 8, kind };
    this.obstacles.push(o);
    const pair = this.rand();
    if (t > 20 && pair < 0.25) this.obstacles.push({ x: o.x + o.w + 34, w: 24, h: 20, kind: "rock" });
    if (this.rand() < 0.7) {
      const n = 1 + Math.floor(this.rand() * 3);
      const fy = GROUND - 70 - this.rand() * 60;
      for (let i = 0; i < n; i++) this.items.push({ x: o.x + o.w / 2 - 22 + i * 22, y: fy - ARC[n][i], taken: false });
    }
    this.nextGap = 210 + this.speed * 0.35 + this.rand() * 260;
  }
};
function replay(r) {
  const sim = new Sim(seedFrom(r.week));
  let p = 0;
  const limit = Math.min(r.steps, MAX_STEPS);
  while (!sim.dead && sim.step < limit) {
    while (p < r.presses.length && r.presses[p] === sim.step) {
      sim.press();
      p++;
    }
    sim.tick();
  }
  return { score: sim.score, flakes: sim.flakes, dead: sim.dead, steps: sim.step };
}
function validReplay(r) {
  const x = r;
  if (!x || x.v !== 1 || typeof x.week !== "string" || !Number.isInteger(x.steps) || x.steps < 1 || x.steps > MAX_STEPS) return false;
  if (!Array.isArray(x.presses) || x.presses.length > x.steps) return false;
  let prev = -1;
  for (const s of x.presses) {
    if (!Number.isInteger(s) || s < prev || s >= x.steps) return false;
    prev = s;
  }
  return true;
}

// server/game.ts
var env = globalThis.process?.env ?? {};
var MAX_SESSION_MS = 70 * 60 * 1e3;
var AGGREGATOR = "https://aggregator.walrus-mainnet.walrus.space";
var ALLOWED = [
  /^https:\/\/suish\.vercel\.app$/,
  /^https:\/\/suish-[a-z0-9-]+-michaeljvianney-4611s-projects\.vercel\.app$/,
  /^https:\/\/suish\.wal\.app$/,
  /^http:\/\/localhost(:\d+)?$/
];
function originOf(req) {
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
var allowed = (o) => !!o && ALLOWED.some((re) => re.test(o));
function cors(req) {
  const o = req.headers.get("origin");
  return o && allowed(o) ? { "access-control-allow-origin": o, vary: "origin", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" } : {};
}
var json = (req, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req) } });
var hits = /* @__PURE__ */ new Map();
function limited(key, perMinute) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 6e4);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5e3) hits.clear();
  return recent.length > perMinute;
}
var hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(data) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.GAME_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}
async function replayHash(r) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.week}|${r.steps}|${r.presses.join(",")}`))).slice(0, 32);
}
var scoreMessage = (score, flakes, steps, hash, token) => `Lofi Run score ${score} flakes ${flakes} steps ${steps} replay ${hash} session ${token}`;
var walrusMessage = (blobId, week) => `Lofi Run record replay on Walrus ${blobId} week ${week}`;
var migrated = false;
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
async function verifySig(message, signature, address) {
  await verifyPersonalMessageSignature(new TextEncoder().encode(message), signature, { address, offline: true });
}
function OPTIONS(req) {
  return new Response(null, { status: allowed(req.headers.get("origin")) ? 204 : 403, headers: cors(req) });
}
async function GET(req) {
  const url = new URL(req.url);
  const week = url.searchParams.get("week") || isoWeek();
  try {
    const sql = db();
    await migrate();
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
      prize: env.LOFI_WEEKLY_PRIZE ?? null
    });
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "failed" }, 500);
  }
}
async function POST(req) {
  if (!allowed(originOf(req))) return json(req, { error: "Forbidden" }, 403);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  const body = await req.json().catch(() => null);
  if (!body || !isValidSuiAddress(body.address ?? "")) return json(req, { error: "Bad request" }, 400);
  if (!env.GAME_SECRET) return json(req, { error: "not_configured" }, 503);
  const address = normalizeSuiAddress(body.address);
  if (body.action === "start") {
    if (limited(`s:${ip}`, 40)) return json(req, { error: "Too many runs \u2014 slow down a bit." }, 429);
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
    if (r.steps * STEP * 1e3 > elapsed + 2e3) return json(req, { error: "That run finished faster than real time." }, 400);
    const out = replay(r);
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
      const mine = rows[0]?.replay;
      if (!mine) return json(req, { error: "No score of yours this week." }, 404);
      const res = await fetch(`${AGGREGATOR}/v1/blobs/${encodeURIComponent(blobId)}`);
      if (!res.ok) return json(req, { error: `Walrus returned ${res.status}` }, 502);
      const onWalrus = await res.json().catch(() => null);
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
export {
  GET,
  OPTIONS,
  POST,
  replayHash,
  scoreMessage,
  walrusMessage
};
