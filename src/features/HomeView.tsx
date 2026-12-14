import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPrice } from "../lib/prices";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CandlestickChart, ChevronDown, Copy, Eye, EyeOff, RefreshCw, Snowflake } from "lucide-react";
import { useWallet } from "../wallet/WalletProvider";
import { useNetwork } from "../wallet/network";
import { usePortfolio, SUI_TYPE, type TokenHolding } from "../hooks/usePortfolio";
import { useStakes } from "./earn/NativeStaking";
import { TokenIcon } from "../components/TokenIcon";
import { formatAmount, formatUsd, shortAddress } from "../lib/format";
import { LOFI_TYPE } from "../lib/tokens";
import { tokenInfoQuery } from "../hooks/useTokenInfo";
import { SendSheet } from "./SendSheet";
import { ReceiveSheet } from "./ReceiveSheet";
import { TokenSheet } from "./home/TokenSheet";
import { ActivityList } from "./home/ActivityList";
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

export function HomeView({ goTo }: { goTo: (tab: Tab | string) => void }) {
  const { active: account } = useWallet();
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const suins = useSuiNsName(account?.address);
  const stakes = useStakes();
  const suiPrice = usePrice(SUI_TYPE);
  const lofiPrice = usePrice(LOFI_TYPE);
  const lofiInfo = useQuery(tokenInfoQuery(LOFI_TYPE));
  // Perps account value is cached by the Trade tab once the user enables perps.
  const perps = useQuery<{ account: { account: { totalEquityUsd: number } } | null }>({ queryKey: ["af-account", account?.address], enabled: false });

  const [sheet, setSheet] = useState<"send" | "receive" | null>(null);
  const [sendType, setSendType] = useState<string>(SUI_TYPE);
  const [sendPrefill, setSendPrefill] = useState<{ to?: string; amount?: string }>({});

  // Ask Yeti can open Send pre-filled: #home?send=<coinType>&to=…&amount=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
    const type = params.get("send");
    if (!type) return;
    setSendType(type);
    setSendPrefill({ to: params.get("to") ?? undefined, amount: params.get("amount") ?? undefined });
    setSheet("send");
    history.replaceState(null, "", "#home");
  }, []);
  const [tokenOpen, setTokenOpen] = useState<TokenHolding | null>(null);
  const [view, setView] = useState<"tokens" | "activity">("tokens");
  const [hideSmall, setHideSmall] = useState(() => localStorage.getItem(HIDE_SMALL_KEY) === "1");
  const [showUnpriced, setShowUnpriced] = useState(false);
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
    <div className="space-y-6">
      <section className="pt-2">
        <button onClick={() => setHidden(!hidden)} className="flex items-center gap-1.5 text-sm text-muted-foreground" aria-label="Hide balance">
          Net worth {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
        <p className="mt-1 text-[2.75rem] leading-none font-bold tracking-tight tabular-nums">
          {portfolio.isPending ? <span className="inline-block h-11 w-44 animate-pulse rounded-xl bg-card" /> : anyPriced ? money(total) : "$0.00"}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {pnl != null && pnlPct != null && (
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                pnl > 0.000001 ? "bg-success/15 text-success" : pnl < -0.000001 ? "bg-red-400/15 text-red-300" : "bg-card text-muted-foreground"
              }`}
            >
              {hidden ? "••••" : `${pnl >= 0 ? "+" : "-"}$${fmtDelta(Math.abs(pnl))}`} · {pnlPct >= 0 ? "+" : ""}
              {pnlPct.toFixed(2)}%<span className="ml-1 font-normal opacity-70">24h</span>
            </span>
          )}
          <button
            onClick={() => navigator.clipboard?.writeText(account.address)}
            className="flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
            title="Copy address"
          >
            {suins.data ?? shortAddress(account.address)}
            <Copy className="h-3 w-3" />
          </button>
        </div>
        {(stakedUsd > 0 || perpsUsd > 0) && (
          <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
            <span>Wallet {money(walletUsd)}</span>
            {stakedUsd > 0 && <span>Staked {money(stakedUsd)}</span>}
            {perpsUsd > 0 && <span>Perps {money(perpsUsd)}</span>}
          </div>
        )}
        {network !== "mainnet" && <p className="mt-2 text-xs text-amber-300">You're on {network}. Switch to mainnet for real balances.</p>}

        <div className="mt-6 grid grid-cols-4">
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

      {/* $LOFI spotlight */}
      {network === "mainnet" && (
        <button
          onClick={() => goTo(swapLink(SUI_TYPE, LOFI_TYPE))}
          className="flex w-full items-center gap-3 rounded-3xl bg-gradient-to-r from-sky-500/20 via-sky-500/10 to-indigo-500/10 p-3.5 pr-4 text-left"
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

      <section>
        <div className="mb-1 flex items-center justify-between">
          <div className="flex gap-1 rounded-full bg-card/80 p-1">
            {(["tokens", "activity"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize ${view === v ? "bg-accent text-foreground" : "text-muted-foreground"}`}
              >
                {v}
              </button>
            ))}
          </div>
          {view === "tokens" && (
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

        {view === "tokens" && allocation.length > 1 && !hidden && (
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

        {view === "activity" ? (
          <div className="mt-3">
            <ActivityList />
          </div>
        ) : portfolio.error ? (
          <p className="mt-3 rounded-2xl bg-card p-4 text-sm text-destructive-foreground">Couldn't load balances: {(portfolio.error as Error).message}</p>
        ) : portfolio.isPending ? (
          <div className="mt-2 space-y-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 py-3">
                <div className="h-10 w-10 animate-pulse rounded-full bg-card" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-20 animate-pulse rounded bg-card" />
                  <div className="h-3 w-28 animate-pulse rounded bg-card/70" />
                </div>
                <div className="h-3.5 w-14 animate-pulse rounded bg-card" />
              </div>
            ))}
          </div>
        ) : holdings.length === 0 ? (
          <div className="mt-3 rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground">
            No tokens yet. Tap <b>Receive</b> to fund your wallet with SUI.
          </div>
        ) : (
          <>
            <ul className="-mx-2 mt-1">
              {visible.map((h) => (
                <TokenRow key={h.coinType} h={h} hidden={hidden} onClick={() => setTokenOpen(h)} />
              ))}
            </ul>
            {unpriced.length > 0 && (
              <div className="mt-2">
                <button onClick={() => setShowUnpriced(!showUnpriced)} className="flex w-full items-center justify-between px-1 py-2 text-xs text-muted-foreground">
                  <span>Unverified tokens ({unpriced.length})</span>
                  <ChevronDown className={`h-4 w-4 transition ${showUnpriced ? "rotate-180" : ""}`} />
                </button>
                {showUnpriced && (
                  <>
                    <p className="px-1 text-[11px] text-amber-300/80">No market price found. Be careful — unknown tokens are often spam.</p>
                    <ul className="-mx-2 mt-1 opacity-80">
                      {unpriced.map((h) => (
                        <TokenRow key={h.coinType} h={h} hidden={hidden} onClick={() => setTokenOpen(h)} />
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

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
      <TokenSheet
        token={tokenOpen}
        onClose={() => setTokenOpen(null)}
        onSend={(t) => {
          setTokenOpen(null);
          setSendType(t.coinType);
          setSheet("send");
        }}
        onReceive={() => {
          setTokenOpen(null);
          setSheet("receive");
        }}
        onSwap={(t) => goTo(swapLink(t.coinType, t.coinType === SUI_TYPE ? LOFI_TYPE : SUI_TYPE))}
      />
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

function TokenRow({ h, hidden, onClick }: { h: TokenHolding; hidden: boolean; onClick: () => void }) {
  const ch = h.change24h;
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-card/70">
        <TokenIcon src={h.iconUrl} symbol={h.symbol} coinType={h.coinType} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{h.symbol}</p>
          <p className="truncate text-xs text-muted-foreground tabular-nums">{hidden ? "••••" : `${formatAmount(h.amount)} ${h.symbol}`}</p>
        </div>
        <div className="text-right tabular-nums">
          <p className="font-semibold">{hidden ? "••••" : h.valueUsd != null ? formatUsd(h.valueUsd) : "—"}</p>
          <p className={`text-xs ${ch == null ? "text-muted-foreground" : ch > 0 ? "text-success" : ch < 0 ? "text-red-300" : "text-muted-foreground"}`}>
            {ch == null ? (h.priceUsd != null ? formatUsd(h.priceUsd) : "") : `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(2)}%`}
          </p>
        </div>
      </button>
    </li>
  );
}

function ActionButton({ icon, label, onClick, disabled, primary }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="group flex flex-col items-center gap-2 text-xs font-medium text-muted-foreground disabled:opacity-40">
      <span
        className={`flex h-14 w-14 items-center justify-center rounded-full transition-transform group-active:scale-95 [&_svg]:h-6 [&_svg]:w-6 ${
          primary ? "bg-primary text-primary-foreground" : "bg-card text-primary group-hover:bg-accent"
        }`}
      >
        {icon}
      </span>
      <span className="text-foreground/90">{label}</span>
    </button>
  );
}
