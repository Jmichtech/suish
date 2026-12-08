import { Config, buildTx, getQuote, isSuiTransaction, type QuoteResponse } from "@bluefin-exchange/bluefin7k-aggregator-sdk";
import type { Transaction } from "@mysten/sui/transactions";
import { getClient } from "../wallet/network";

// The aggregator only supports mainnet.
Config.setSuiClient(getClient("mainnet"));

export { getQuote };
export type { QuoteResponse };

/** Build a swap transaction from a quote (no Suish fee). */
export async function buildSwapTx(quote: QuoteResponse, account: string, slippage: number): Promise<Transaction> {
  const { tx } = await buildTx({
    quoteResponse: quote,
    accountAddress: account,
    slippage,
    commission: { partner: account, commissionBps: 0 },
  });
  if (!isSuiTransaction(tx)) throw new Error("This route isn't supported yet — try a different amount");
  return tx;
}

export function friendlySwapError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "Swap failed";
  return /slippage|MoveAbort/i.test(msg) ? "Price moved too much. Try again or raise slippage." : msg;
}
