import { mainnetPools } from "@mysten/deepbook-v3";
import { POPULAR_TOKENS } from "../../lib/tokens";
import { LSTS } from "../earn/LiquidStaking";
import { getPrices } from "../../lib/prices";
import { dbClient } from "../../lib/deepbookMargin";
import { fetchMarkets, marketSymbol } from "../../lib/aftermathPerps";
import { SUI_TYPE, type TokenHolding } from "../../hooks/usePortfolio";
import { formatAmount } from "../../lib/format";

/** Symbol → coin type for tokens Yeti may name in actions. */
export const KNOWN_SYMBOLS: Record<string, string> = {
  SUI: POPULAR_TOKENS[0],
  USDC: POPULAR_TOKENS[1],
  LOFI: POPULAR_TOKENS[2],
  DEEP: POPULAR_TOKENS[3],
  WAL: POPULAR_TOKENS[4],
  CETUS: POPULAR_TOKENS[5],
  AFSUI: LSTS[0].coinType,
  HASUI: LSTS[1].coinType,
  VSUI: LSTS[2].coinType,
  CERT: LSTS[2].coinType,
  SSUI: LSTS[3].coinType,
  STSUI: LSTS[4].coinType,
};

/** Token symbols come from chain metadata, so strip anything odd before sending them to the model. */
export const safeSymbol = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 12) || "?";

export function symbolToType(symbol: string, holdings: TokenHolding[]): string | null {
  const s = symbol.toUpperCase();
  const held = holdings.find((h) => safeSymbol(h.symbol).toUpperCase() === s && h.valueUsd != null);
  return held?.coinType ?? KNOWN_SYMBOLS[s] ?? null;
}

const usd = (n: number) => (n >= 1 ? `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : `$${n.toPrecision(3)}`);

/** Market data that isn't wallet-specific. Each source is optional. */
export async function fetchMarketContext(owner: string): Promise<string> {
  const lines: string[] = [];
  const symbols = ["SUI", "USDC", "LOFI", "DEEP", "WAL", "CETUS"];

  const [prices, mids, perps] = await Promise.all([
    getPrices(POPULAR_TOKENS).catch(() => ({}) as Record<string, number>),
    Promise.all(
      (["SUI_USDC", "DEEP_USDC", "WAL_USDC"] as const)
        .filter((k) => k in mainnetPools)
        .map(async (k) => [k, await dbClient(owner).midPrice(k).catch(() => 0)] as const),
    ).catch(() => []),
    fetchMarkets().catch(() => []),
  ]);

  const p = symbols.map((s, i) => (prices[POPULAR_TOKENS[i]] ? `${s} ${usd(prices[POPULAR_TOKENS[i]])}` : null)).filter(Boolean);
  if (p.length) lines.push(`Spot prices (Aftermath): ${p.join(", ")}`);

  const m = mids.filter(([, v]) => v > 0).map(([k, v]) => `${k.replace("_", "/")} ${v}`);
  if (m.length) lines.push(`DeepBook order book mid prices: ${m.join(", ")}`);

  const pm = perps.slice(0, 12).map((x) => `${marketSymbol(x)} ${usd(x.indexPrice)}`);
  if (pm.length) lines.push(`Aftermath perps markets: ${pm.join(", ")}`);

  return lines.join("\n");
}

export function walletContext(inputs: {
  network: string;
  address: string;
  holdings: TokenHolding[];
  stakedSui: number;
  perpsEquityUsd: number | null;
}): string {
  const { network, address, holdings, stakedSui, perpsEquityUsd } = inputs;
  const lines = [`Network: ${network}`, `Address: ${address}`];
  const priced = holdings.filter((h) => h.valueUsd != null || h.coinType === SUI_TYPE);
  const unverified = holdings.length - priced.length;
  if (!priced.length) lines.push("Wallet: empty");
  else {
    lines.push("Wallet balances:");
    for (const h of priced.slice(0, 20)) {
      const ch = h.change24h != null ? `, 24h ${h.change24h >= 0 ? "+" : ""}${(h.change24h * 100).toFixed(2)}%` : "";
      const value = h.valueUsd != null ? ` (${usd(h.valueUsd)}${h.priceUsd ? `, price ${usd(h.priceUsd)}` : ""}${ch})` : "";
      lines.push(`- ${safeSymbol(h.symbol)}: ${formatAmount(h.amount)}${value}`);
    }
  }
  if (unverified > 0) lines.push(`Plus ${unverified} unverified token(s) with no price (possible spam).`);
  lines.push(`Natively staked SUI: ${formatAmount(stakedSui)}`);
  if (perpsEquityUsd != null) lines.push(`Aftermath perps account equity: ${usd(perpsEquityUsd)}`);
  return lines.join("\n");
}

export type YetiAction =
  | { type: "swap"; from: string; to: string; amount?: string }
  | { type: "send"; token: string; to: string; amount?: string }
  | { type: "open"; tab: "home" | "swap" | "trade" | "earn" | "predict" };

const ACTION_RE = /\[\[(swap|send|open)([^\]]*)\]\]/gi;

/** Pull [[action k=v …]] lines out of a reply. */
export function parseReply(reply: string): { text: string; actions: YetiAction[] } {
  const actions: YetiAction[] = [];
  for (const match of reply.matchAll(ACTION_RE)) {
    const kv = Object.fromEntries([...match[2].matchAll(/(\w+)=("[^"]*"|\S+)/g)].map((m) => [m[1].toLowerCase(), m[2].replace(/^"|"$/g, "")]));
    const amount = kv.amount && Number(kv.amount) > 0 ? String(Number(kv.amount)) : undefined;
    const type = match[1].toLowerCase();
    if (type === "swap" && kv.from && kv.to) actions.push({ type: "swap", from: kv.from, to: kv.to, amount });
    else if (type === "send" && kv.token && kv.to) actions.push({ type: "send", token: kv.token, to: kv.to, amount });
    else if (type === "open" && ["home", "swap", "trade", "earn", "predict"].includes(kv.tab)) actions.push({ type: "open", tab: kv.tab as "home" });
  }
  const text = reply
    .replace(ACTION_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, actions };
}
