import { PerpetualsOrderSide, type PerpetualsAccount, type PerpetualsAccountCap, type PerpetualsMarket, type PerpetualsPosition } from "aftermath-ts-sdk";
import { demoPerpsAccount, isDemo } from "../demo/demo";
import type { Transaction } from "@mysten/sui/transactions";
import { USDC_TYPE } from "./tokens";
import { getAftermath } from "./aftermath";

export type { PerpetualsAccount, PerpetualsMarket, PerpetualsPosition };
export { PerpetualsOrderSide };

export const COLLATERAL = USDC_TYPE;
export const USDC_DECIMALS = 6;
export const SLIPPAGE = 0.01;


const perps = async () => (await getAftermath()).Perpetuals();

/** Base ticker, e.g. "BTC" (Aftermath's raw base symbol can be the pair, "BTCUSD"). */
export const marketBase = (m: PerpetualsMarket) => {
  const meta = m.metadata?.symbol?.trim();
  if (meta) return meta.toUpperCase();
  const raw = m.marketParams.baseAssetSymbol.toUpperCase();
  return raw.length > 4 && raw.endsWith("USD") ? raw.slice(0, -3) : raw;
};
export const marketSymbol = (m: PerpetualsMarket) => `${marketBase(m)}-PERP`;
/** Long name, e.g. "Bitcoin" or "Costco". */
export const marketName = (m: PerpetualsMarket) => m.metadata?.displayName?.trim() || null;
export const marketCategory = (m: PerpetualsMarket) => m.metadata?.category?.trim() || null;
/** Aftermath's own logo for the market (they ship one for every listing, stocks included). */
export const marketImage = (m: PerpetualsMarket) => {
  const img = m.metadata?.image?.trim();
  if (!img) return null;
  if (img.startsWith("https://")) return img;
  if (img.startsWith("/")) return `https://aftermath.finance${img}`;
  return null;
};

export async function fetchMarkets(): Promise<PerpetualsMarket[]> {
  const p = await perps();
  const { markets } = await p.getAllMarkets({ collateralCoinType: COLLATERAL });
  const live = markets.filter((m) => m.indexPrice > 0);
  // getAllMarkets has no display metadata (names, categories, logos); getMarkets does.
  try {
    const { markets: withMeta } = await p.getMarkets({ marketIds: live.map((m) => m.marketId) });
    const byId = new Map(withMeta.map((m) => [m.marketId, m]));
    return live.map((m) => byId.get(m.marketId) ?? m);
  } catch {
    return live;
  }
}

export async function fetchAccount(walletAddress: string): Promise<{ cap: PerpetualsAccountCap | null; account: PerpetualsAccount | null }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (isDemo()) return demoPerpsAccount() as any;
  const p = await perps();
  const { accountCaps } = await p.getOwnedAccountCaps({ walletAddress, collateralCoinTypes: [COLLATERAL] });
  const cap = accountCaps.find((c) => !c.isAgent) ?? accountCaps[0];
  if (!cap) return { cap: null, account: null };
  const { account } = await p.getAccount({ accountCap: cap });
  return { cap, account };
}

// Tiny nudge absorbs float error (0.29 * 1e6 = 289999.99999999994) without ever rounding a real amount up.
const toRaw = (usdc: number) => BigInt(Math.floor(usdc * 10 ** USDC_DECIMALS + 1e-6));

/** First deposit: creates the perps account and funds it in one transaction. */
export async function onboardTx(walletAddress: string, usdc: number): Promise<Transaction> {
  const { tx } = await (await perps()).getOnboardTx({ walletAddress, collateralCoinType: COLLATERAL, depositAmount: toRaw(usdc) });
  return tx;
}

export async function depositTx(account: PerpetualsAccount, usdc: number): Promise<Transaction> {
  return (await account.getDepositCollateralTx({ depositAmount: toRaw(usdc) })).tx;
}

export async function withdrawTx(account: PerpetualsAccount, usdc: number): Promise<Transaction> {
  return (await account.getWithdrawCollateralTx({ withdrawAmount: toRaw(usdc) })).tx;
}

/** Preview, then build a market order. Size is in base asset units. */
export async function marketOrderTx(inputs: {
  account: PerpetualsAccount;
  market: PerpetualsMarket;
  side: PerpetualsOrderSide;
  baseSize: number;
  leverage: number;
  reduceOnly?: boolean;
}): Promise<{ tx: Transaction; executionPrice: number }> {
  const { account, market, side, leverage, reduceOnly = false } = inputs;
  const size = market.roundToValidSizeBigInt({ size: inputs.baseSize, floor: true });
  if (size <= 0n) throw new Error("Size is below the minimum lot");
  const preview = await account.getPlaceMarketOrderPreview({ marketId: market.marketId, side, size, leverage, reduceOnly });
  if ("error" in preview) throw new Error(preview.error);
  const { tx } = await account.getPlaceMarketOrderTx({
    marketId: market.marketId,
    side,
    size,
    leverage,
    reduceOnly,
    slippage: SLIPPAGE,
    collateralChange: preview.collateralChange,
    hasPosition: preview.hasPosition,
    cancelSlTp: preview.cancelSlTp,
  });
  return { tx, executionPrice: preview.executionPrice };
}

export function positionView(p: PerpetualsPosition, market?: PerpetualsMarket) {
  const base = p.baseAssetAmount;
  const price = market?.indexPrice ?? 0;
  const entry = base !== 0 ? Math.abs(p.quoteAssetNotionalAmount / base) : 0;
  return {
    long: base > 0,
    size: Math.abs(base),
    entry,
    price,
    valueUsd: Math.abs(base) * price,
    pnlUsd: (price - entry) * base,
    margin: p.collateral * (market?.collateralPrice ?? 1),
  };
}

export function friendlyError(e: unknown): string {
  const err = e as { message?: string };
  const msg = err?.message || "Something went wrong";
  if (/fetch|network|Failed to fetch/i.test(msg)) return "Couldn't reach Aftermath. Check your connection and try again.";
  return msg;
}

export type ChartInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
const INTERVAL_MS: Record<ChartInterval, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 };
export const CHART_INTERVALS = Object.keys(INTERVAL_MS) as ChartInterval[];
export const intervalMs = (i: ChartInterval) => INTERVAL_MS[i];

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** OHLCV candles for a market, oldest first (about `bars` of them). */
export async function fetchCandles(marketId: string, interval: ChartInterval, bars = 160): Promise<Candle[]> {
  const to = Date.now();
  const from = to - INTERVAL_MS[interval] * bars;
  const { candles } = await (await perps()).getMarketCandleHistory({ marketId, fromTimestamp: from, toTimestamp: to, resolution: interval });
  const byTime = new Map<number, Candle>();
  for (const c of candles ?? []) {
    const ts = Number(c.timestamp);
    if (!Number.isFinite(ts) || !(c.close > 0)) continue;
    const time = Math.floor((ts > 1e12 ? ts : ts * 1000) / 1000);
    byTime.set(time, { time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** 24h change, high, low and volume (USD) from hourly candles. */
export async function fetch24h(marketId: string, price: number) {
  const c = await fetchCandles(marketId, "1h", 24);
  if (!c.length) return null;
  const open = c[0].open;
  return {
    change: open > 0 && price > 0 ? (price - open) / open : null,
    high: Math.max(price, ...c.map((x) => x.high)),
    low: Math.min(...[price, ...c.map((x) => x.low)].filter((x) => x > 0)),
    volumeUsd: c.reduce((s, x) => s + x.volume * x.close, 0),
  };
}
