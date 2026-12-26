// Yeti Connect owner API (Vercel Function). Every call is signed by the owner's Sui key in Suish.
// Source of api/agent.js, bundled by `pnpm build:api`.
//
//   POST /api/agent  { action, address, time, payload: "<json>", signature }
//   actions: create_key, list_keys, revoke_key, list_requests, resolve_request

import { normalizeSuiAddress } from "@mysten/sui/utils";
import { db, expireOld, limited, migrate, randomId, REQUEST_TTL_MS, sha256, tokenFacts, validatePolicy, verifyExecution, verifyOwner, type Intent } from "./agentCore";

const ALLOWED = [/^https:\/\/suish\.vercel\.app$/, /^https:\/\/suish-[a-z0-9-]+-michaeljvianney-4611s-projects\.vercel\.app$/, /^https:\/\/suish\.wal\.app$/, /^http:\/\/localhost(:\d+)?$/];
const allowed = (o: string | null) => !!o && ALLOWED.some((re) => re.test(o));
const cors = (req: Request): Record<string, string> => {
  const o = req.headers.get("origin");
  return o && allowed(o) ? { "access-control-allow-origin": o, vary: "origin", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS" } : {};
};
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req) } });

export function OPTIONS(req: Request): Response {
  return new Response(null, { status: allowed(req.headers.get("origin")) ? 204 : 403, headers: cors(req) });
}

const TTL_HOURS = [1, 24, 24 * 7, 24 * 30];

export async function POST(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") ?? (req.headers.get("referer") ? new URL(req.headers.get("referer")!).origin : null);
  if (!allowed(origin)) return json(req, { error: "Forbidden" }, 403);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  if (limited(`owner:${ip}`, 60)) return json(req, { error: "Too many requests, slow down." }, 429);
  const body = await req.json().catch(() => null);
  let owner: string, payload: Record<string, unknown>;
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
        // The only time the credential is ever returned.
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
            status: r.revoked_at ? "revoked" : new Date(r.expires_at).getTime() < Date.now() ? "expired" : "active",
          })),
        });
      }
      case "revoke_key": {
        if (payload.all === true) await sql`update agent_keys set revoked_at = now() where owner = ${owner} and revoked_at is null`;
        else await sql`update agent_keys set revoked_at = now() where owner = ${owner} and id = ${String(payload.id ?? "")} and revoked_at is null`;
        // Revoking also cancels anything that key left waiting.
        await sql`update agent_requests r set status = 'rejected', error = 'Key revoked', updated_at = now()
          from agent_keys k where r.key_id = k.id and k.owner = ${owner} and k.revoked_at is not null and r.status = 'pending'`;
        return json(req, { ok: true });
      }
      case "list_requests": {
        await expireOld(owner);
        const rows = await sql`select r.id, r.kind, r.intent, r.usd, r.status, r.digest, r.error, r.created_at, k.label, k.id as key_id, k.policy
          from agent_requests r join agent_keys k on k.id = r.key_id where r.owner = ${owner} order by r.created_at desc limit 40`;
        const types = [...new Set(rows.flatMap((r) => { const i = r.intent as Intent; return i.kind === "swap" ? [i.tokenIn, i.tokenOut] : [i.coinType]; }))];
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
            agent: { id: r.key_id, label: r.label, maxSlippageBps: (r.policy as { maxSlippageBps: number }).maxSlippageBps },
          })),
          symbols: Object.fromEntries(Object.entries(facts).map(([t, f]) => [t, f.symbol])),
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
          await verifyExecution(normalizeSuiAddress(owner), digest, r.intent as Intent, new Date(r.created_at));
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
