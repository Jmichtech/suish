import {
  PredictPreflightError,
  PredictMoveError,
  cost,
  describePredictError,
  predict,
  snapStrike,
  type ActiveMarket,
} from "@mysten/deepbook-v3/predict";
import { getClient } from "../wallet/network";

/** DeepBook Predict on mainnet: binary "above / below" markets that settle on-chain via Pyth. */
let ext: ReturnType<typeof make> | null = null;
function make() {
  return getClient("mainnet").$extend(predict({ network: "mainnet" })).predict;
}
export const P = () => (ext ??= make());

export type Side = "up" | "down";
export type { ActiveMarket };

/** Hide rounds closing within a minute: too little time to quote, sign and land. */
const MIN_TIME_LEFT_MS = 60_000;

export async function tradeableMarkets(): Promise<ActiveMarket[]> {
  const all = await P().read.markets();
  const now = Date.now();
  return all
    .filter((m) => m.underlying && !m.mintPaused && m.referencePrice != null && Number(m.expiryMs) > now + MIN_TIME_LEFT_MS)
    .sort((a, b) => Number(a.expiryMs) - Number(b.expiryMs));
}

export interface Board {
  /** What the descriptor carries: the window's reference price, or a strike near even odds. */
  strike: number | "reference";
  strikeUsd: number;
  up: number;
  down: number;
}

/**
 * Prices for one market. Uses the window's reference price ("BTC above $X?") while its odds are
 * inside the entry band; once the price runs away from it, switches to a strike near 50/50.
 */
export async function boardFor(m: ActiveMarket): Promise<Board> {
  const base = { underlying: m.underlying!, expiryMs: m.expiryMs, marketId: m.id };
  const ref = await P().read.price({ ...base, strike: "reference" });
  if (ref.up >= 0.28 && ref.up <= 0.72) return { strike: "reference", strikeUsd: m.referencePrice!, ...ref };
  const pricer = await P().read.pricer(base);
  const atm = pricer.strikeAtProbability(0.5);
  if (atm == null) return { strike: "reference", strikeUsd: m.referencePrice!, ...ref };
  const strike = snapStrike(atm, m.admissionTickSize);
  return { strike, strikeUsd: strike, up: pricer.up(strike), down: pricer.down(strike) };
}

// ── Saved bets ────────────────────────────────────────────────────────────
// Filled orders live in the market's queue, not the account, and the SDK has no indexer,
// so Suish keeps each bet's record ID locally.

export interface Bet {
  key: string; // marketId:recordId
  marketId: string;
  recordId: string;
  underlying: string;
  expiryMs: string;
  strikeUsd: number;
  side: Side;
  /** What left the Predict balance: budget + order fee at placement, actual cost + fee once filled. */
  spent: number;
  orderFee: number;
  potentialPayout: number;
  digest: string;
  placedAt: number;
  status: "pending" | "filled" | "refunded" | "won" | "lost";
  orderId?: string;
  quantity?: number;
  payout?: number;
  note?: string;
}

const STORE = "suish.predict.bets.v1";

export function loadBets(owner: string): Bet[] {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) || "{}");
    return Array.isArray(all[owner]) ? all[owner] : [];
  } catch {
    return [];
  }
}

export function saveBets(owner: string, bets: Bet[]) {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) || "{}");
    all[owner] = bets.slice(0, 50);
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

const coords = (b: Bet) => ({ underlying: b.underlying, expiryMs: BigInt(b.expiryMs), marketId: b.marketId });

/** Move a bet forward: pending → filled/refunded → won/lost. Returns the bet unchanged if nothing new. */
export async function refreshBet(b: Bet): Promise<Bet> {
  const expired = Date.now() > Number(b.expiryMs);
  if (b.status === "pending") {
    const o = await P().read.order(coords(b), BigInt(b.recordId)).catch(() => null);
    const v = o?.view;
    if (v?.state === "filled") {
      return { ...b, status: "filled", orderId: v.position?.orderId.toString(), quantity: Number(v.quantityRaw) / 1e6, spent: Number(v.amountRaw) / 1e6 + b.orderFee };
    }
    if (v?.state === "refunded" || v?.state === "refunding") return { ...b, status: "refunded", note: v.reason.text };
    if (!o && expired) return { ...b, status: "filled", note: "Settled — check your Predict balance" };
    return b;
  }
  if (b.status === "filled" && expired) {
    const s = await P().read.settlement(coords(b)).catch(() => null);
    if (!s?.settled || s.settlementPriceRaw == null) return b;
    if (!b.orderId) {
      // No position id (filled after we stopped watching): decide by price alone.
      const won = b.side === "up" ? s.settlementPrice! > b.strikeUsd : s.settlementPrice! <= b.strikeUsd;
      return { ...b, status: won ? "won" : "lost", payout: won ? (b.quantity ?? b.potentialPayout) : 0, note: `Settled at $${s.settlementPrice!.toLocaleString()}` };
    }
    const raw = cost.settledPayout(BigInt(b.orderId), s.settlementPriceRaw, s.tickSizeRaw);
    const payout = Number(raw) / 1e6;
    return { ...b, status: payout > 0 ? "won" : "lost", payout, note: `Settled at $${s.settlementPrice!.toLocaleString()}` };
  }
  return b;
}

const PREFLIGHT_TEXT: Record<string, string> = {
  "past-cutoff": "Too close to the end of this round — pick the next one.",
  "entry-band": "The price moved too far. Refresh and try again.",
  "min-premium": "That bet is too small. Try at least $2.",
  paused: "This round is paused right now. Try another.",
  stuck: "Pricing is delayed for this round. Try again in a moment.",
  "market-cash": "This round is full. Try a smaller bet or the next round.",
  "queue-full": "Lots of orders right now. Try again in a few seconds.",
  "account-cap": "You've hit the order limit for this round.",
  fee: "Not enough USDC in your Predict balance.",
  "cost-above-payout": "Odds are too lopsided here. Pick the other side or the next round.",
  "not-live": "DeepBook Predict isn't taking orders right now.",
  retired: "DeepBook Predict was upgraded — Suish needs an update.",
};

export const preflightText = (code: string | null) => (code && PREFLIGHT_TEXT[code]) || `Order refused (${code ?? "unknown"}).`;

export function friendlyPredictError(e: unknown): string {
  if (e instanceof PredictPreflightError) return preflightText(e.code);
  if (e instanceof PredictMoveError) {
    const d = describePredictError(e);
    if (d) return d;
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/ELivePricingExpired|ETradeWindowClosed/.test(msg)) return "This round just closed — pick the next one.";
  if (/Stale|Unavailable/i.test(msg)) return "Price feed is catching up. Try again in a few seconds.";
  if (/InsufficientCoinBalance|insufficient/i.test(msg)) return "Not enough USDC or SUI for gas.";
  return msg.length > 160 ? `${msg.slice(0, 160)}…` : msg;
}
