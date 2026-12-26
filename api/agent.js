// Generated from server/agent.ts by `pnpm build:api` — do not edit by hand.

// server/agent.ts
import { normalizeSuiAddress as normalizeSuiAddress2 } from "@mysten/sui/utils";

// server/agentCore.ts
import { neon } from "@neondatabase/serverless";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { isValidSuiAddress, normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
var env = globalThis.process?.env ?? {};
var REQUEST_TTL_MS = 15 * 60 * 1e3;
var SUI = normalizeStructTag("0x2::sui::SUI");
var migrated = false;
function db() {
  if (!env.SUISH_DATABASE_URL) throw new Error("not_configured");
  return neon(env.SUISH_DATABASE_URL);
}
async function migrate() {
  if (migrated) return;
  const sql = db();
  await sql`create table if not exists agent_keys (
    id text primary key, owner text not null, key_hash text not null unique, label text not null,
    policy jsonb not null, created_at timestamptz not null default now(), expires_at timestamptz not null,
    revoked_at timestamptz, last_used_at timestamptz)`;
  await sql`create index if not exists agent_keys_owner on agent_keys(owner)`;
  await sql`create table if not exists agent_requests (
    id text primary key, key_id text not null, owner text not null, idem text not null, kind text not null,
    intent jsonb not null, usd double precision not null default 0, status text not null default 'pending',
    digest text, error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    unique (key_id, idem))`;
  await sql`create index if not exists agent_requests_owner on agent_requests(owner, created_at desc)`;
  migrated = true;
}
async function expireOld(owner) {
  await db()`update agent_requests set status = 'expired', updated_at = now()
    where owner = ${owner} and status = 'pending' and created_at < now() - interval '15 minutes'`;
}
var enc = new TextEncoder();
var hexOf = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
var sha256 = async (s) => hexOf(await crypto.subtle.digest("SHA-256", enc.encode(s)));
function randomId(prefix, bytes = 12) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return prefix + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
var ownerMessage = (action, address, time, payloadHash) => `Suish \xB7 Yeti Connect
action: ${action}
address: ${address}
time: ${time}
payload: ${payloadHash}`;
async function verifyOwner(body) {
  if (!body.action || !body.address || !isValidSuiAddress(body.address) || typeof body.time !== "number" || typeof body.payload !== "string" || !body.signature) throw new Error("Bad request");
  if (Math.abs(Date.now() - body.time) > 5 * 6e4) throw new Error("Signature expired. Check your device clock.");
  if (body.payload.length > 2e4) throw new Error("Payload too large");
  const address = normalizeSuiAddress(body.address);
  const msg = ownerMessage(body.action, address, body.time, await sha256(body.payload));
  await verifyPersonalMessageSignature(enc.encode(msg), body.signature, { address, offline: true });
  return { address, payload: JSON.parse(body.payload || "{}") };
}
var normType = (t) => normalizeStructTag(t);
var COIN_TYPE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_]+$/;
function validatePolicy(p) {
  const o = p ?? {};
  const tokens = Array.isArray(o.tokens) ? o.tokens.filter((t) => typeof t === "string" && COIN_TYPE.test(t)).map(normType) : [];
  if (!tokens.length || tokens.length > 30) throw new Error("Pick 1\u201330 tokens the agent may use");
  const num = (v, lo, hi, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be between ${lo} and ${hi}`);
    return n;
  };
  const maxUsdPerRequest = num(o.maxUsdPerRequest, 1, 1e5, "Max per request");
  const maxUsdPerDay = num(o.maxUsdPerDay, maxUsdPerRequest, 1e6, "Max per day");
  const maxSlippageBps = Math.round(num(o.maxSlippageBps, 10, 500, "Max slippage (bps)"));
  const allowSend = o.allowSend === true;
  const sendTo = allowSend && Array.isArray(o.sendTo) ? o.sendTo.filter((a) => typeof a === "string" && isValidSuiAddress(a)).map((a) => normalizeSuiAddress(a)) : [];
  if (allowSend && (!sendTo.length || sendTo.length > 10)) throw new Error("Add 1\u201310 addresses the agent may send to");
  return { tokens: [...new Set(tokens)], maxUsdPerRequest, maxUsdPerDay, maxSlippageBps, allowSend, sendTo: [...new Set(sendTo)] };
}
var client = null;
var sui = () => client ??= new SuiGrpcClient({ network: "mainnet", baseUrl: "https://fullnode.mainnet.sui.io:443" });
var llamaKey = (t) => `sui:${normType(t) === SUI ? "0x2::sui::SUI" : normType(t)}`;
async function tokenFacts(types) {
  const out = {};
  const list = [...new Set(types.map(normType))];
  try {
    const r = await fetch(`https://coins.llama.fi/prices/current/${list.map(llamaKey).join(",")}`, { signal: AbortSignal.timeout(6e3) });
    const j = r.ok ? await r.json() : {};
    for (const t of list) {
      const c = j.coins?.[llamaKey(t)];
      out[t] = { price: c && typeof c.price === "number" && c.price > 0 ? c.price : null, symbol: c?.symbol ?? t.split("::").pop(), decimals: typeof c?.decimals === "number" ? c.decimals : null };
    }
  } catch {
    for (const t of list) out[t] = { price: null, symbol: t.split("::").pop(), decimals: null };
  }
  await Promise.all(
    list.filter((t) => out[t].decimals == null).map(async (t) => {
      try {
        const m = await sui().core.getCoinMetadata({ coinType: t });
        if (m.coinMetadata) out[t] = { ...out[t], decimals: m.coinMetadata.decimals, symbol: m.coinMetadata.symbol || out[t].symbol };
      } catch {
      }
    })
  );
  return out;
}
async function verifyExecution(owner, digest, intent, since) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest)) throw new Error("Bad digest");
  const res = await sui().core.getTransaction({ digest, include: { effects: true, balanceChanges: true, transaction: true } });
  const t = res.$kind === "Transaction" ? res.Transaction : res.FailedTransaction;
  const sender = t?.transaction?.sender ?? t?.sender;
  if (!sender || normalizeSuiAddress(sender) !== owner) throw new Error("That transaction wasn't sent by this wallet");
  if (res.$kind !== "Transaction" || !t.effects?.status?.success) throw new Error("That transaction failed on-chain");
  const coin = normType(intent.kind === "swap" ? intent.tokenIn : intent.coinType);
  const out = (t.balanceChanges ?? []).filter((c) => normalizeSuiAddress(c.address) === owner && normType(c.coinType) === coin && BigInt(c.amount) < 0n);
  if (!out.length) throw new Error("That transaction didn't spend the requested coin");
  if (t.timestamp && Number(t.timestamp) && Number(t.timestamp) < since.getTime() - 6e4) throw new Error("That transaction is older than the request");
}
var hits = /* @__PURE__ */ new Map();
function limited(key, perMinute) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 6e4);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5e3) hits.clear();
  return recent.length > perMinute;
}

// server/agent.ts
var ALLOWED = [/^https:\/\/suish\.vercel\.app$/, /^https:\/\/suish-[a-z0-9-]+-michaeljvianney-4611s-projects\.vercel\.app$/, /^https:\/\/suish\.wal\.app$/, /^http:\/\/localhost(:\d+)?$/];
var allowed = (o) => !!o && ALLOWED.some((re) => re.test(o));
var cors = (req) => {
  const o = req.headers.get("origin");
  return o && allowed(o) ? { "access-control-allow-origin": o, vary: "origin", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS" } : {};
};
var json = (req, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req) } });
function OPTIONS(req) {
  return new Response(null, { status: allowed(req.headers.get("origin")) ? 204 : 403, headers: cors(req) });
}
var TTL_HOURS = [1, 24, 24 * 7, 24 * 30];
async function POST(req) {
  const origin = req.headers.get("origin") ?? (req.headers.get("referer") ? new URL(req.headers.get("referer")).origin : null);
  if (!allowed(origin)) return json(req, { error: "Forbidden" }, 403);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  if (limited(`owner:${ip}`, 60)) return json(req, { error: "Too many requests, slow down." }, 429);
  const body = await req.json().catch(() => null);
  let owner, payload;
  try {
    ({ address: owner, payload } = await verifyOwner(body ?? {}));
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "Bad signature" }, 401);
  }
  try {
    await migrate();
    const sql = db();
    switch (body.action) {
      case "create_key": {
        const policy = validatePolicy(payload.policy);
        const label = String(payload.label ?? "").trim().slice(0, 40) || "My agent";
        const hours = Number(payload.ttlHours);
        if (!TTL_HOURS.includes(hours)) return json(req, { error: "Pick an expiry" }, 400);
        const live = await sql`select count(*)::int as n from agent_keys where owner = ${owner} and revoked_at is null and expires_at > now()`;
        if (Number(live[0].n) >= 10) return json(req, { error: "You can have up to 10 active agent keys. Revoke one first." }, 400);
        const id = randomId("ak_", 9);
        const credential = randomId("suish_ak_", 24);
        await sql`insert into agent_keys (id, owner, key_hash, label, policy, expires_at)
          values (${id}, ${owner}, ${await sha256(credential)}, ${label}, ${JSON.stringify(policy)}, now() + make_interval(hours => ${hours}))`;
        return json(req, { id, credential, label, policy });
      }
      case "list_keys": {
        const rows = await sql`select id, label, policy, created_at, expires_at, revoked_at, last_used_at from agent_keys where owner = ${owner} order by created_at desc limit 30`;
        return json(req, {
          keys: rows.map((r) => ({
            id: r.id,
            label: r.label,
            policy: r.policy,
            createdAt: r.created_at,
            expiresAt: r.expires_at,
            lastUsedAt: r.last_used_at,
            status: r.revoked_at ? "revoked" : new Date(r.expires_at).getTime() < Date.now() ? "expired" : "active"
          }))
        });
      }
      case "revoke_key": {
        if (payload.all === true) await sql`update agent_keys set revoked_at = now() where owner = ${owner} and revoked_at is null`;
        else await sql`update agent_keys set revoked_at = now() where owner = ${owner} and id = ${String(payload.id ?? "")} and revoked_at is null`;
        await sql`update agent_requests r set status = 'rejected', error = 'Key revoked', updated_at = now()
          from agent_keys k where r.key_id = k.id and k.owner = ${owner} and k.revoked_at is not null and r.status = 'pending'`;
        return json(req, { ok: true });
      }
      case "list_requests": {
        await expireOld(owner);
        const rows = await sql`select r.id, r.kind, r.intent, r.usd, r.status, r.digest, r.error, r.created_at, k.label, k.id as key_id, k.policy
          from agent_requests r join agent_keys k on k.id = r.key_id where r.owner = ${owner} order by r.created_at desc limit 40`;
        const types = [...new Set(rows.flatMap((r) => {
          const i = r.intent;
          return i.kind === "swap" ? [i.tokenIn, i.tokenOut] : [i.coinType];
        }))];
        const facts = types.length ? await tokenFacts(types) : {};
        return json(req, {
          requests: rows.map((r) => ({
            id: r.id,
            kind: r.kind,
            intent: r.intent,
            usd: Number(r.usd),
            status: r.status,
            digest: r.digest,
            error: r.error,
            createdAt: r.created_at,
            expiresAt: new Date(new Date(r.created_at).getTime() + REQUEST_TTL_MS).toISOString(),
            agent: { id: r.key_id, label: r.label, maxSlippageBps: r.policy.maxSlippageBps }
          })),
          symbols: Object.fromEntries(Object.entries(facts).map(([t, f]) => [t, f.symbol]))
        });
      }
      case "resolve_request": {
        await expireOld(owner);
        const id = String(payload.id ?? "");
        const rows = await sql`select id, intent, status, created_at from agent_requests where id = ${id} and owner = ${owner}`;
        const r = rows[0];
        if (!r) return json(req, { error: "Request not found" }, 404);
        if (r.status !== "pending") return json(req, { error: `This request is already ${r.status}` }, 409);
        const decision = payload.decision;
        if (decision === "reject") {
          await sql`update agent_requests set status = 'rejected', error = ${String(payload.reason ?? "Rejected by owner").slice(0, 200)}, updated_at = now() where id = ${id} and status = 'pending'`;
          return json(req, { ok: true, status: "rejected" });
        }
        if (decision === "failed") {
          await sql`update agent_requests set status = 'failed', error = ${String(payload.error ?? "Failed").slice(0, 300)}, updated_at = now() where id = ${id} and status = 'pending'`;
          return json(req, { ok: true, status: "failed" });
        }
        if (decision === "executed") {
          const digest = String(payload.digest ?? "");
          await verifyExecution(normalizeSuiAddress2(owner), digest, r.intent, new Date(r.created_at));
          await sql`update agent_requests set status = 'executed', digest = ${digest}, error = null, updated_at = now() where id = ${id} and status = 'pending'`;
          return json(req, { ok: true, status: "executed" });
        }
        return json(req, { error: "Unknown decision" }, 400);
      }
      default:
        return json(req, { error: "Unknown action" }, 400);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "failed";
    return json(req, { error: msg === "not_configured" ? "Yeti Connect isn't configured on this server." : msg }, msg === "not_configured" ? 503 : 400);
  }
}
export {
  OPTIONS,
  POST
};
