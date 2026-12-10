import type { Transaction } from "@mysten/sui/transactions";
import type { RouterCompleteTradeRoute } from "aftermath-ts-sdk";
import { getAftermath } from "./aftermath";

/** Best-price swap route from Aftermath's router (it aggregates most Sui DEXs). */
export interface SwapQuote {
  route: RouterCompleteTradeRoute;
  /** Raw output amount (smallest units), as a string. */
  returnAmountWithDecimal: string;
  dexes: string[];
}

const DEX_NAMES: Record<string, string> = {
  Aftermath: "Aftermath",
  Cetus: "Cetus",
  Turbos: "Turbos",
  DeepBook: "DeepBook",
  DeepBookV3: "DeepBook",
  Bluefin: "Bluefin",
  FlowX: "FlowX",
  FlowXClmm: "FlowX",
  Kriya: "Kriya",
  KriyaClmm: "Kriya",
  Momentum: "Momentum",
  Magma: "Magma",
  SpringSui: "SpringSui",
  Haedal: "Haedal",
  Volo: "Volo",
  AfSui: "Aftermath",
  Obric: "Obric",
  Steamm: "STEAMM",
  FullSail: "Full Sail",
};

export async function getQuote(inputs: { tokenIn: string; tokenOut: string; amountIn: string }): Promise<SwapQuote> {
  const router = (await getAftermath()).Router();
  const route = await router.getCompleteTradeRouteGivenAmountIn({
    coinInType: inputs.tokenIn,
    coinOutType: inputs.tokenOut,
    coinInAmount: BigInt(inputs.amountIn),
  });
  const names = new Set<string>();
  route.routes.forEach((r) => r.paths.forEach((p) => names.add(DEX_NAMES[p.protocolName] ?? String(p.protocolName))));
  return { route, returnAmountWithDecimal: BigInt(route.coinOut.amount).toString(), dexes: [...names] };
}

/** Build a swap transaction from a quote (no Suish fee). */
export async function buildSwapTx(quote: SwapQuote, account: string, slippage: number): Promise<Transaction> {
  const router = (await getAftermath()).Router();
  return router.getTransactionForCompleteTradeRoute({ walletAddress: account, completeRoute: quote.route, slippage });
}

export function friendlySwapError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "Swap failed";
  if (/slippage|MoveAbort/i.test(msg)) return "Price moved too much. Try again or raise slippage.";
  if (/fetch|network/i.test(msg)) return "Couldn't reach the swap service. Try again.";
  return msg;
}
