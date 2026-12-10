import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPrice } from "../lib/prices";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, Copy, Eye, EyeOff, Loader2, MessageCircle, RefreshCw, Snowflake } from "lucide-react";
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
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-2xl border bg-card/70 p-5 text-center backdrop-blur">
        <button
          onClick={() => navigator.clipboard?.writeText(account.address)}
          className="mx-auto mb-3 flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
          title="Copy address"
        >
          {suins.data ?? shortAddress(account.address)}
          <Copy className="h-3 w-3" />
        </button>
        <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
          Net worth
          <button onClick={() => setHidden(!hidden)} aria-label="Hide balance">
            {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </p>
        <p className="mt-1 text-4xl font-bold tracking-tight">
          {portfolio.isPending ? <Loader2 className="mx-auto h-8 w-8 animate-spin" /> : anyPriced ? money(total) : "—"}
        </p>
        {pnl != null && pnlPct != null && (
          <p className={`mt-1 text-sm font-medium ${pnl > 0.000001 ? "text-success" : pnl < -0.000001 ? "text-destructive" : "text-muted-foreground"}`}>
            {hidden ? "••••" : `${pnl >= 0 ? "+" : "-"}$${fmtDelta(Math.abs(pnl))}`}{" "}
            <span className="opacity-90">
              {pnlPct >= 0 ? "+" : ""}
              {pnlPct.toFixed(2)}%
            </span>
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">24h</span>
          </p>
        )}
        {(stakedUsd > 0 || perpsUsd > 0) && (
          <div className="mt-2 flex justify-center gap-4 text-xs text-muted-foreground">
            <span>Wallet {money(walletUsd)}</span>
            {stakedUsd > 0 && <span>Staked {money(stakedUsd)}</span>}
            {perpsUsd > 0 && <span>Perps {money(perpsUsd)}</span>}
          </div>
        )}
        {network !== "mainnet" && <p className="mt-2 text-xs text-amber-300">You're on {network}. Switch to mainnet for real balances.</p>}

        {allocation.length > 1 && !hidden && (
          <div className="mt-4">
            <div className="flex h-2 overflow-hidden rounded-full bg-accent">
              {allocation.map((a, i) => (
                <div key={a.label} style={{ width: `${a.pct * 100}%`, background: BAR_COLORS[i % BAR_COLORS.length] }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              {allocation.map((a, i) => (
                <span key={a.label} className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ background: BAR_COLORS[i % BAR_COLORS.length] }} />
                  {a.label} {(a.pct * 100).toFixed(0)}%
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-4 gap-2.5">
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
          <ActionButton icon={<ArrowLeftRight />} label="Swap" onClick={() => goTo("swap")} />
          <ActionButton icon={<MessageCircle />} label="Yeti" onClick={() => goTo("yeti")} />
        </div>
      </section>

      {/* $LOFI spotlight */}
      {network === "mainnet" && (
        <section className="flex items-center gap-3 rounded-2xl border border-sky-400/30 bg-gradient-to-r from-sky-500/15 to-indigo-500/10 p-4">
          <TokenIcon src={lofiInfo.data?.iconUrl ?? null} symbol="LOFI" size={44} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 font-semibold">
              $LOFI <Snowflake className="h-3.5 w-3.5 text-primary" />
            </p>
            <p className="text-xs text-muted-foreground">
              {lofiPrice.data ? formatUsd(lofiPrice.data) : "…"}
              {lofiHeld ? ` · You hold ${formatAmount(lofiHeld.amount)}` : " · The Yeti of Sui"}
            </p>
          </div>
          <button onClick={() => goTo(swapLink(SUI_TYPE, LOFI_TYPE))} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
            Buy
          </button>
        </section>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex gap-4">
            {(["tokens", "activity"] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`font-semibold capitalize ${view === v ? "" : "text-muted-foreground"}`}>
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
                className={`rounded-full px-2 py-1 text-[11px] ${hideSmall ? "bg-accent text-primary" : "text-muted-foreground"}`}
              >
                Hide &lt;$1
              </button>
              <button onClick={() => portfolio.refetch()} className="rounded-full p-1.5 text-muted-foreground hover:bg-accent" aria-label="Refresh">
                <RefreshCw className={`h-4 w-4 ${portfolio.isFetching ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
        </div>

        {view === "activity" ? (
          <ActivityList />
        ) : portfolio.error ? (
          <p className="rounded-xl border p-4 text-sm text-destructive-foreground">Couldn't load balances: {(portfolio.error as Error).message}</p>
        ) : portfolio.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-card/60" />
            ))}
          </div>
        ) : holdings.length === 0 ? (
          <div className="rounded-xl border bg-card/50 p-6 text-center text-sm text-muted-foreground">
            No tokens yet. Tap <b>Receive</b> to fund your wallet with SUI.
          </div>
        ) : (
          <>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card/60">
              {visible.map((h) => (
                <TokenRow key={h.coinType} h={h} hidden={hidden} onClick={() => setTokenOpen(h)} />
              ))}
            </ul>
            {unpriced.length > 0 && (
              <div className="mt-3">
                <button onClick={() => setShowUnpriced(!showUnpriced)} className="flex w-full items-center justify-between px-1 text-xs text-muted-foreground">
                  <span>Unverified tokens ({unpriced.length})</span>
                  <ChevronDown className={`h-4 w-4 transition ${showUnpriced ? "rotate-180" : ""}`} />
                </button>
                {showUnpriced && (
                  <>
                    <p className="mt-1 px-1 text-[11px] text-amber-300/80">No market price found. Be careful — unknown tokens are often spam.</p>
                    <ul className="mt-2 divide-y overflow-hidden rounded-xl border bg-card/40">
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
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/40">
        <TokenIcon src={h.iconUrl} symbol={h.symbol} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{h.symbol}</p>
          <p className="truncate text-xs text-muted-foreground">
            {h.priceUsd != null ? formatUsd(h.priceUsd) : h.name}
            {h.change24h != null && (
              <span className={`ml-1.5 ${h.change24h > 0 ? "text-success" : h.change24h < 0 ? "text-destructive" : ""}`}>
                {h.change24h >= 0 ? "+" : ""}
                {(h.change24h * 100).toFixed(2)}%
              </span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="font-medium">{hidden ? "••••" : formatAmount(h.amount)}</p>
          <p className="text-xs text-muted-foreground">{hidden ? "" : formatUsd(h.valueUsd)}</p>
        </div>
      </button>
    </li>
  );
}

function ActionButton({ icon, label, onClick, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 rounded-xl bg-accent/70 py-3 text-sm font-medium hover:bg-accent disabled:opacity-40 [&_svg]:h-5 [&_svg]:w-5 [&_svg]:text-primary"
    >
      {icon}
      {label}
    </button>
  );
}
