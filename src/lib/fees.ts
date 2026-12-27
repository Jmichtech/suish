/**
 * Suish platform fee. OFF by default: it only turns on when both are set in Vercel
 *   VITE_SUISH_FEE_BPS    e.g. 10 = 0.10% (capped at 100 = 1%)
 *   VITE_SUISH_FEE_VAULT  the Sui address that receives fees
 * The fee is paid in the same coin as the send, on top of the amount, and is always shown as
 * its own line before signing. The transaction preview also checks the vault really gets it.
 */
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";

const env = import.meta.env as Record<string, string | undefined>;
const rawBps = Number(env.VITE_SUISH_FEE_BPS ?? 0);
const rawVault = (env.VITE_SUISH_FEE_VAULT ?? "").trim();

export const FEE_BPS = Number.isFinite(rawBps) ? Math.min(100, Math.max(0, Math.floor(rawBps))) : 0;
export const FEE_VAULT = rawVault && isValidSuiAddress(rawVault) ? normalizeSuiAddress(rawVault) : null;
export const FEE_ON = FEE_BPS > 0 && !!FEE_VAULT;

/** The Suish fee as shown to the user, e.g. "0.10%". */
export const feeLabel = () => `${(FEE_BPS / 100).toFixed(2)}%`;

/** Fee in raw units for a send of `units`. `min` is the smallest fee worth charging (below it, no fee). */
export function feeFor(units: bigint, min = 0n): bigint {
  if (!FEE_ON || units <= 0n) return 0n;
  const f = (units * BigInt(FEE_BPS)) / 10_000n;
  return f > 0n && f >= min ? f : 0n;
}

/** What a screen tells the transaction preview about the fee it added. */
export interface FeeLine {
  coinType: string;
  amount: bigint;
  to: string;
  label: string;
}
