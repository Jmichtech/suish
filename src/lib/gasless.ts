/**
 * Gasless stablecoin sends (Sui protocol feature, mainnet). A plain transfer of an allowlisted
 * stablecoin made only of `balance::send_funds` calls pays no gas, so the sender needs no SUI.
 * Sui's allowlist lives in the protocol config (gasless_allowed_token_types) and can change.
 */
import type { Transaction } from "@mysten/sui/transactions";
import { normalizeStructTag } from "@mysten/sui/utils";

export const GASLESS_TYPES = new Set(
  [
    "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC",
    "0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::USDSUI",
    "0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::SUI_USDE",
    "0x960b531667636f39e85867775f52f6b1f220a058c4de786905bdf761e06a56bb::usdy::USDY",
    "0xf16e6b723f242ec745dfd7634ad072c42d5c1d9ac9d62a39c381303eaa57693a::fdusd::FDUSD",
    "0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::AUSD",
    "0xe14726c336e81b32328e92afc37345d159f5b550b09fa92bd43640cfdd0a0cfd::usdb::USDB",
  ].map((t) => normalizeStructTag(t)),
);

/** Smallest gasless transfer the network accepts: 0.01 (all allowlisted coins have 6 decimals). */
export const GASLESS_MIN = 10_000n;

export function isGaslessType(coinType: string, network: string) {
  if (network !== "mainnet") return false;
  try {
    return GASLESS_TYPES.has(normalizeStructTag(coinType));
  } catch {
    return false;
  }
}

/**
 * Adds gasless transfers to `tx`: each payment is one `0x2::balance::send_funds` call.
 * Coins are drawn from the address balance or owned coins; the SDK returns any change to the
 * sender's address balance, so no objects are written and the transaction stays gasless.
 */
export function addGaslessPayments(tx: Transaction, coinType: string, payments: { to: string; amount: bigint }[]) {
  for (const p of payments) {
    tx.moveCall({
      target: "0x2::balance::send_funds",
      typeArguments: [coinType],
      arguments: [tx.balance({ type: coinType, balance: p.amount }), tx.pure.address(p.to)],
    });
  }
}
