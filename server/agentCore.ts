// Yeti Connect: let any AI agent (over MCP) ask the Suish wallet to do things, within limits the
// owner sets, with every action approved and signed by the owner in Suish ("Always ask").
//
// Trust model:
//  - The agent gets an expiring bearer key. Only its SHA-256 hash is stored. It never gets the
//    wallet key and can't sign anything; it can only read balances and file requests.
//  - Every request is checked against the key's policy (tokens, per-request and 24h USD caps,
//    slippage, send allowlist) before it reaches the owner's inbox.
//  - The owner manages keys and answers requests with fresh Sui signatures from their wallet.
//  - When the owner reports a request as done, the server looks the transaction up on Sui and
//    checks it was really sent by the owner and moved the requested coin.

import { neon } from "@neondatabase/serverless";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { isValidSuiAddress, normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {};

export const REQUEST_TTL_MS = 15 * 60 * 1000;
export const SUI = normalizeStructTag("0x2::sui::SUI");
export const APP_URL = "https://suish.vercel.app";

export interface Policy {
  /** Coin types the agent may trade or send (normalized). */
  tokens: string[];
  maxUsdPerRequest: number;
  maxUsdPerDay: number;
  maxSlippageBps: number;
  allowSend: boolean;
  /** Addresses the agent may send to (normalized). */
  sendTo: string[];
}

export type Intent =
  | { kind: "swap"; tokenIn: string; tokenOut: string; amount: string; decimals: number; slippageBps: number; reason?: string }
  | { kind: "send"; coinType: string; to: string; amount: string; decimals: number; reason?: string };

// ── Database ────────────────────────────────────────────────────────────
let migrated = false;
export function db() {
  if (!env.SUISH_DATABASE_URL) throw new Error("not_configured");
  return neon(env.SUISH_DATABASE_URL);
}
export async function migrate() {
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

/** Pending requests nobody answered in time become expired. */
export async function expireOld(owner: string) {
  await db()`update agent_requests set status = 'expired', updated_at = now()
    where owner = ${owner} and status = 'pending' and created_at < now() - interval '15 minutes'`;
}

// ── Crypto helpers ──────────────────────────────────────────────────────
const enc = new TextEncoder();
const hexOf = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string) => hexOf(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export function randomId(prefix: string, bytes = 12) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return prefix + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The exact text the owner's wallet signs for an owner action. Must match src/features/agent/api.ts. */
export const ownerMessage = (action: string, address: string, time: number, payloadHash: string) =>
  `Suish · Yeti Connect\naction: ${action}\naddress: ${address}\ntime: ${time}\npayload: ${payloadHash}`;

export async function verifyOwner(body: { action?: string; address?: string; time?: number; payload?: string; signature?: string }) {
  if (!body.action || !body.address || !isValidSuiAddress(body.address) || typeof body.time !== "number" || typeof body.payload !== "string" || !body.signature) throw new Error("Bad request");
  if (Math.abs(Date.now() - body.time) > 5 * 60_000) throw new Error("Signature expired. Check your device clock.");
  if (body.payload.length > 20_000) throw new Error("Payload too large");
  const address = normalizeSuiAddress(body.address);
  const msg = ownerMessage(body.action, address, body.time, await sha256(body.payload));
  await verifyPersonalMessageSignature(enc.encode(msg), body.signature, { address, offline: true } as never);
  return { address, payload: JSON.parse(body.payload || "{}") as Record<string, unknown> };
}

// ── Policy ──────────────────────────────────────────────────────────────
const normType = (t: string) => normalizeStructTag(t);
const COIN_TYPE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_]+$/;

export function validatePolicy(p: unknown): Policy {
  const o = (p ?? {}) as Record<string, unknown>;
  const tokens = Array.isArray(o.tokens) ? o.tokens.filter((t): t is string => typeof t === "string" && COIN_TYPE.test(t)).map(normType) : [];
  if (!tokens.length || tokens.length > 30) throw new Error("Pick 1–30 tokens the agent may use");
  const num = (v: unknown, lo: number, hi: number, name: string) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be between ${lo} and ${hi}`);
    return n;
  };
  const maxUsdPerRequest = num(o.maxUsdPerRequest, 1, 100_000, "Max per request");
  const maxUsdPerDay = num(o.maxUsdPerDay, maxUsdPerRequest, 1_000_000, "Max per day");
  const maxSlippageBps = Math.round(num(o.maxSlippageBps, 10, 500, "Max slippage (bps)"));
  const allowSend = o.allowSend === true;
  const sendTo = allowSend && Array.isArray(o.sendTo) ? o.sendTo.filter((a): a is string => typeof a === "string" && isValidSuiAddress(a)).map((a) => normalizeSuiAddress(a)) : [];
  if (allowSend && (!sendTo.length || sendTo.length > 10)) throw new Error("Add 1–10 addresses the agent may send to");
  return { tokens: [...new Set(tokens)], maxUsdPerRequest, maxUsdPerDay, maxSlippageBps, allowSend, sendTo: [...new Set(sendTo)] };
}

// ── Chain + prices ──────────────────────────────────────────────────────
let client: SuiGrpcClient | null = null;
export const sui = () => (client ??= new SuiGrpcClient({ network: "mainnet", baseUrl: "https://fullnode.mainnet.sui.io:443" }));

const llamaKey = (t: string) => `sui:${normType(t) === SUI ? "0x2::sui::SUI" : normType(t)}`;
/** USD price, symbol and decimals from DefiLlama (falls back to on-chain metadata for decimals). */
export async function tokenFacts(types: string[]): Promise<Record<string, { price: number | null; symbol: string; decimals: number | null }>> {
  const out: Record<string, { price: number | null; symbol: string; decimals: number | null }> = {};
  const list = [...new Set(types.map(normType))];
  try {
    const r = await fetch(`https://coins.llama.fi/prices/current/${list.map(llamaKey).join(",")}`, { signal: AbortSignal.timeout(6000) });
    const j = r.ok ? ((await r.json()) as { coins?: Record<string, { price?: number; symbol?: string; decimals?: number }> }) : {};
    for (const t of list) {
      const c = j.coins?.[llamaKey(t)];
      out[t] = { price: c && typeof c.price === "number" && c.price > 0 ? c.price : null, symbol: c?.symbol ?? t.split("::").pop()!, decimals: typeof c?.decimals === "number" ? c.decimals : null };
    }
  } catch {
    for (const t of list) out[t] = { price: null, symbol: t.split("::").pop()!, decimals: null };
  }
  await Promise.all(
    list
      .filter((t) => out[t].decimals == null)
      .map(async (t) => {
        try {
          const m = await sui().core.getCoinMetadata({ coinType: t });
          if (m.coinMetadata) out[t] = { ...out[t], decimals: m.coinMetadata.decimals, symbol: m.coinMetadata.symbol || out[t].symbol };
        } catch {
          /* unknown coin */
        }
      }),
  );
  return out;
}

export function toRaw(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error("Amount must be a plain positive number like 12.5");
  const [w, f = ""] = amount.split(".");
  if (f.length > decimals) throw new Error(`Too many decimals (max ${decimals})`);
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Check the owner's reported digest on Sui: sent by the owner, succeeded, moved the right coin. */
export async function verifyExecution(owner: string, digest: string, intent: Intent, since: Date) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest)) throw new Error("Bad digest");
  const res = await sui().core.getTransaction({ digest, include: { effects: true, balanceChanges: true, transaction: true } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t: any = res.$kind === "Transaction" ? res.Transaction : res.FailedTransaction;
  const sender = t?.transaction?.sender ?? t?.sender;
  if (!sender || normalizeSuiAddress(sender) !== owner) throw new Error("That transaction wasn't sent by this wallet");
  if (res.$kind !== "Transaction" || !t.effects?.status?.success) throw new Error("That transaction failed on-chain");
  const coin = normType(intent.kind === "swap" ? intent.tokenIn : intent.coinType);
  const out = (t.balanceChanges ?? []).filter((c: { address: string; coinType: string; amount: string }) => normalizeSuiAddress(c.address) === owner && normType(c.coinType) === coin && BigInt(c.amount) < 0n);
  if (!out.length) throw new Error("That transaction didn't spend the requested coin");
  if (t.timestamp && Number(t.timestamp) && Number(t.timestamp) < since.getTime() - 60_000) throw new Error("That transaction is older than the request");
}

// ── Rate limiting (per instance) ────────────────────────────────────────
const hits = new Map<string, number[]>();
export function limited(key: string, perMinute: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > perMinute;
}

export const describe = (i: Intent, symbols: Record<string, string>) =>
  i.kind === "swap" ? `Swap ${i.amount} ${symbols[i.tokenIn] ?? "?"} → ${symbols[i.tokenOut] ?? "?"}` : `Send ${i.amount} ${symbols[i.coinType] ?? "?"} to ${i.to.slice(0, 6)}…${i.to.slice(-4)}`;
