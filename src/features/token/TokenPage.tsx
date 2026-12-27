import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeft, ArrowLeftRight, ArrowUpRight, Check, Copy, ExternalLink, Globe, Loader2 } from "lucide-react";
import { TokenIcon } from "../../components/TokenIcon";
import { WatchStar } from "../home/WatchStar";
import { TokenChart } from "./TokenChart";
import { QuickBuySheet } from "./QuickBuySheet";
import { fetchTokenPage, TOKEN_TFS, type TokenTf } from "../../lib/tokenPage";
import { formatAmount, formatUsd, shortAddress } from "../../lib/format";
import type { TokenHolding } from "../../hooks/usePortfolio";

export interface TokenRef {
  coinType: string;
  symbol: string;
  name?: string | null;
  iconUrl?: string | null;
  /** Price already known from the list it was opened from, shown until the page data loads. */
  priceUsd?: number | null;
  change24h?: number | null;
}

const TF_KEY = "suish.tokenTf";
const DESK = "(min-width: 1024px)";
function useDesk() {
  const [desk, setDesk] = useState(() => typeof window !== "undefined" && window.matchMedia(DESK).matches);
  useEffect(() => {
    const m = window.matchMedia(DESK);
    const on = () => setDesk(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return desk;
}
const compact = (v: number | null | undefined) =>
  v == null ? "—" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`;
const count = (v: number | null | undefined) => (v == null ? "—" : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : String(v));
const price = (v: number) => (v >= 1 ? formatUsd(v) : `$${v.toPrecision(4)}`);

/**
 * Full-screen token page: live price, stats, chart (GeckoTerminal pools data), about, and
 * a Buy button that buys right here with USDC or SUI instead of sending you to Swap.
 */
export function TokenPage({
  token,
  holding,
  onClose,
  onSend,
  onReceive,
  onSwap,
}: {
  token: TokenRef;
  holding?: TokenHolding;
  onClose: () => void;
  onSend?: () => void;
  onReceive?: () => void;
  onSwap: () => void;
}) {
  const [tf, setTf] = useState<TokenTf>(() => (TOKEN_TFS.includes(localStorage.getItem(TF_KEY) as TokenTf) ? (localStorage.getItem(TF_KEY) as TokenTf) : "1D"));
  const [buyOpen, setBuyOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(false);
  const desk = useDesk();

  const q = useQuery({
    queryKey: ["token-page", token.coinType, tf],
    queryFn: () => fetchTokenPage(token.coinType, tf),
    refetchInterval: (query) => (query.state.data?.partial ? 12_000 : 60_000),
    placeholderData: (prev) => (prev?.coinType === token.coinType ? prev : undefined),
    // The data source rate-limits; back off 1.5s, 3s, 6s before giving up.
    retry: (n, e) => (e as Error).message !== "not_listed" && n < 3,
    retryDelay: (n) => 1500 * 2 ** n,
  });
  const d = q.data;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !buyOpen && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, buyOpen]);

  const symbol = d?.symbol ?? token.symbol;
  const icon = token.iconUrl ?? holding?.iconUrl ?? d?.iconUrl ?? null;
  const p = d?.priceUsd ?? holding?.priceUsd ?? token.priceUsd ?? null;
  const ch = d?.change24h ?? holding?.change24h ?? token.change24h ?? null;
  const loading = q.isPending || (q.isFetching && !d);
  const up = (ch ?? 0) >= 0;
  const delta = p != null && ch != null ? p - p / (1 + ch) : null;
  const notListed = q.error && (q.error as Error).message === "not_listed";

  const copy = () => {
    navigator.clipboard?.writeText(token.coinType);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-background lg:left-64 lg:border-l lg:border-white/10" role="dialog" aria-label={`${symbol} details`}>
      <div className="mx-auto max-w-md pb-28 lg:max-w-6xl lg:px-4 lg:pb-12">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-background/90 px-4 py-3 backdrop-blur lg:py-5">
          <button onClick={onClose} aria-label="Back" className="rounded-full p-1.5 hover:bg-accent">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <TokenIcon src={icon} symbol={symbol} coinType={token.coinType} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg leading-tight font-bold">{symbol}</p>
            <button onClick={copy} className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
              {shortAddress(token.coinType.split("::")[0])}::{token.coinType.split("::").slice(1).join("::").slice(0, 18)}
              {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>
          <WatchStar coinType={token.coinType} />
        </div>

        <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-x-6">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            {/* Price + stats */}
            <div className="flex items-start justify-between gap-3 px-4 pt-2">
              <div className="min-w-0">
                <p className="text-4xl font-bold tracking-tight tabular-nums">{p != null ? price(p) : loading ? "…" : "—"}</p>
                {delta != null && (
                  <p className={`mt-0.5 text-sm font-medium tabular-nums ${up ? "text-success" : "text-red-400"}`}>
                    {up ? "+" : "−"}
                    {price(Math.abs(delta))}
                  </p>
                )}
                {ch != null && (
                  <span className={`mt-1 inline-block rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums ${up ? "bg-success/15 text-success" : "bg-red-500/15 text-red-400"}`}>
                    {up ? "+" : ""}
                    {(ch * 100).toFixed(2)}% (24h)
                  </span>
                )}
              </div>
              <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-4 gap-y-0.5 pt-1 text-xs">
                {[
                  ["Mkt Cap", compact(d?.marketCapUsd)],
                  ["Liquidity", compact(d?.liquidityUsd)],
                  ["Volume 24h", compact(d?.volume24hUsd)],
                  ["Holders", count(d?.holders)],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right font-medium tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Timeframes */}
            <div className="mt-5 flex items-center gap-1 px-4 text-sm">
              <span className="mr-1 font-medium">Time</span>
              {TOKEN_TFS.map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setTf(t);
                    localStorage.setItem(TF_KEY, t);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-semibold ${t === tf ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                >
                  {t}
                </button>
              ))}
              {q.isFetching && <Loader2 className="ml-auto h-4 w-4 animate-spin text-muted-foreground" />}
            </div>

            {/* Chart */}
            <div className="mt-2 px-1">
              {d && d.points.length > 1 ? (
                <TokenChart key={desk ? "desk" : "phone"} points={d.points} height={desk ? 420 : 220} />
              ) : (
                <div className="flex h-[220px] items-center justify-center px-6 text-center text-sm text-muted-foreground lg:h-[420px]">
                  {loading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : notListed ? (
                    "No chart yet: this token has no trading pool on Sui DEXs."
                  ) : (
                    <span className="flex flex-col items-center gap-2">
                      Couldn't load the chart.
                      <button onClick={() => q.refetch()} className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-primary">
                        Retry
                      </button>
                    </span>
                  )}
                </div>
              )}
              <p className="px-3 text-right text-[10px] text-muted-foreground/70">Charts by TradingView · data from GeckoTerminal</p>
            </div>
          </div>

          {/* Side column: Buy panel (desktop) and your balance */}
          <div className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:space-y-4 lg:self-start lg:pt-2">
            <section className="hidden rounded-3xl border border-white/10 bg-card/70 p-4 lg:block">
              <p className="text-sm font-semibold">Trade {symbol}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Buy right here with USDC or SUI. You review every trade before signing.</p>
              <div className="mt-4 grid gap-2">
                <button onClick={() => setBuyOpen(true)} className="w-full rounded-full bg-primary py-3.5 text-base font-bold text-primary-foreground">
                  Buy {symbol}
                </button>
                {holding && holding.amount > 0 && (
                  <button onClick={onSwap} className="w-full rounded-full bg-accent py-3 font-semibold">
                    Sell
                  </button>
                )}
              </div>
            </section>
            {/* Your position */}
            {holding && holding.amount > 0 && (
              <section className="mx-4 mt-4 rounded-3xl bg-card/70 p-4 lg:mx-0 lg:mt-0 border border-white/10">
                <p className="text-xs text-muted-foreground">Your balance</p>
                <div className="mt-1 flex items-baseline justify-between">
                  <p className="text-xl font-bold tabular-nums">
                    {formatAmount(holding.amount)} <span className="text-sm text-muted-foreground">{holding.symbol}</span>
                  </p>
                  <p className="font-semibold tabular-nums">{formatUsd(p != null ? p * holding.amount : holding.valueUsd)}</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    { label: "Send", icon: <ArrowUpRight />, on: onSend },
                    { label: "Receive", icon: <ArrowDownLeft />, on: onReceive },
                    { label: "Swap", icon: <ArrowLeftRight />, on: onSwap },
                  ]
                    .filter((b) => b.on)
                    .map((b) => (
                      <button
                        key={b.label}
                        onClick={b.on}
                        className="flex items-center justify-center gap-1.5 rounded-full bg-accent/70 py-2 text-sm font-medium [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-primary"
                      >
                        {b.icon}
                        {b.label}
                      </button>
                    ))}
                </div>
              </section>
            )}
          </div>

          {/* About */}
          <section className="mt-5 px-4 lg:col-start-1 lg:row-start-2">
            <h3 className="text-lg font-bold">About {d?.name ?? token.name ?? symbol}</h3>
            {d?.description ? (
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {more || d.description.length <= 220 ? d.description : `${d.description.slice(0, 220).trimEnd()}… `}
                {d.description.length > 220 && (
                  <button onClick={() => setMore((v) => !v)} className="font-medium text-foreground">
                    {more ? " Show less" : "Show more"}
                  </button>
                )}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">
                {loading ? "Loading…" : q.isError && !notListed ? "Couldn't load the details. Try again in a moment." : "No description published for this token yet."}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {d?.websites.map((w) => (
                <a key={w} href={w} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5">
                  <Globe className="h-3.5 w-3.5" />
                  {new URL(w).hostname.replace(/^www\./, "")}
                </a>
              ))}
              {d?.twitter && (
                <a href={`https://x.com/${d.twitter}`} target="_blank" rel="noreferrer noopener" className="rounded-full bg-card px-3 py-1.5">
                  𝕏 @{d.twitter}
                </a>
              )}
              <a href={`https://suiscan.xyz/mainnet/coin/${token.coinType}`} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5">
                Suiscan <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground/80">Anyone can create a token on Sui. Check the coin type before buying, and only buy what you can afford to lose.</p>
          </section>
        </div>
      </div>

      {/* Sticky Buy */}
      <div className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-background via-background to-transparent px-4 pt-6 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-md gap-2">
          <button onClick={() => setBuyOpen(true)} className="flex-1 rounded-full bg-primary py-3.5 text-base font-bold text-primary-foreground">
            Buy {symbol}
          </button>
          {holding && holding.amount > 0 && (
            <button onClick={onSwap} className="rounded-full bg-accent px-6 py-3.5 font-semibold">
              Sell
            </button>
          )}
        </div>
      </div>

      <QuickBuySheet open={buyOpen} onClose={() => setBuyOpen(false)} buyType={token.coinType} symbol={symbol} iconUrl={icon} />
    </div>,
    document.body,
  );
}
