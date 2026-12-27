import { CountUp } from "../components/Personality";
import { LofiRunPreview } from "./home/LofiRunPreview";
import { useEffect, useMemo, useState } from "react";
import { useQuery, skipToken } from "@tanstack/react-query";
import { getPrice } from "../lib/prices";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CandlestickChart, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, RefreshCw, Snowflake } from "lucide-react";
import { useWallet } from "../wallet/WalletProvider";
import { useNetwork } from "../wallet/network";
import { usePortfolio, SUI_TYPE } from "../hooks/usePortfolio";
import { useStakes } from "./earn/NativeStaking";
import { TokenIcon } from "../components/TokenIcon";
import { formatAmount, formatUsd, shortAddress } from "../lib/format";
import { LOFI_TYPE, USDC_TYPE } from "../lib/tokens";
import { tokenInfoQuery } from "../hooks/useTokenInfo";
import { SendSheet } from "./SendSheet";
import { ReceiveSheet } from "./ReceiveSheet";
import { TokenPage, type TokenRef } from "./token/TokenPage";
import { LIST_TABS, ListTabs, PREVIEW_ROWS, TokenListBody, type ListTab } from "./home/TokenLists";
import { EarnPreview, PerpsPreview, PredictionsPreview } from "./home/HomePreviews";
import type { Tab } from "../App";

const HIDE_SMALL_KEY = "suish.hideSmall";
const BAR_COLORS = ["#38bdf8", "#818cf8", "#34d399", "#f472b6", "#fbbf24", "#64748b"];

function useSuiNsName(address?: string) {
  const { client, network } = useNetwork();
  return useQuery({
    queryKey: ["suins-name", network, address],
    enabled: !!address,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (!address) return null;
      try {
        const r = await client.core.defaultNameServiceName({ address });
        return r.data.name;
      } catch {
        return null;
      }
    },
  });
}

function usePrice(coinType: string) {
  return useQuery({
    queryKey: ["price", coinType],
    refetchInterval: 60_000,
    queryFn: async () => {
      return getPrice(coinType);
    },
  });
}

/** Swap tab with a pre-selected pair. */
export function swapLink(from: string, to: string) {
  return `swap?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
}

const LIST_TAB_KEY = "suish.homeList";

/** Home, or (page="tokens") the full token lists that "See all" opens. */
export function HomeView({ goTo, page }: { goTo: (tab: Tab | string) => void; page?: "tokens" }) {
  const isPage = page === "tokens";
  const { active: account } = useWallet();
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const suins = useSuiNsName(account?.address);
  const stakes = useStakes();
  const suiPrice = usePrice(SUI_TYPE);
  const lofiPrice = usePrice(LOFI_TYPE);
  const lofiInfo = useQuery(tokenInfoQuery(LOFI_TYPE));
  // Perps account value is cached by the Trade tab once the user enables perps.
  const perps = useQuery<{ account: { account: { totalEquityUsd: number } } | null }>({ queryKey: ["af-account", account?.address], queryFn: skipToken });

  const [sheet, setSheet] = useState<"send" | "receive" | null>(null);
  const [sendType, setSendType] = useState<string>(SUI_TYPE);
  const [sendPrefill, setSendPrefill] = useState<{ to?: string; amount?: string }>({});

  // Ask Yeti can open Send pre-filled: #home?send=<coinType>&to=…&amount=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
    if (params.get("receive")) {
      setSheet("receive");
      history.replaceState(null, "", "#home");
      return;
    }
    const type = params.get("send");
    if (!type) return;
    setSendType(type);
    setSendPrefill({ to: params.get("to") ?? undefined, amount: params.get("amount") ?? undefined });
    setSheet("send");
    history.replaceState(null, "", "#home");
  }, []);
  const [tokenOpen, setTokenOpen] = useState<TokenRef | null>(null);
  const [listTab, setListTab] = useState<ListTab>(() => {
    const q = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("tab") as ListTab | null;
    if (isPage && q && LIST_TABS.includes(q)) return q;
    const saved = localStorage.getItem(LIST_TAB_KEY) as ListTab | null;
    return saved && LIST_TABS.includes(saved) ? saved : "holdings";
  });
  const pickTab = (t: ListTab) => {
    localStorage.setItem(LIST_TAB_KEY, t);
    setListTab(t);
    if (isPage) history.replaceState(null, "", `#tokens?tab=${t}`);
  };
  const [hideSmall, setHideSmall] = useState(() => localStorage.getItem(HIDE_SMALL_KEY) === "1");
  const [hidden, setHidden] = useState(false);

  const holdings = useMemo(() => portfolio.data ?? [], [portfolio.data]);
  const walletUsd = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0);
  const stakedSui = (stakes.data ?? []).reduce((s, p) => s + p.principalSui, 0);
  const stakedUsd = suiPrice.data ? stakedSui * suiPrice.data : 0;
  const perpsUsd = perps.data?.account?.account.totalEquityUsd ?? 0;
  const total = walletUsd + stakedUsd + perpsUsd;

  // 24h change: what the same holdings gained or lost from price moves (Phantom-style).
  const suiChange = holdings.find((h) => h.coinType === SUI_TYPE)?.change24h ?? null;
  const pnl = useMemo(() => {
    let delta = 0;
    let known = false;
    const add = (value: number, change: number | null) => {
      if (change == null || value <= 0) return;
      delta += value - value / (1 + change);
      known = true;
    };
    for (const h of holdings) add(h.valueUsd ?? 0, h.change24h);
    add(stakedUsd, suiChange);
    return known ? delta : null;
  }, [holdings, stakedUsd, suiChange]);
  const pnlBase = pnl != null ? total - perpsUsd - pnl : 0;
  const pnlPct = pnl != null && pnlBase > 0 ? (pnl / pnlBase) * 100 : null;
  const anyPriced = holdings.some((h) => h.valueUsd != null) || stakedUsd > 0 || perpsUsd > 0;

  const priced = holdings.filter((h) => h.valueUsd != null || h.coinType === SUI_TYPE);
  const unpriced = holdings.filter((h) => h.valueUsd == null && h.coinType !== SUI_TYPE);
  const visible = hideSmall ? priced.filter((h) => (h.valueUsd ?? 0) >= 1 || h.coinType === SUI_TYPE) : priced;

  const allocation = useMemo(() => {
    const rows = holdings.filter((h) => (h.valueUsd ?? 0) > 0).map((h) => ({ label: h.symbol, value: h.valueUsd! }));
    if (stakedUsd > 0) rows.push({ label: "Staked SUI", value: stakedUsd });
    if (perpsUsd > 0) rows.push({ label: "Perps", value: perpsUsd });
    rows.sort((a, b) => b.value - a.value);
    const top = rows.slice(0, 5);
    const rest = rows.slice(5).reduce((s, r) => s + r.value, 0);
    if (rest > 0) top.push({ label: "Other", value: rest });
    const sum = top.reduce((s, r) => s + r.value, 0);
    return sum > 0 ? top.map((r) => ({ ...r, pct: r.value / sum })) : [];
  }, [holdings, stakedUsd, perpsUsd]);

  if (!account) return null;
  const lofiHeld = holdings.find((h) => h.coinType === LOFI_TYPE);
  const money = (v: number) => (hidden ? "••••" : formatUsd(v));

  return (
    <div className={isPage ? "space-y-6" : "space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start xl:gap-10 xl:space-y-0"}>
      {/* Left column on laptops: balance, $LOFI and tokens */}
      <div className="min-w-0 space-y-6">
      {isPage && (
        <div className="flex items-center gap-2 pt-1">
          <button onClick={() => goTo("home")} className="flex h-9 w-9 items-center justify-center rounded-full bg-card/80 border border-white/10" aria-label="Back">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h1 className="text-xl font-bold">Tokens</h1>
        </div>
      )}
      {!isPage && (
      <section className="relative pt-2">
        <div className="pointer-events-none absolute -top-16 -left-10 h-56 w-72 rounded-full bg-primary/15 blur-3xl" />
        <div className="relative flex items-center justify-between">
          <button onClick={() => setHidden(!hidden)} className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground" aria-label="Hide balance">
            Net worth {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => navigator.clipboard?.writeText(account.address)}
            className="flex items-center gap-1.5 rounded-full bg-card/80 px-2.5 py-1 font-mono text-[11px] text-muted-foreground ring-1 ring-white/10 hover:text-foreground"
            title="Copy address"
          >
            {suins.data ?? shortAddress(account.address)}
            <Copy className="h-3 w-3" />
          </button>
        </div>
        <p className="relative mt-1.5 text-[3.1rem] leading-none font-extrabold tracking-tight tabular-nums">
          {portfolio.isPending ? <span className="inline-block h-12 w-48 animate-pulse rounded-xl bg-card" /> : anyPriced ? hidden ? money(total) : <CountUp value={total} format={money} /> : "$0.00"}
        </p>
        {pnl != null && pnlPct != null && (
          <p className={`relative mt-2 flex items-center gap-2 text-[15px] font-semibold tabular-nums ${pnl > 0.000001 ? "text-success" : pnl < -0.000001 ? "text-red-300" : "text-muted-foreground"}`}>
            {hidden ? "••••" : `${pnl >= 0 ? "+" : "−"}$${fmtDelta(Math.abs(pnl))}`}
            <span className={`rounded-md px-1.5 py-0.5 text-xs ${pnl > 0.000001 ? "bg-success/15" : pnl < -0.000001 ? "bg-red-400/15" : "bg-card"}`}>
              {pnlPct >= 0 ? "+" : ""}
              {pnlPct.toFixed(2)}%
            </span>
            <span className="text-xs font-medium text-muted-foreground">Today</span>
          </p>
        )}
        {(stakedUsd > 0 || perpsUsd > 0) && (
          <div className="relative mt-3 flex flex-wrap gap-1.5 text-[11px]">
            {[
              ["Wallet", walletUsd],
              ["Staked", stakedUsd],
              ["Perps", perpsUsd],
            ]
              .filter(([, v]) => (v as number) > 0)
              .map(([k, v]) => (
                <span key={k as string} className="rounded-full bg-card/80 px-2.5 py-1 text-muted-foreground ring-1 ring-white/10">
                  {k} <b className="font-semibold text-foreground">{money(v as number)}</b>
                </span>
              ))}
          </div>
        )}
        {network !== "mainnet" && <p className="mt-2 text-xs text-amber-300">You're on {network}. Switch to mainnet for real balances.</p>}

        <div className="relative mt-6 grid grid-cols-4 gap-2.5">
          <ActionButton
            icon={<ArrowUpRight />}
            label="Send"
            onClick={() => {
              setSendType(SUI_TYPE);
              setSendPrefill({});
              setSheet("send");
            }}
            disabled={!holdings.length}
          />
          <ActionButton icon={<ArrowDownLeft />} label="Receive" onClick={() => setSheet("receive")} />
          <ActionButton icon={<ArrowLeftRight />} label="Swap" onClick={() => goTo("swap")} primary />
          <ActionButton icon={<CandlestickChart />} label="Trade" onClick={() => goTo("trade")} />
        </div>
      </section>

      )}

      {!isPage && (
        <>
      {/* $LOFI spotlight */}
      {network === "mainnet" && (
        <button
          onClick={() => goTo(swapLink(SUI_TYPE, LOFI_TYPE))}
          className="flex w-full items-center gap-3 rounded-3xl bg-gradient-to-r from-sky-500/20 via-sky-500/10 to-indigo-500/10 p-3.5 pr-4 text-left ring-1 ring-sky-300/15"
        >
          <TokenIcon src={lofiInfo.data?.iconUrl ?? null} symbol="LOFI" coinType={LOFI_TYPE} size={40} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              $LOFI <Snowflake className="h-3.5 w-3.5 text-primary" />
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {lofiPrice.data ? formatUsd(lofiPrice.data) : "…"}
              {lofiHeld ? ` · You hold ${formatAmount(lofiHeld.amount)}` : " · The Yeti of Sui"}
            </p>
          </div>
          <span className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground">Buy</span>
        </button>
      )}
        </>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          {isPage ? (
            <span />
          ) : (
            <button onClick={() => goTo(`tokens?tab=${listTab}`)} className="flex items-center gap-1 text-lg font-bold">
              Tokens <ChevronRight className="h-5 w-5 text-muted-foreground" />
            </button>
          )}
          {listTab === "holdings" && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  localStorage.setItem(HIDE_SMALL_KEY, hideSmall ? "0" : "1");
                  setHideSmall(!hideSmall);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] ${hideSmall ? "bg-primary/15 text-primary" : "text-muted-foreground"}`}
              >
                Hide &lt;$1
              </button>
              <button onClick={() => portfolio.refetch()} className="rounded-full p-1.5 text-muted-foreground hover:bg-accent" aria-label="Refresh">
                <RefreshCw className={`h-4 w-4 ${portfolio.isFetching ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
        </div>
        <ListTabs tab={listTab} onTab={pickTab} />

        {listTab === "holdings" && allocation.length > 1 && !hidden && !isPage && (
          <div className="mt-3 mb-1 px-1">
            <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {allocation.map((a, i) => (
                <div key={a.label} className="rounded-full" style={{ width: `${a.pct * 100}%`, background: BAR_COLORS[i % BAR_COLORS.length] }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              {allocation.map((a, i) => (
                <span key={a.label} className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: BAR_COLORS[i % BAR_COLORS.length] }} />
                  {a.label} {(a.pct * 100).toFixed(0)}%
                </span>
              ))}
            </div>
          </div>
        )}

        <TokenListBody
          tab={listTab}
          holdings={visible}
          unpriced={unpriced}
          hidden={hidden}
          holdingsPending={portfolio.isPending}
          holdingsError={portfolio.error ? (portfolio.error as Error).message : null}
          limit={isPage ? undefined : PREVIEW_ROWS}
          onOpenHolding={(h) => setTokenOpen({ coinType: h.coinType, symbol: h.symbol, name: h.name, iconUrl: h.iconUrl })}
          onBuy={(r) => setTokenOpen({ coinType: r.coinType, symbol: r.symbol, iconUrl: r.iconUrl, priceUsd: r.priceUsd, change24h: r.change24h })}
          onSeeAll={() => goTo(`tokens?tab=${listTab}`)}
          onTab={pickTab}
        />
      </section>
      </div>

      {/* Right column on laptops: game, predictions, earn, perps */}
      {!isPage && network === "mainnet" && (
        <div className="min-w-0 space-y-6 xl:sticky xl:top-20">
          <LofiRunPreview onOpen={() => goTo("game")} />
          <PredictionsPreview onOpen={() => goTo("predict")} />
          <EarnPreview holdings={holdings} onOpen={() => goTo("earn")} />
          <PerpsPreview
            onOpen={(id) => {
              if (id) localStorage.setItem("suish.perpsMarket", id);
              goTo("trade");
            }}
          />
        </div>
      )}

      <SendSheet
        key={`${sendType}|${sendPrefill.to ?? ""}|${sendPrefill.amount ?? ""}`}
        open={sheet === "send"}
        onClose={() => setSheet(null)}
        holdings={holdings}
        initialCoinType={sendType}
        initialTo={sendPrefill.to}
        initialAmount={sendPrefill.amount}
      />
      <ReceiveSheet open={sheet === "receive"} onClose={() => setSheet(null)} address={account.address} name={suins.data} />
      {tokenOpen && (
        <TokenPage
          key={tokenOpen.coinType}
          token={tokenOpen}
          holding={holdings.find((h) => h.coinType === tokenOpen.coinType)}
          onClose={() => setTokenOpen(null)}
          onSend={() => {
            setSendType(tokenOpen.coinType);
            setTokenOpen(null);
            setSheet("send");
          }}
          onReceive={() => {
            setTokenOpen(null);
            setSheet("receive");
          }}
          onSwap={() => goTo(swapLink(tokenOpen.coinType, tokenOpen.coinType === SUI_TYPE ? USDC_TYPE : SUI_TYPE))}
        />
      )}
    </div>
  );
}

/** Small deltas keep enough digits to be visible: 0.0012 → "0.0012". */
function fmtDelta(v: number): string {
  if (v >= 1) return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (v >= 0.01) return v.toFixed(2);
  if (v === 0) return "0.00";
  return v.toFixed(Math.min(6, Math.max(3, -Math.floor(Math.log10(v)) + 1)));
}

function ActionButton({ icon, label, onClick, disabled, primary }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`group flex h-[4.75rem] flex-col items-center justify-center gap-1.5 rounded-3xl text-xs font-semibold transition active:scale-95 disabled:opacity-40 [&_svg]:h-[22px] [&_svg]:w-[22px] ${
        primary
          ? "bg-gradient-to-b from-sky-300 to-primary text-primary-foreground shadow-[0_10px_28px_-10px] shadow-primary/70"
          : "bg-card/80 text-foreground ring-1 ring-white/10 hover:bg-card"
      }`}
    >
      <span className={primary ? "" : "text-primary"}>{icon}</span>
      {label}
    </button>
  );
}
