import type { Transaction } from "@mysten/sui/transactions";
import type { Keypair } from "@mysten/sui/cryptography";
import { getAftermath } from "./aftermath";
import { getClient } from "../wallet/network";

/**
 * Limit and recurring (DCA) orders, run by Aftermath's keepers.
 * The order holds your coins in an on-chain object; a keeper swaps them when your price is hit
 * (limit) or on schedule (recurring). Cancelling returns what's left.
 */

type Af = Awaited<ReturnType<typeof getAftermath>>;
export type LimitOrderObject = Awaited<ReturnType<ReturnType<Af["LimitOrders"]>["getPastLimitOrders"]>>[number];
export type DcaOrderObject = Awaited<ReturnType<ReturnType<Af["Dca"]>["getPastDcaOrders"]>>[number];

const TERMS = "Aftermath Terms and Conditions";
const authCache = new Map<string, Promise<{ bytes: string; signature: string }>>();

/**
 * Aftermath's reusable sign-in: a signature over the fixed text "Aftermath Terms and Conditions".
 * It moves no funds; it only proves to Aftermath's order service that this wallet is asking.
 * Kept in memory for the session.
 */
export function termsAuth(kp: Keypair, address: string) {
  let p = authCache.get(address);
  if (!p) {
    p = kp.signPersonalMessage(new TextEncoder().encode(TERMS)).then(({ bytes, signature }) => ({ bytes, signature }));
    p.catch(() => authCache.delete(address));
    authCache.set(address, p);
  }
  return p;
}

export async function fetchOrders(address: string, kp: Keypair) {
  const af = await getAftermath();
  const lo = af.LimitOrders();
  const dca = af.Dca();
  const auth = await termsAuth(kp, address);
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
  const [limitActive, limitPast, dcaActive, dcaPast] = await Promise.all([
    safe(lo.getActiveLimitOrders({ walletAddress: address, ...auth })),
    safe(lo.getPastLimitOrders({ walletAddress: address })),
    safe(dca.getActiveDcaOrders({ walletAddress: address })),
    safe(dca.getPastDcaOrders({ walletAddress: address })),
  ]);
  return { limitActive, limitPast, dcaActive, dcaPast };
}

export async function minLimitOrderUsd(): Promise<number | null> {
  try {
    return (await (await getAftermath()).LimitOrders().getMinOrderSizeUsd()) ?? null;
  } catch {
    return null;
  }
}

/** Free dry run. Nothing is signed or spent. */
async function simulate(tx: Transaction, owner: string) {
  tx.setSenderIfNotSet(owner);
  const sim = await getClient("mainnet").core.simulateTransaction({ transaction: tx, include: { effects: true, events: true, balanceChanges: true } });
  const t = sim.$kind === "Transaction" ? sim.Transaction : sim.FailedTransaction;
  return { ok: sim.$kind === "Transaction" && t.status.success, error: t.status.error?.message, events: t.events ?? [] };
}

/** Every integer that appears anywhere in the simulated events. */
function eventNumbers(events: { json: Record<string, unknown> | null }[]): bigint[] {
  const out: bigint[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string" && /^\d{1,40}n?$/.test(v)) out.push(BigInt(v.replace(/n$/, "")));
    else if (typeof v === "number" && Number.isInteger(v) && v >= 0) out.push(BigInt(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  events.forEach((e) => walk(e.json));
  return out;
}

const near = (a: bigint, b: bigint) => b > 0n && (a > b ? a - b : b - a) * 100n <= b; // within 1%

/**
 * Build a limit order and prove, by a free dry run, that it asks for the amount the user set.
 * `price` is "1 sell coin = price buy coins" in whole tokens. Aftermath's rate field isn't
 * documented as whole-token or raw units, so we try both and only accept the one whose
 * dry-run event shows the right minimum output. If neither checks out, nothing is placed.
 */
export async function buildLimitOrder(inputs: {
  owner: string;
  sellType: string;
  buyType: string;
  sellRaw: bigint;
  sellDecimals: number;
  buyDecimals: number;
  price: number;
  expiryMs: number;
}): Promise<{ tx: Transaction; minOutRaw: bigint }> {
  const { owner, sellType, buyType, sellRaw, sellDecimals, buyDecimals, price, expiryMs } = inputs;
  if (!(price > 0)) throw new Error("Enter a price");
  const lo = (await getAftermath()).LimitOrders();
  const sellHuman = Number(sellRaw) / 10 ** sellDecimals;
  const minOutRaw = BigInt(Math.floor(sellHuman * price * 10 ** buyDecimals));
  const human = 1 / price; // sell tokens per 1 buy token
  const raw = human * 10 ** (sellDecimals - buyDecimals);
  const tried: string[] = [];
  for (const rate of human === raw ? [human] : [human, raw]) {
    const tx = await lo.getCreateLimitOrderTx({
      walletAddress: owner,
      allocateCoinType: sellType,
      allocateCoinAmount: sellRaw,
      buyCoinType: buyType,
      expiryDurationMs: expiryMs,
      outputToInputExchangeRate: rate,
      isSponsoredTx: false,
    });
    const sim = await simulate(tx, owner);
    if (!sim.ok) throw new Error(sim.error ? `Dry run failed: ${sim.error}` : "Dry run failed");
    const nums = eventNumbers(sim.events);
    if (nums.some((n) => near(n, minOutRaw))) return { tx, minOutRaw };
    tried.push(String(rate));
    if (import.meta.env.DEV) console.debug("[limit] rate", rate, "events", sim.events.map((e) => e.json));
  }
  throw new Error("Couldn't confirm the order's price in a dry run, so it wasn't placed. Nothing was spent.");
}

/** Build a recurring buy (DCA) and dry-run it first. */
export async function buildDcaOrder(inputs: {
  owner: string;
  sellType: string;
  buyType: string;
  totalRaw: bigint;
  orders: number;
  everyMs: number;
  slippageBps: number;
}): Promise<Transaction> {
  const { owner, sellType, buyType, totalRaw, orders, everyMs, slippageBps } = inputs;
  if (orders < 2 || orders > 255) throw new Error("Choose between 2 and 255 orders");
  const perOrder = totalRaw / BigInt(orders);
  if (perOrder <= 0n) throw new Error("Amount too small for that many orders");
  const tx = await (await getAftermath()).Dca().getCreateDcaOrderTx({
    walletAddress: owner,
    allocateCoinType: sellType,
    allocateCoinAmount: perOrder * BigInt(orders),
    buyCoinType: buyType,
    frequencyMs: everyMs,
    tradesAmount: orders,
    delayTimeMs: 0,
    maxAllowableSlippageBps: slippageBps,
    coinPerTradeAmount: perOrder,
    isSponsoredTx: false,
  });
  const sim = await simulate(tx, owner);
  if (!sim.ok) throw new Error(sim.error ? `Dry run failed: ${sim.error}` : "Dry run failed");
  return tx;
}

export async function cancelOrders(kind: "limit" | "dca", ids: string[], address: string, kp: Keypair): Promise<boolean> {
  const af = await getAftermath();
  const auth = await termsAuth(kp, address);
  const body = { walletAddress: address, ...auth, orderObjectIds: ids };
  return kind === "limit" ? af.LimitOrders().cancelLimitOrder(body) : af.Dca().closeDcaOrder(body);
}

export const toBig = (v: unknown) => {
  try {
    return BigInt(String(v ?? 0).replace(/n$/, ""));
  } catch {
    return 0n;
  }
};

export function friendlyOrderError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/2034|signature/i.test(msg)) return "Aftermath couldn't verify the wallet signature. Try again.";
  if (/2007/.test(msg)) return "Too many orders. Use 255 or fewer.";
  if (/2008|2009/.test(msg)) return "Aftermath's dry run rejected this order. Check the amount and balance.";
  if (/min/i.test(msg) && /size|usd/i.test(msg)) return "Order is below Aftermath's minimum size.";
  if (/fetch|network|Failed to/i.test(msg)) return "Couldn't reach Aftermath. Try again.";
  return msg;
}
