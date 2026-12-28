import { Transaction } from "@mysten/sui/transactions";
import { isDemo } from "../demo/demo";
import type { RouterCompleteTradeRoute } from "aftermath-ts-sdk";
import type { RouterDataV3 } from "@cetusprotocol/aggregator-sdk";
import { getAftermath } from "./aftermath";
import { getClient } from "../wallet/network";
import { API_ORIGIN } from "./api";
import { normalizeStructTag, normalizeSuiAddress } from "@mysten/sui/utils";

/** Best-price swap route from Aftermath's router (it aggregates most Sui DEXs). */
export type RouterName = "aftermath" | "cetus";
export const ROUTER_LABEL: Record<RouterName, string> = { aftermath: "Aftermath", cetus: "Cetus" };

export interface SwapQuote {
  /** Which router won and will build the transaction. */
  source: RouterName;
  /** Aftermath route (when source is aftermath). */
  route?: RouterCompleteTradeRoute;
  /** Cetus route (when source is cetus). */
  cetus?: RouterDataV3;
  /** Raw output amount (smallest units), as a string. */
  returnAmountWithDecimal: string;
  dexes: string[];
  /** The other router's quote, for "beat X by Y%". Null when it had no route or didn't answer. */
  runnerUp: { source: RouterName; returnAmountWithDecimal: string } | null;
  /** Every router that answered, best first (for the route picker). */
  all: RawQuote[];
  /** When this quote was fetched (ms). Quotes older than QUOTE_TTL_MS are never signed. */
  fetchedAt: number;
}

/** A quote is only good for this long; after that it's refreshed before anything is signed. */
export const QUOTE_TTL_MS = 30_000;
export const quoteAge = (q: Pick<SwapQuote, "fetchedAt">) => Date.now() - q.fetchedAt;
export type RouteChoice = "auto" | RouterName;

/** Use this quote if it's still fresh; otherwise fetch a new one first (never sign an old price). */
export async function freshQuote(q: SwapQuote, refetch: () => Promise<SwapQuote | undefined>): Promise<SwapQuote> {
  if (quoteAge(q) <= QUOTE_TTL_MS - 5_000) return q;
  const next = await refetch();
  if (!next) throw new Error("Couldn't refresh the price. Try again.");
  return next;
}

/** The quote to use for a route choice: "auto" = best price; a router name = that router if it answered. */
export function pickQuote(q: SwapQuote, choice: RouteChoice): SwapQuote {
  const chosen = choice === "auto" ? q.all[0] : (q.all.find((r) => r.source === choice) ?? q.all[0]);
  const other = q.all.find((r) => r !== chosen) ?? null;
  return { ...q, ...chosen, runnerUp: other ? { source: other.source, returnAmountWithDecimal: other.returnAmountWithDecimal } : null };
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

export type RawQuote = Omit<SwapQuote, "runnerUp" | "all" | "fetchedAt">;

const ROUTER_TIMEOUT_MS = 6_000;
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("router timeout")), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

async function aftermathQuote(inputs: { tokenIn: string; tokenOut: string; amountIn: string }): Promise<RawQuote> {
  const router = (await getAftermath()).Router();
  const route = await router.getCompleteTradeRouteGivenAmountIn({
    coinInType: inputs.tokenIn,
    coinOutType: inputs.tokenOut,
    coinInAmount: BigInt(inputs.amountIn),
  });
  const names = new Set<string>();
  route.routes.forEach((r) => r.paths.forEach((p) => names.add(DEX_NAMES[p.protocolName] ?? String(p.protocolName))));
  return { source: "aftermath", route, returnAmountWithDecimal: BigInt(route.coinOut.amount).toString(), dexes: [...names] };
}

// Cetus Plus aggregator. Loaded on demand so it doesn't weigh down the first page load.
let cetusSdk: Promise<typeof import("@cetusprotocol/aggregator-sdk")> | null = null;
const loadCetus = () => (cetusSdk ??= import("@cetusprotocol/aggregator-sdk"));
async function cetusClient(signer?: string) {
  const { AggregatorClient, Env } = await loadCetus();
  // Through our same-origin proxy (vercel.json), like Aftermath, so browsers never hit CORS.
  return new AggregatorClient({ client: getClient("mainnet"), env: Env.Mainnet, signer, endpoint: `${API_ORIGIN}/cetus/router_v3` });
}

const CETUS_NAMES: Record<string, string> = {
  CETUS: "Cetus", CETUSDLMM: "Cetus", DEEPBOOKV3: "DeepBook", DEEPBOOKV2: "DeepBook", TURBOS: "Turbos", BLUEFIN: "Bluefin",
  FLOWXV2: "FlowX", FLOWXV3: "FlowX", KRIYA: "Kriya", KRIYAV3: "Kriya", AFTERMATH: "Aftermath", AFSUI: "Aftermath",
  HAEDAL: "Haedal", HAEDALPMM: "Haedal", HAEDALHMMV2: "Haedal", VOLO: "Volo", SPRINGSUI: "SpringSui", MOMENTUM: "Momentum",
  MAGMA: "Magma", OBRIC: "Obric", STEAMM: "STEAMM", FULLSAIL: "Full Sail", BLUEMOVE: "BlueMove", ALPHAFI: "AlphaFi", SCALLOP: "Scallop",
};

async function cetusQuote(inputs: { tokenIn: string; tokenOut: string; amountIn: string }): Promise<RawQuote> {
  const { getProvidersExcluding, PYTH_ORACLE_BASED_DEXES } = await loadCetus();
  const client = await cetusClient();
  // Oracle-priced pools need Pyth price updates built with Node's Buffer, which browsers lack; skip those few.
  const providers = getProvidersExcluding(PYTH_ORACLE_BASED_DEXES);
  const r = await client.findRouters({ from: inputs.tokenIn, target: inputs.tokenOut, amount: BigInt(inputs.amountIn), byAmountIn: true, providers });
  if (!r || r.error || r.insufficientLiquidity || !r.paths?.length) throw new Error("No Cetus route");
  const names = new Set(r.paths.map((p) => CETUS_NAMES[p.provider.toUpperCase()] ?? p.provider));
  return { source: "cetus", cetus: r, returnAmountWithDecimal: r.amountOut.toString(), dexes: [...names] };
}

/**
 * Best price across two routers: ask Aftermath and Cetus at the same time and keep whichever
 * pays out more. Either one failing or timing out is fine as long as the other answers.
 */
export async function getQuote(inputs: { tokenIn: string; tokenOut: string; amountIn: string }): Promise<SwapQuote> {
  const settled = await Promise.allSettled([withTimeout(aftermathQuote(inputs), ROUTER_TIMEOUT_MS), Date.now() < cetusPausedUntil ? Promise.reject(new Error("Cetus paused")) : withTimeout(cetusQuote(inputs), ROUTER_TIMEOUT_MS)]);
  const ok = settled
    .filter((x): x is PromiseFulfilledResult<RawQuote> => x.status === "fulfilled")
    .map((x) => x.value)
    .filter((q) => BigInt(q.returnAmountWithDecimal || "0") > 0n)
    .sort((a, b) => (BigInt(b.returnAmountWithDecimal) > BigInt(a.returnAmountWithDecimal) ? 1 : BigInt(b.returnAmountWithDecimal) < BigInt(a.returnAmountWithDecimal) ? -1 : 0));
  if (!ok.length) {
    const first = settled.find((x): x is PromiseRejectedResult => x.status === "rejected");
    throw first?.reason instanceof Error ? first.reason : new Error("No route found for this pair");
  }
  const [best, second] = ok;
  return { ...best, runnerUp: second ? { source: second.source, returnAmountWithDecimal: second.returnAmountWithDecimal } : null, all: ok, fetchedAt: Date.now() };
}

/** How much more the winner pays than the other router, as a fraction (0.004 = 0.4%). Null if only one answered. */
export function quoteEdge(q: SwapQuote): number | null {
  if (!q.runnerUp) return null;
  const a = Number(q.returnAmountWithDecimal);
  const b = Number(q.runnerUp.returnAmountWithDecimal);
  return b > 0 ? a / b - 1 : null;
}

// If a Cetus route fails its test run, skip Cetus for a few minutes so the next price comes from Aftermath.
let cetusPausedUntil = 0;
const CETUS_PAUSE_MS = 5 * 60_000;

/** Free test run on mainnet: the swap must succeed and pay at least the slippage-protected amount. */
async function dryRun(tx: Transaction, quote: SwapQuote, account: string, slippage: number, coinOut: string) {
  tx.setSenderIfNotSet(account);
  const sim = await getClient("mainnet").core.simulateTransaction({ transaction: tx, include: { effects: true, balanceChanges: true } });
  const t = sim.$kind === "Transaction" ? sim.Transaction : sim.FailedTransaction;
  if (sim.$kind !== "Transaction" || !t.status.success) throw new Error(`Test run failed: ${t.status.error?.message ?? "unknown error"}`);
  const norm = (x: string) => (x.includes("::") ? normalizeStructTag(x) : normalizeSuiAddress(x));
  const got = (t.balanceChanges ?? [])
    .filter((c) => norm(c.address) === norm(account) && norm(c.coinType) === norm(coinOut))
    .reduce((sum, c) => sum + BigInt(c.amount), 0n);
  const minOut = (BigInt(quote.returnAmountWithDecimal) * BigInt(Math.floor((1 - slippage) * 1e6))) / 1_000_000n;
  // SUI out also pays gas, so only enforce the minimum for other coins.
  const isSui = /^0x0*2::sui::SUI$/i.test(coinOut);
  if (!isSui && got < minOut) throw new Error("Test run paid less than expected");
}

/**
 * Build a swap transaction from a quote, with whichever router won (no Suish fee).
 * Cetus routes are test-run for free first; if one fails, nothing is signed and Cetus is paused briefly.
 */
export async function buildSwapTx(quote: SwapQuote, account: string, slippage: number): Promise<Transaction> {
  if (isDemo()) return new Transaction(); // demo wallet holds no coins; nothing is signed
  if (quoteAge(quote) > QUOTE_TTL_MS) throw new Error("Quote expired. Get a new price and try again.");
  if (quote.source === "cetus" && quote.cetus) {
    const coinOut = quote.cetus.paths[quote.cetus.paths.length - 1].target;
    try {
      const client = await cetusClient(account);
      const txb = new Transaction();
      txb.setSender(account);
      await client.fastRouterSwap({ router: quote.cetus, txb, slippage });
      await dryRun(txb, quote, account, slippage, coinOut);
      return txb;
    } catch (e) {
      cetusPausedUntil = Date.now() + CETUS_PAUSE_MS;
      throw new Error(`The Cetus route didn't pass its test run, so nothing was sent. Tap again for a fresh price. (${e instanceof Error ? e.message : "error"})`);
    }
  }
  if (!quote.route) throw new Error("Quote expired. Get a new price and try again.");
  const router = (await getAftermath()).Router();
  return router.getTransactionForCompleteTradeRoute({ walletAddress: account, completeRoute: quote.route, slippage });
}

export function friendlySwapError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "Swap failed";
  if (/slippage|MoveAbort/i.test(msg)) return "Price moved too much. Try again or raise slippage.";
  if (/fetch|network/i.test(msg)) return "Couldn't reach the swap service. Try again.";
  return msg;
}
