import { Aftermath, AftermathApi, PerpetualsOrderSide, type ConfigAddresses, type PerpetualsAccount, type PerpetualsAccountCap, type PerpetualsMarket, type PerpetualsPosition } from "aftermath-ts-sdk";
import type { Transaction } from "@mysten/sui/transactions";
import { USDC_TYPE } from "./tokens";
import { getClient } from "../wallet/network";

export type { PerpetualsAccount, PerpetualsMarket, PerpetualsPosition };
export { PerpetualsOrderSide };

export const COLLATERAL = USDC_TYPE;
export const USDC_DECIMALS = 6;
export const SLIPPAGE = 0.01;

// Aftermath's API is reached through a same-origin proxy (see vercel.json / vite.config.mts).
// We hand the SDK a gRPC-only AftermathApi: its default setup also builds a JSON-RPC client,
// which current @mysten/sui no longer supports (and perps never needs).
let sdkPromise: Promise<Aftermath> | null = null;
function getSdk(): Promise<Aftermath> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const baseUrl = `${window.location.origin}/af`;
      const res = await fetch(`${baseUrl}/api/addresses`);
      if (!res.ok) throw new Error("Couldn't reach Aftermath");
      const addresses = (await res.json()) as ConfigAddresses;
      return Aftermath.create({ network: "MAINNET", baseUrl, api: new AftermathApi(getClient("mainnet"), addresses) });
    })();
    sdkPromise.catch(() => (sdkPromise = null));
  }
  return sdkPromise;
}

const perps = async () => (await getSdk()).Perpetuals();

export const marketSymbol = (m: PerpetualsMarket) => m.metadata?.symbol || `${m.marketParams.baseAssetSymbol}-PERP`;
export const marketBase = (m: PerpetualsMarket) => m.marketParams.baseAssetSymbol;

export async function fetchMarkets(): Promise<PerpetualsMarket[]> {
  const { markets } = await (await perps()).getAllMarkets({ collateralCoinType: COLLATERAL });
  return markets.filter((m) => m.indexPrice > 0);
}

export async function fetchAccount(walletAddress: string): Promise<{ cap: PerpetualsAccountCap | null; account: PerpetualsAccount | null }> {
  const p = await perps();
  const { accountCaps } = await p.getOwnedAccountCaps({ walletAddress, collateralCoinTypes: [COLLATERAL] });
  const cap = accountCaps.find((c) => !c.isAgent) ?? accountCaps[0];
  if (!cap) return { cap: null, account: null };
  const { account } = await p.getAccount({ accountCap: cap });
  return { cap, account };
}

const toRaw = (usdc: number) => BigInt(Math.floor(usdc * 10 ** USDC_DECIMALS));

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
