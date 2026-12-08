import { BluefinProSdk, BluefinRequestSigner, makeSigner, OrderSide, OrderTimeInForce, OrderType, type Market, type TickerResponse, type Account, type Position } from "@bluefin-exchange/pro-sdk";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import type { Keypair } from "@mysten/sui/cryptography";
import { getClient } from "../wallet/network";

export type { Market, TickerResponse, Account, Position };
export { OrderSide };

export const E9 = 1_000_000_000;
export const fromE9 = (v?: string | number | null) => (v == null || v === "" ? 0 : Number(v) / E9);

/** Convert a decimal to an E9 string, snapped down to a step (also E9). */
export function toE9(value: number, stepE9?: string): string {
  let raw = BigInt(Math.floor(value * E9));
  if (stepE9) {
    const step = BigInt(stepE9);
    if (step > 0n) raw = (raw / step) * step;
  }
  return raw.toString();
}

const mainnet = () => getClient("mainnet");

// Bluefin's API doesn't accept cross-origin browser requests, so calls go through
// same-origin proxy paths (see vercel.json / vite.config.mts).
const hosts = () => {
  const o = window.location.origin;
  return { authHost: `${o}/bf/auth`, apiHost: `${o}/bf/api`, tradeHost: `${o}/bf/trade` };
};

// Read-only client for public market data (never logs in).
let publicSdk: BluefinProSdk | null = null;
export function getPublicSdk(): BluefinProSdk {
  if (!publicSdk) {
    const throwaway = new Ed25519Keypair();
    publicSdk = new BluefinProSdk(new BluefinRequestSigner(makeSigner(throwaway, false)), "mainnet", mainnet(), {
      disableLoginPromptOnLogout: true,
      ...hosts(),
    });
  }
  return publicSdk;
}

// One authenticated client per account address.
const tradingSdks = new Map<string, Promise<BluefinProSdk>>();

export function getTradingSdk(keypair: Keypair): Promise<BluefinProSdk> {
  const address = keypair.toSuiAddress();
  let p = tradingSdks.get(address);
  if (!p) {
    p = (async () => {
      const sdk = new BluefinProSdk(new BluefinRequestSigner(makeSigner(keypair, false)), "mainnet", mainnet(), {
        currentAccountAddress: address,
        disableLoginPromptOnLogout: true,
        ...hosts(),
      });
      await sdk.initialize();
      return sdk;
    })();
    tradingSdks.set(address, p);
    p.catch(() => tradingSdks.delete(address));
  }
  return p;
}

export function hasTradingSession(address: string) {
  return tradingSdks.has(address);
}

export async function fetchMarkets(): Promise<{ markets: Market[]; tickers: Record<string, TickerResponse> }> {
  const sdk = getPublicSdk();
  const [info, tickers] = await Promise.all([sdk.exchangeDataApi.getExchangeInfo(), sdk.exchangeDataApi.getAllMarketTicker()]);
  const byId: Record<string, TickerResponse> = {};
  for (const t of tickers.data) byId[t.symbol] = t;
  const markets = info.data.markets
    .filter((m) => m.status === "ACTIVE" || m.status === "BETA")
    .sort((a, b) => fromE9(byId[b.symbol]?.quoteVolume24hrE9) - fromE9(byId[a.symbol]?.quoteVolume24hrE9));
  return { markets, tickers: byId };
}

export function maxLeverage(m: Market): number {
  const imr = fromE9(m.initialMarginRatioE9);
  return imr > 0 ? Math.floor(1 / imr) : 10;
}

/** Worst acceptable price for an immediate (IOC) order, snapped to tick size. */
export function protectedPrice(mark: number, side: OrderSide, slippage: number, tickSizeE9: string): string {
  const px = side === OrderSide.Long ? mark * (1 + slippage) : mark * (1 - slippage);
  const tick = BigInt(tickSizeE9 || "1");
  let raw = BigInt(Math.floor(px * E9));
  raw = side === OrderSide.Long ? ((raw + tick - 1n) / tick) * tick : (raw / tick) * tick;
  return raw.toString();
}

export interface PlaceOrderInput {
  market: Market;
  side: OrderSide;
  quantity: number;
  leverage: number;
  markPrice: number;
  limitPrice?: number; // omit for market order
  reduceOnly?: boolean;
  slippage?: number;
}

export async function placeOrder(sdk: BluefinProSdk, o: PlaceOrderInput) {
  const isMarket = o.limitPrice == null;
  const quantityE9 = toE9(o.quantity, o.market.stepSizeE9);
  if (BigInt(quantityE9) < BigInt(o.market.minOrderQuantityE9)) {
    throw new Error(`Minimum size is ${fromE9(o.market.minOrderQuantityE9)} ${o.market.baseAssetSymbol}`);
  }
  const priceE9 = isMarket ? protectedPrice(o.markPrice, o.side, o.slippage ?? 0.01, o.market.tickSizeE9) : toE9(o.limitPrice!, o.market.tickSizeE9);

  return sdk.createOrder({
    clientOrderId: crypto.randomUUID(),
    type: OrderType.Limit,
    symbol: o.market.symbol,
    priceE9,
    quantityE9,
    side: o.side,
    leverageE9: toE9(o.leverage),
    isIsolated: o.market.isolatedOnly,
    expiresAtMillis: Date.now() + (isMarket ? 5 * 60_000 : 7 * 86_400_000),
    reduceOnly: o.reduceOnly ?? false,
    postOnly: false,
    timeInForce: isMarket ? OrderTimeInForce.Ioc : OrderTimeInForce.Gtt,
  });
}

export function friendlyPerpsError(e: unknown): string {
  const err = e as { response?: { data?: { message?: string; error?: string } }; message?: string };
  return err?.response?.data?.message || err?.response?.data?.error || err?.message || "Something went wrong";
}
