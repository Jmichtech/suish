// Yeti Connect MCP server (Vercel Function): any MCP client connects with an agent key from Suish.
// Source of api/mcp.js, bundled by `pnpm build:api`.
//
// Streamable HTTP, stateless: POST JSON-RPC 2.0 to /api/mcp with `Authorization: Bearer <key>`.
// Responses are plain JSON (no SSE). GET is not supported (no server-initiated messages).

import { isValidSuiAddress, normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";
import { APP_URL, db, describe, expireOld, limited, migrate, REQUEST_TTL_MS, sha256, sui, toRaw, tokenFacts, type Intent, type Policy } from "./agentCore";

const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26"];
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-expose-headers": "mcp-protocol-version",
};
const reply = (body: unknown, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { ...(body == null ? {} : { "content-type": "application/json" }), "cache-control": "no-store", ...CORS } });

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
export function GET(): Response {
  return new Response(JSON.stringify({ error: "This MCP server is stateless: POST JSON-RPC requests. See https://suish.vercel.app (Settings → Yeti Connect)." }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST, OPTIONS", ...CORS },
  });
}

interface KeyRow {
  id: string;
  owner: string;
  label: string;
  policy: Policy;
  expires_at: string;
}

async function authenticate(req: Request): Promise<KeyRow | null> {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(suish_ak_[A-Za-z0-9_-]{20,64})$/);
  if (!m) return null;
  await migrate();
  const rows = await db()`update agent_keys set last_used_at = now()
    where key_hash = ${await sha256(m[1])} and revoked_at is null and expires_at > now()
    returning id, owner, label, policy, expires_at`;
  return (rows[0] as KeyRow | undefined) ?? null;
}

// ── Tools ───────────────────────────────────────────────────────────────
const idem = { type: "string", description: "Unique id for this request (a UUID). Retrying with the same id never creates a duplicate.", minLength: 8, maxLength: 64 };
const TOOLS = [
  {
    name: "suish_get_capability",
    description: "Read what this agent key may do: the owner's Sui address, allowed tokens, USD limits, max slippage, send allowlist and expiry. Every action is approved and signed by the owner in Suish ('Always ask'). Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "suish_get_portfolio",
    description: "Read the owner's Sui wallet balances with USD values.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "suish_request_swap",
    description:
      "Ask the owner to swap tokens. The request appears in the owner's Suish inbox; they review a simulated preview and sign (or reject). Suish finds the best route (Aftermath or Cetus) when they approve. Returns a request id; poll suish_get_request for the result. Requests expire after 15 minutes.",
    inputSchema: {
      type: "object",
      properties: {
        tokenIn: { type: "string", description: "Coin type to sell, e.g. 0x2::sui::SUI. Must be in the allowed tokens." },
        tokenOut: { type: "string", description: "Coin type to buy. Must be in the allowed tokens." },
        amount: { type: "string", description: "Amount of tokenIn in whole units, e.g. \"2.5\"." },
        slippageBps: { type: "integer", description: "Max slippage in basis points (50 = 0.5%). Defaults to 50, capped by the key's limit.", minimum: 1, maximum: 500 },
        reason: { type: "string", description: "One short sentence shown to the owner explaining why.", maxLength: 200 },
        idempotencyKey: idem,
      },
      required: ["tokenIn", "tokenOut", "amount", "idempotencyKey"],
      additionalProperties: false,
    },
  },
  {
    name: "suish_request_send",
    description: "Ask the owner to send tokens to an address on this key's send allowlist. Only available if the owner allowed sends. Same approval flow as swaps.",
    inputSchema: {
      type: "object",
      properties: {
        coinType: { type: "string", description: "Coin type to send. Must be in the allowed tokens." },
        to: { type: "string", description: "Recipient Sui address. Must be on the key's send allowlist." },
        amount: { type: "string", description: "Amount in whole units, e.g. \"10\"." },
        reason: { type: "string", maxLength: 200 },
        idempotencyKey: idem,
      },
      required: ["coinType", "to", "amount", "idempotencyKey"],
      additionalProperties: false,
    },
  },
  {
    name: "suish_get_request",
    description: "Read one of this key's requests: pending, executed (with the Sui transaction digest), rejected, failed or expired.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "suish_list_requests",
    description: "List this key's recent requests, newest first.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
];

class ToolError extends Error {}
const ok = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data });
const fail = (msg: string) => ({ content: [{ type: "text", text: msg }], isError: true });

function view(r: Record<string, unknown>) {
  const created = new Date(r.created_at as string);
  return {
    id: r.id,
    kind: r.kind,
    intent: r.intent,
    usdValue: Math.round(Number(r.usd) * 100) / 100,
    status: r.status,
    digest: r.digest ?? null,
    explorer: r.digest ? `https://suiscan.xyz/mainnet/tx/${r.digest}` : null,
    error: r.error ?? null,
    createdAt: created.toISOString(),
    expiresAt: new Date(created.getTime() + REQUEST_TTL_MS).toISOString(),
  };
}

async function fileRequest(key: KeyRow, idemKey: unknown, intent: Intent, types: string[]) {
  if (typeof idemKey !== "string" || idemKey.length < 8 || idemKey.length > 64) throw new ToolError("idempotencyKey is required (use a UUID).");
  const sql = db();
  const existing = await sql`select * from agent_requests where key_id = ${key.id} and idem = ${idemKey}`;
  if (existing[0]) return ok({ ...view(existing[0]), note: "Already filed with this idempotencyKey." });

  const facts = await tokenFacts(types);
  const coin = intent.kind === "swap" ? intent.tokenIn : intent.coinType;
  const f = facts[coin];
  if (!f || f.decimals == null) throw new ToolError(`Unknown token ${coin}.`);
  intent.decimals = f.decimals;
  const raw = toRaw(intent.amount, f.decimals);
  if (raw <= 0n) throw new ToolError("Amount must be greater than 0.");
  if (f.price == null) throw new ToolError(`No USD price for ${f.symbol}, so the spending limits can't be checked. Choose a priced token.`);
  const usd = (Number(raw) / 10 ** f.decimals) * f.price;
  if (usd > key.policy.maxUsdPerRequest) throw new ToolError(`That's about $${usd.toFixed(2)}, over this key's limit of $${key.policy.maxUsdPerRequest} per request.`);

  // The owner must actually hold it (keep some SUI back for gas).
  const bal = await sui().core.getBalance({ owner: key.owner, coinType: coin });
  const have = BigInt(bal.balance.balance);
  const reserve = coin === normalizeStructTag("0x2::sui::SUI") ? 20_000_000n : 0n;
  if (raw + reserve > have) throw new ToolError(`Not enough ${f.symbol}: the wallet has ${(Number(have) / 10 ** f.decimals).toLocaleString("en-US", { maximumFractionDigits: 6 })}.`);

  await expireOld(key.owner);
  const day = await sql`select coalesce(sum(usd), 0) as total from agent_requests where key_id = ${key.id} and status in ('pending', 'executed') and created_at > now() - interval '24 hours'`;
  const used = Number(day[0].total);
  if (used + usd > key.policy.maxUsdPerDay) throw new ToolError(`That would take this key to $${(used + usd).toFixed(2)} in 24h, over its daily limit of $${key.policy.maxUsdPerDay}.`);
  const pendingCount = await sql`select count(*)::int as n from agent_requests where key_id = ${key.id} and status = 'pending'`;
  if (Number(pendingCount[0].n) >= 5) throw new ToolError("This key already has 5 requests waiting for the owner. Wait for them to be answered.");

  const id = `rq_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const rows = await sql`insert into agent_requests (id, key_id, owner, idem, kind, intent, usd)
    values (${id}, ${key.id}, ${key.owner}, ${idemKey}, ${intent.kind}, ${JSON.stringify(intent)}, ${usd})
    on conflict (key_id, idem) do nothing returning *`;
  const row = rows[0] ?? (await sql`select * from agent_requests where key_id = ${key.id} and idem = ${idemKey}`)[0];
  const symbols = Object.fromEntries(Object.entries(facts).map(([t, x]) => [t, x.symbol]));
  return ok({ ...view(row), summary: describe(intent, symbols), next: `Waiting for the owner to review and sign in Suish (${APP_URL}). Poll suish_get_request with this id.` });
}

const asType = (v: unknown, name: string) => {
  if (typeof v !== "string" || !/^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_]+$/.test(v)) throw new ToolError(`${name} must be a coin type like 0x2::sui::SUI.`);
  return normalizeStructTag(v);
};

async function callTool(key: KeyRow, name: string, args: Record<string, unknown>) {
  const p = key.policy;
  const sql = db();
  switch (name) {
    case "suish_get_capability": {
      const facts = await tokenFacts(p.tokens);
      return ok({
        approvalMode: "always_ask",
        owner: key.owner,
        label: key.label,
        expiresAt: new Date(key.expires_at).toISOString(),
        allowedTokens: p.tokens.map((t) => ({ coinType: t, symbol: facts[t]?.symbol, decimals: facts[t]?.decimals, priceUsd: facts[t]?.price })),
        maxUsdPerRequest: p.maxUsdPerRequest,
        maxUsdPerDay: p.maxUsdPerDay,
        maxSlippageBps: p.maxSlippageBps,
        sends: p.allowSend ? { allowedRecipients: p.sendTo } : "not allowed",
        note: "You can only read and file requests. The owner reviews a simulated preview and signs every action in Suish; you never get keys.",
      });
    }
    case "suish_get_portfolio": {
      const { balances } = await sui().core.listBalances({ owner: key.owner, limit: 50 });
      const nonzero = balances.filter((b) => BigInt(b.balance) > 0n);
      const facts = await tokenFacts(nonzero.map((b) => b.coinType));
      const rows = nonzero
        .map((b) => {
          const f = facts[normalizeStructTag(b.coinType)];
          const amount = f?.decimals != null ? Number(b.balance) / 10 ** f.decimals : null;
          return { coinType: normalizeStructTag(b.coinType), symbol: f?.symbol ?? b.coinType.split("::").pop(), amount, usdValue: amount != null && f?.price ? Math.round(amount * f.price * 100) / 100 : null, tradableByThisKey: p.tokens.includes(normalizeStructTag(b.coinType)) };
        })
        .sort((a, b) => (b.usdValue ?? 0) - (a.usdValue ?? 0));
      return ok({ owner: key.owner, totalUsd: Math.round(rows.reduce((s, r) => s + (r.usdValue ?? 0), 0) * 100) / 100, balances: rows });
    }
    case "suish_request_swap": {
      const tokenIn = asType(args.tokenIn, "tokenIn");
      const tokenOut = asType(args.tokenOut, "tokenOut");
      if (tokenIn === tokenOut) throw new ToolError("tokenIn and tokenOut must differ.");
      for (const t of [tokenIn, tokenOut]) if (!p.tokens.includes(t)) throw new ToolError(`${t} isn't in this key's allowed tokens. Call suish_get_capability.`);
      const slippageBps = args.slippageBps == null ? Math.min(50, p.maxSlippageBps) : Math.round(Number(args.slippageBps));
      if (!(slippageBps >= 1) || slippageBps > p.maxSlippageBps) throw new ToolError(`slippageBps must be between 1 and ${p.maxSlippageBps} for this key.`);
      const intent: Intent = { kind: "swap", tokenIn, tokenOut, amount: String(args.amount ?? ""), decimals: 0, slippageBps, reason: typeof args.reason === "string" ? args.reason.slice(0, 200) : undefined };
      return fileRequest(key, args.idempotencyKey, intent, [tokenIn, tokenOut]);
    }
    case "suish_request_send": {
      if (!p.allowSend) throw new ToolError("The owner didn't allow sends for this key.");
      const coinType = asType(args.coinType, "coinType");
      if (!p.tokens.includes(coinType)) throw new ToolError(`${coinType} isn't in this key's allowed tokens.`);
      if (typeof args.to !== "string" || !isValidSuiAddress(args.to)) throw new ToolError("to must be a Sui address.");
      const to = normalizeSuiAddress(args.to);
      if (!p.sendTo.includes(to)) throw new ToolError("That address isn't on this key's send allowlist.");
      if (to === key.owner) throw new ToolError("Can't send to the owner's own address.");
      const intent: Intent = { kind: "send", coinType, to, amount: String(args.amount ?? ""), decimals: 0, reason: typeof args.reason === "string" ? args.reason.slice(0, 200) : undefined };
      return fileRequest(key, args.idempotencyKey, intent, [coinType]);
    }
    case "suish_get_request": {
      await expireOld(key.owner);
      const rows = await sql`select * from agent_requests where id = ${String(args.id ?? "")} and key_id = ${key.id}`;
      if (!rows[0]) throw new ToolError("No request with that id for this key.");
      return ok(view(rows[0]));
    }
    case "suish_list_requests": {
      await expireOld(key.owner);
      const limit = Math.min(50, Math.max(1, Math.round(Number(args.limit ?? 20)) || 20));
      const rows = await sql`select * from agent_requests where key_id = ${key.id} order by created_at desc limit ${limit}`;
      return ok({ requests: rows.map(view) });
    }
    default:
      throw new ToolError(`Unknown tool ${name}`);
  }
}

// ── JSON-RPC ────────────────────────────────────────────────────────────
type Msg = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const rpcErr = (id: Msg["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(key: KeyRow, m: Msg) {
  const isNotification = m.id === undefined;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return isNotification ? null : rpcErr(m.id, -32600, "Invalid request");
  if (isNotification) return null; // notifications/initialized etc.
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return {
        jsonrpc: "2.0",
        id: m.id,
        result: {
          protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "suish-yeti-connect", title: "Suish · Yeti Connect", version: "1.0.0" },
          instructions: "Suish is a self-custody Sui wallet. You can read the owner's balances and file swap/send requests within this key's limits. The owner approves and signs every action in Suish. Call suish_get_capability first.",
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id: m.id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id: m.id, result: { tools: TOOLS } };
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      if (!TOOLS.some((t) => t.name === name)) return rpcErr(m.id, -32602, `Unknown tool: ${name}`);
      if (limited(`tool:${key.id}`, 30)) return { jsonrpc: "2.0", id: m.id, result: fail("Rate limited: max 30 tool calls a minute per key.") };
      try {
        const result = await callTool(key, name, (m.params?.arguments ?? {}) as Record<string, unknown>);
        return { jsonrpc: "2.0", id: m.id, result };
      } catch (e) {
        return { jsonrpc: "2.0", id: m.id, result: fail(e instanceof ToolError || e instanceof Error ? e.message : "Something went wrong") };
      }
    }
    default:
      return rpcErr(m.id, -32601, `Method not found: ${m.method}`);
  }
}

export async function POST(req: Request): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  if (limited(`mcp:${ip}`, 120)) return reply(rpcErr(null, -32000, "Too many requests"), 429);
  const text = await req.text();
  if (text.length > 64_000) return reply(rpcErr(null, -32600, "Request too large"), 413);
  let body: Msg | Msg[];
  try {
    body = JSON.parse(text);
  } catch {
    return reply(rpcErr(null, -32700, "Parse error"), 400);
  }
  let key: KeyRow | null;
  try {
    key = await authenticate(req);
  } catch (e) {
    const msg = e instanceof Error && e.message === "not_configured" ? "Yeti Connect isn't configured on this server." : "Server error";
    return reply(rpcErr(Array.isArray(body) ? null : body.id, -32000, msg), 503);
  }
  if (!key) {
    return new Response(JSON.stringify(rpcErr(Array.isArray(body) ? null : body.id, -32001, "Unauthorized: missing, expired or revoked agent key. Create one in Suish → Settings → Yeti Connect.")), {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="suish"', ...CORS },
    });
  }
  const msgs = Array.isArray(body) ? body.slice(0, 20) : [body];
  const out = (await Promise.all(msgs.map((m) => handle(key!, m)))).filter((x) => x !== null);
  if (!out.length) return reply(null, 202);
  return reply(Array.isArray(body) ? out : out[0]);
}
