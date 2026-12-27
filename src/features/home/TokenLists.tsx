import { SnowyEmpty } from "../../components/Personality";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { normalizeStructTag } from "@mysten/sui/utils";
import { ChevronRight, Flame, Star } from "lucide-react";
import { TokenIcon } from "../../components/TokenIcon";
import { SUI_TYPE, type TokenHolding } from "../../hooks/usePortfolio";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { getPriceInfo } from "../../lib/prices";
import { trendingQuery, type TrendingToken } from "../../lib/trending";
import { useWatchlist } from "../../lib/watchlist";
import { formatAmount, formatUsd } from "../../lib/format";
import { useNetwork } from "../../wallet/network";
import { ActivityList } from "./ActivityList";
import { WatchStar } from "./WatchStar";

export type ListTab = "holdings" | "watchlist" | "trending" | "activity";
export const LIST_TABS: ListTab[] = ["holdings", "watchlist", "trending", "activity"];
/** How many rows each list shows on Home before "See all". */
export const PREVIEW_ROWS = 5;

const norm = (t: string) => {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
};

export interface MarketRow {
  coinType: string;
  symbol: string;
  iconUrl: string | null;
  priceUsd: number | null;
  change24h: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
}

export function compactUsd(v: number | null | undefined) {
  if (v == null || !(v > 0)) return null;
  return "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: v >= 1e9 ? 2 : 1 }).format(v);
}

function priceText(v: number | null) {
  if (v == null) return "—";
  if (v >= 1) return formatUsd(v);
  if (v >= 0.0001) return "$" + v.toPrecision(3);
  return "$" + v.toExponential(2);
}

function Change({ v }: { v: number | null }) {
  if (v == null) return <span className="text-muted-foreground">—</span>;
  return <span className={v > 0 ? "text-success" : v < 0 ? "text-red-300" : "text-muted-foreground"}>{`${v >= 0 ? "+" : ""}${(v * 100).toFixed(2)}%`}</span>;
}

export function useTrending() {
  const { network } = useNetwork();
  return useQuery({ ...trendingQuery, enabled: network === "mainnet" });
}

/** Watchlist rows: metadata from chain, prices from Aftermath / DefiLlama, enriched by trending data. */
export function useWatchRows(): { rows: MarketRow[]; loading: boolean } {
  const { list } = useWatchlist();
  const { network } = useNetwork();
  const trending = useTrending();
  const { map, loading } = useTokenInfos(list);
  const prices = useQuery({
    queryKey: ["watch-prices", list],
    enabled: network === "mainnet" && list.length > 0,
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: () => getPriceInfo(list),
  });
  const rows = useMemo(() => {
    const t = new Map((trending.data ?? []).map((x) => [norm(x.coinType), x]));
    const info = new Map(Object.values(map).map((x) => [norm(x.coinType), x]));
    return list.map((type): MarketRow => {
      const tr = t.get(type);
      const meta = info.get(type);
      const p = prices.data?.[type];
      return {
        coinType: type,
        symbol: meta?.symbol ?? tr?.symbol ?? type.split("::").pop() ?? "?",
        iconUrl: meta?.iconUrl ?? tr?.iconUrl ?? null,
        priceUsd: p?.price ?? tr?.priceUsd ?? null,
        change24h: p?.change24h ?? tr?.change24h ?? null,
        marketCapUsd: tr?.marketCapUsd ?? null,
        volume24hUsd: tr?.volume24hUsd ?? null,
      };
    });
  }, [list, map, prices.data, trending.data]);
  return { rows, loading: loading || prices.isPending };
}

export const trendingRow = (t: TrendingToken): MarketRow => ({
  coinType: t.coinType,
  symbol: t.symbol,
  iconUrl: t.iconUrl,
  priceUsd: t.priceUsd,
  change24h: t.change24h,
  marketCapUsd: t.marketCapUsd,
  volume24hUsd: t.volume24hUsd,
});

// ── Rows ──────────────────────────────────────────────────────────────────

export function HoldingRow({ h, hidden, onClick }: { h: TokenHolding; hidden: boolean; onClick: () => void }) {
  const ch = h.change24h;
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-card/70">
        <TokenIcon src={h.iconUrl} symbol={h.symbol} coinType={h.coinType} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{h.symbol}</p>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {h.priceUsd != null ? priceText(h.priceUsd) : `${formatAmount(h.amount)} ${h.symbol}`}
            {ch != null && (
              <span className="ml-1.5">
                <Change v={ch} />
              </span>
            )}
          </p>
        </div>
        <div className="text-right tabular-nums">
          <p className="font-semibold">{hidden ? "••••" : h.valueUsd != null ? formatUsd(h.valueUsd) : "—"}</p>
          <p className="text-xs text-muted-foreground">{hidden ? "••••" : `${formatAmount(h.amount)} ${h.symbol}`}</p>
        </div>
      </button>
    </li>
  );
}

export function MarketRowItem({ r, rank, onClick }: { r: MarketRow; rank?: number; onClick: () => void }) {
  const sub = compactUsd(r.marketCapUsd);
  return (
    <li className="flex items-center rounded-2xl hover:bg-card/70">
      <WatchStar coinType={r.coinType} size={16} className="ml-0.5" />
      <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-2 pl-1 text-left">
        {rank != null && <span className="w-4 shrink-0 text-center text-xs text-muted-foreground tabular-nums">{rank}</span>}
        <TokenIcon src={r.iconUrl} symbol={r.symbol} coinType={r.coinType} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{r.symbol}</p>
          <p className="truncate text-xs text-muted-foreground">{sub ? `${sub} MC` : compactUsd(r.volume24hUsd) ? `${compactUsd(r.volume24hUsd)} vol` : "Sui token"}</p>
        </div>
        <div className="text-right tabular-nums">
          <p className="font-semibold">{priceText(r.priceUsd)}</p>
          <p className="text-xs">
            <Change v={r.change24h} />
          </p>
        </div>
      </button>
    </li>
  );
}

function Skeleton({ n = 3 }: { n?: number }) {
  return (
    <div className="mt-1 space-y-1">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-3">
          <div className="h-10 w-10 animate-pulse rounded-full bg-card" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-20 animate-pulse rounded bg-card" />
            <div className="h-3 w-28 animate-pulse rounded bg-card/70" />
          </div>
          <div className="h-3.5 w-14 animate-pulse rounded bg-card" />
        </div>
      ))}
    </div>
  );
}

const LABEL: Record<ListTab, string> = { holdings: "Holdings", watchlist: "Watchlist", trending: "Trending", activity: "Activity" };

export function ListTabs({ tab, onTab }: { tab: ListTab; onTab: (t: ListTab) => void }) {
  return (
    <div className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
      {LIST_TABS.map((t) => (
        <button
          key={t}
          onClick={() => onTab(t)}
          className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold ${tab === t ? "bg-foreground text-background" : "border border-white/10 bg-card/80 text-muted-foreground hover:text-foreground"}`}
        >
          {t === "watchlist" && <Star className={`h-3.5 w-3.5 ${tab === t ? "fill-background" : ""}`} />}
          {t === "trending" && <Flame className="h-3.5 w-3.5" />}
          {LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/**
 * The token lists. `limit` caps rows on Home (5) and shows "See all"; without it, the full page.
 */
export function TokenListBody({
  tab,
  holdings,
  unpriced = [],
  hidden,
  holdingsPending,
  holdingsError,
  limit,
  onOpenHolding,
  onBuy,
  onSeeAll,
  onTab,
}: {
  tab: ListTab;
  holdings: TokenHolding[];
  unpriced?: TokenHolding[];
  hidden: boolean;
  holdingsPending: boolean;
  holdingsError?: string | null;
  limit?: number;
  onOpenHolding: (h: TokenHolding) => void;
  onBuy: (row: MarketRow) => void;
  onSeeAll?: () => void;
  onTab: (t: ListTab) => void;
}) {
  const { network } = useNetwork();
  const trending = useTrending();
  const watch = useWatchRows();
  const cap = <T,>(xs: T[]) => (limit ? xs.slice(0, limit) : xs);
  const seeAll = (total: number) =>
    limit && onSeeAll && total > 0 ? (
      <button onClick={onSeeAll} className="mt-1 flex w-full items-center justify-center gap-1 rounded-2xl py-2.5 text-sm font-medium text-muted-foreground hover:bg-card/60 hover:text-foreground">
        See all{total > limit ? ` (${total})` : ""} <ChevronRight className="h-4 w-4" />
      </button>
    ) : null;
  const empty = (text: React.ReactNode) => <div className="mt-2 rounded-3xl bg-card/60 p-5 text-center text-sm text-muted-foreground border border-white/10">{text}</div>;

  if (tab === "activity") {
    return (
      <div className="mt-2">
        <ActivityList limit={limit} />
        {limit && onSeeAll && (
          <button onClick={onSeeAll} className="mt-1 flex w-full items-center justify-center gap-1 rounded-2xl py-2.5 text-sm font-medium text-muted-foreground hover:bg-card/60 hover:text-foreground">
            See all <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  if (tab === "holdings") {
    if (holdingsError) return empty(<span className="text-destructive-foreground">Couldn't load balances: {holdingsError}</span>);
    if (holdingsPending) return <Skeleton n={4} />;
    if (!holdings.length)
      return (
        <SnowyEmpty title="Your wallet is fresh snow">
          Tap <b>Receive</b> to add SUI and start swishing.
        </SnowyEmpty>
      );
    return (
      <>
        <ul className="-mx-2 mt-1">
          {cap(holdings).map((h) => (
            <HoldingRow key={h.coinType} h={h} hidden={hidden} onClick={() => onOpenHolding(h)} />
          ))}
        </ul>
        {!limit && unpriced.length > 0 && (
          <div className="mt-3">
            <p className="px-1 text-xs text-muted-foreground">Unverified tokens ({unpriced.length})</p>
            <p className="px-1 text-[11px] text-amber-300/80">No market price found. Unknown tokens are often spam.</p>
            <ul className="-mx-2 mt-1 opacity-80">
              {unpriced.map((h) => (
                <HoldingRow key={h.coinType} h={h} hidden={hidden} onClick={() => onOpenHolding(h)} />
              ))}
            </ul>
          </div>
        )}
        {seeAll(holdings.length + unpriced.length)}
      </>
    );
  }

  if (network !== "mainnet") return empty("Watchlist and trending use mainnet prices.");

  if (tab === "watchlist") {
    if (!watch.rows.length)
      return (
        <SnowyEmpty
          title="Nothing on your watchlist yet"
          action={
            <button onClick={() => onTab("trending")} className="w-full rounded-full bg-primary/15 py-2.5 text-sm font-semibold text-primary">
              Browse trending tokens
            </button>
          }
        >
          Tap the <Star className="inline h-3.5 w-3.5 -translate-y-px" /> on any token to follow it here.
        </SnowyEmpty>
      );
    return (
      <>
        <ul className="-mx-2 mt-1">
          {cap(watch.rows).map((r) => (
            <MarketRowItem key={r.coinType} r={r} onClick={() => onBuy(r)} />
          ))}
        </ul>
        {seeAll(watch.rows.length)}
      </>
    );
  }

  // trending
  if (trending.isPending) return <Skeleton n={limit ?? 8} />;
  if (trending.isError || !trending.data?.length) return empty("Couldn't load trending tokens right now.");
  const rows = trending.data.map(trendingRow);
  return (
    <>
      <ul className="-mx-2 mt-1">
        {cap(rows).map((r, i) => (
          <MarketRowItem key={r.coinType} r={r} rank={i + 1} onClick={() => onBuy(r)} />
        ))}
      </ul>
      {seeAll(rows.length)}
      {!limit && <p className="mt-2 text-center text-[11px] text-muted-foreground">Ranked by trading activity on Sui DEXs in the last 24h · data from GeckoTerminal. Not a recommendation.</p>}
    </>
  );
}

export { SUI_TYPE };
