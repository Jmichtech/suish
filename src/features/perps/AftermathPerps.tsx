import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ChevronDown, Loader2, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { PerpsChart } from "./PerpsChart";
import { TokenIcon } from "../../components/TokenIcon";
import { logoForSymbol } from "../../lib/logos";
import { useWallet } from "../../wallet/WalletProvider";
import { usePortfolio } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { Sheet } from "../../components/Sheet";
import { formatAmount, formatUsd } from "../../lib/format";
import {
  PerpetualsOrderSide,
  depositTx,
  fetch24h,
  fetchAccount,
  fetchMarkets,
  friendlyError,
  marketBase,
  marketCategory,
  marketImage,
  marketName,
  marketOrderTx,
  marketSymbol,
  onboardTx,
  positionView,
  withdrawTx,
  type PerpetualsAccount,
  type PerpetualsMarket,
  type PerpetualsPosition,
} from "../../lib/aftermathPerps";

export const fmtPrice = (n: number) => (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));

export const priceDecimals = (n: number) => (n >= 1000 ? 1 : n >= 1 ? 3 : n >= 0.01 ? 5 : 7);

export function AftermathPerps({ screenRef, desk = false }: { screenRef?: { current: string }; desk?: boolean } = {}) {
  const wallet = useWallet();
  const address = wallet.active?.address;
  const queryClient = useQueryClient();
  const [marketId, setMarketId] = useState<string | null>(() => localStorage.getItem("suish.perpsMarket"));
  const [funding, setFunding] = useState<"deposit" | "withdraw" | null>(null);
  const [picker, setPicker] = useState(false);
  const [order, setOrder] = useState<"long" | "short" | null>(null);
  const [tab, setTab] = useState<"positions" | "account">("positions");

  const markets = useQuery({ queryKey: ["af-markets"], queryFn: fetchMarkets, refetchInterval: 10_000 });
  const acct = useQuery({ queryKey: ["af-account", address], enabled: !!address, refetchInterval: 8_000, queryFn: () => fetchAccount(address!) });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["af-account"] });
    queryClient.invalidateQueries({ queryKey: ["portfolio"] });
  };

  const selected = markets.data?.find((m) => m.marketId === marketId) ?? markets.data?.[0];
  // Featured chips: the majors first, then the selected market if it isn't one of them.
  const chips = useMemo(() => {
    const all = markets.data ?? [];
    const order = ["BTC", "ETH", "SUI", "SOL"];
    const majors = order.map((b) => all.find((m) => marketBase(m) === b)).filter((m): m is PerpetualsMarket => !!m);
    const rest = all.filter((m) => !majors.includes(m)).slice(0, 4);
    const list = [...majors, ...rest];
    return selected && !list.includes(selected) ? [selected, ...list] : list;
  }, [markets.data, selected]);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  useEffect(() => setLivePrice(null), [selected?.marketId]);
  const price = livePrice ?? selected?.indexPrice ?? 0;
  const day = useQuery({
    queryKey: ["af-24h", selected?.marketId],
    enabled: !!selected,
    refetchInterval: 60_000,
    queryFn: () => fetch24h(selected!.marketId, selected!.indexPrice),
  });
  const account = acct.data?.account ?? null;
  const a = account?.account;
  const positions = (a?.positions ?? []).filter((p) => p.baseAssetAmount !== 0);
  const change = day.data?.change ?? null;

  // Tell Ask Yeti what's on screen (read only when a question is sent, so no re-renders).
  if (screenRef && selected) {
    const pos = positions.map((p) => {
      const m = markets.data?.find((x) => x.marketId === p.marketId);
      return `${m ? marketBase(m) : "?"} ${p.baseAssetAmount > 0 ? "LONG" : "SHORT"} size ${Math.abs(p.baseAssetAmount)}`;
    });
    screenRef.current = [
      `Trade screen (Aftermath perps). Market: ${marketSymbol(selected)}${marketName(selected) ? ` (${marketName(selected)})` : ""}, live price $${fmtPrice(price)}${change != null ? `, 24h ${(change * 100).toFixed(2)}%` : ""}${day.data ? `, 24h high $${fmtPrice(day.data.high)}, low $${fmtPrice(day.data.low)}` : ""}, funding ${(selected.estimatedFundingRate() * 100).toFixed(4)}%, max leverage ${Math.floor(selected.maxLeverage())}x.`,
      a ? `Perps account: equity ${formatUsd(a.totalEquityUsd)}, available ${formatUsd(a.availableCollateralUsd)}, uPnL ${formatUsd(a.totalUnrealizedPnlUsd)}.` : "No perps account yet (needs a USDC deposit).",
      pos.length ? `Open positions: ${pos.join("; ")}.` : "No open positions.",
      desk ? "To trade, tell the user to use the order panel on the right of the chart; you can't place orders." : "To trade, tell the user to tap Long or Short below the chart; you can't place orders.",
    ].join("\n");
  }

  const pick = (id: string) => {
    localStorage.setItem("suish.perpsMarket", id);
    setMarketId(id);
    setPicker(false);
  };

  const accountBox = () =>
    acct.isPending ? (
      <div className="h-28 animate-pulse rounded-3xl bg-card/60" />
    ) : !account ? (
      <div className="rounded-3xl bg-card/70 p-5 text-center border border-white/10">
        <Zap className="mx-auto mb-2 h-7 w-7 text-primary" />
        <p className="font-semibold">Trade perpetuals with leverage</p>
        <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">Long or short BTC, ETH, SUI and more on Aftermath. Deposit USDC to create your perps account.</p>
        {acct.isError && <p className="mt-2 text-sm text-destructive-foreground">{friendlyError(acct.error)}</p>}
        <button onClick={() => setFunding("deposit")} className="mt-4 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
          Deposit USDC to start
        </button>
      </div>
    ) : (
      <div className="rounded-3xl bg-card/70 p-4 border border-white/10">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Perps equity</p>
            <p className="text-2xl font-bold tabular-nums">{formatUsd(a!.totalEquityUsd)}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setFunding("deposit")} className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary" aria-label="Deposit" title="Deposit">
              <ArrowDownToLine className="h-4 w-4" />
            </button>
            <button onClick={() => setFunding("withdraw")} className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary" aria-label="Withdraw" title="Withdraw">
              <ArrowUpFromLine className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat label="Available" value={formatUsd(a!.availableCollateralUsd)} />
          <Stat label="Unrealized PnL" value={`${a!.totalUnrealizedPnlUsd >= 0 ? "+" : ""}${formatUsd(a!.totalUnrealizedPnlUsd)}`} tone={a!.totalUnrealizedPnlUsd >= 0 ? "up" : "down"} />
        </div>
      </div>
    );

  return (
    <div className="space-y-5 xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-6 xl:space-y-0">
      <div className="min-w-0 space-y-5">
      {markets.isError && <p className="text-sm text-destructive-foreground">Couldn't load markets: {friendlyError(markets.error)}</p>}

      {/* Market chips, like Jupiter's: featured markets in a row, the rest behind the chevron */}
      {markets.isPending || !selected ? (
        <div className="h-36 animate-pulse rounded-3xl bg-card/60" />
      ) : (
        <div>
          <div className="-mx-4 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]">
              {chips.map((m) => {
                const on = m.marketId === selected.marketId;
                return (
                  <button
                    key={m.marketId}
                    onClick={() => pick(m.marketId)}
                    className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 text-[15px] font-bold transition ${on ? "bg-white text-background shadow-lg shadow-white/10" : "bg-card/80 text-foreground ring-1 ring-white/10"}`}
                  >
                    <MarketBadge market={m} size={26} />
                    {marketBase(m)}
                    <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${on ? "bg-background/10" : "bg-white/10"}`}>{Math.floor(m.maxLeverage())}x</span>
                  </button>
                );
              })}
            </div>
            <button onClick={() => setPicker(true)} aria-label="All markets" className="mr-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card/80 ring-1 ring-white/10">
              <ChevronDown className="h-5 w-5" />
            </button>
          </div>

          {/* Price + 24h stats */}
          <div className="mt-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <FlashPrice value={price} />
              {change != null && (
                <>
                  <p className={`mt-1.5 text-lg font-semibold tabular-nums ${change >= 0 ? "text-success" : "text-red-300"}`}>
                    {change >= 0 ? "+" : "−"}${fmtPrice(Math.abs(price - price / (1 + change)))}
                  </p>
                  <span className={`mt-1 inline-block rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums ${change >= 0 ? "bg-success/15 text-success" : "bg-red-400/15 text-red-300"}`}>
                    {change >= 0 ? "+" : ""}
                    {(change * 100).toFixed(2)}% (24h)
                  </span>
                </>
              )}
            </div>
            <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-4 gap-y-1 pt-1 text-sm">
              {[
                ["24H Vol", day.data ? compactUsd(day.data.volumeUsd) : "—"],
                ["24H High", day.data ? `$${fmtPrice(day.data.high)}` : "—"],
                ["24H Low", day.data ? `$${fmtPrice(day.data.low)}` : "—"],
                ["Funding", `${(selected.estimatedFundingRate() * 100).toFixed(4)}%`],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className={`text-right font-semibold tabular-nums ${k === "Funding" ? (selected.estimatedFundingRate() >= 0 ? "text-success" : "text-red-300") : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      {selected && <PerpsChart key={selected.marketId} marketId={selected.marketId} price={selected.indexPrice} decimals={priceDecimals(price)} onLivePrice={setLivePrice} />}

      {/* Positions / Account, like Jupiter's tabs */}
      <section>
        <div className="-mx-4 mb-3 flex gap-6 border-b border-white/10 px-4">
          {(["positions", "account"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`relative pb-2.5 text-[17px] font-bold ${tab === t ? "text-foreground" : "text-muted-foreground"}`}>
              {t === "positions" ? `Positions (${positions.length})` : "Account"}
              {tab === t && <span className="absolute inset-x-3 -bottom-px h-[3px] rounded-full bg-primary" />}
            </button>
          ))}
        </div>
        {tab === "account" || !account ? (
          accountBox()
        ) : positions.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-3xl border border-dashed border-white/10 px-6 py-8 text-center">
            <TrendingUp className="mb-1 h-7 w-7 text-primary" />
            <p className="font-semibold">No open positions</p>
            <p className="text-sm text-muted-foreground">{desk ? "Open a trade from the order panel." : "Open a trade with Long or Short below."}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {positions.map((p) => (
              <PositionCard key={p.marketId} position={p} market={markets.data?.find((m) => m.marketId === p.marketId)} account={account} onDone={refresh} />
            ))}
          </div>
        )}
      </section>
      </div>

      {/* Desktop: order panel and account beside the chart */}
      {desk && (
        <aside className="sticky top-20 space-y-4">
          {selected ? (
            <div className="rounded-3xl border border-white/10 bg-card/70 p-4">
              <p className="mb-3 flex items-center gap-2 text-base font-bold">
                <MarketBadge market={selected} size={24} /> {marketSymbol(selected)}
              </p>
              <TradePanel key={selected.marketId} market={selected} account={account} onDone={refresh} onNeedAccount={() => setFunding("deposit")} />
            </div>
          ) : (
            <div className="h-96 animate-pulse rounded-3xl bg-card/60" />
          )}
          {account && accountBox()}
        </aside>
      )}

      {selected && !desk && (
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 lg:bottom-0 lg:left-64 bg-gradient-to-t from-background via-background/95 to-transparent pt-3 pb-3">
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-3 px-4">
            <button onClick={() => (account ? setOrder("long") : setFunding("deposit"))} className="flex items-center justify-center gap-1.5 rounded-full bg-[oklch(0.42_0.09_150)] py-4 text-lg font-bold text-[oklch(0.86_0.17_150)] active:scale-[0.98]">
              <TrendingUp className="h-4 w-4" /> Long
            </button>
            <button onClick={() => (account ? setOrder("short") : setFunding("deposit"))} className="flex items-center justify-center gap-1.5 rounded-full bg-[oklch(0.36_0.08_20)] py-4 text-lg font-bold text-[oklch(0.75_0.17_20)] active:scale-[0.98]">
              <TrendingDown className="h-4 w-4" /> Short
            </button>
          </div>
        </div>
      )}

      <Sheet open={picker} title="Markets" onClose={() => setPicker(false)}>
        <MarketPicker markets={markets.data ?? []} selectedId={selected?.marketId} onPick={pick} />
      </Sheet>

      <Sheet open={order !== null && !!selected} title={selected ? marketSymbol(selected) : "Order"} onClose={() => setOrder(null)}>
        {selected && order && (
          <TradePanel
            key={`${selected.marketId}-${order}`}
            market={selected}
            account={account}
            initialLong={order === "long"}
            onDone={refresh}
            onNeedAccount={() => {
              setOrder(null);
              setFunding("deposit");
            }}
          />
        )}
      </Sheet>

      <FundingSheet mode={funding} onClose={() => setFunding(null)} account={account} available={a?.availableCollateral ?? 0} onDone={refresh} />
    </div>
  );
}

function MarketBadge({ market, size = 30 }: { market: PerpetualsMarket; size?: number }) {
  const base = marketBase(market);
  return <TokenIcon src={marketImage(market)} fallbackSrc={logoForSymbol(base)} symbol={base} size={size} />;
}

function MarketPicker({ markets, selectedId, onPick }: { markets: PerpetualsMarket[]; selectedId?: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const cats = useMemo(() => ["All", ...new Set(markets.map((m) => marketCategory(m)).filter((c): c is string => !!c))], [markets]);
  const needle = q.trim().toLowerCase();
  const list = markets.filter(
    (m) => (cat === "All" || marketCategory(m) === cat) && (!needle || marketBase(m).toLowerCase().includes(needle) || (marketName(m) ?? "").toLowerCase().includes(needle)),
  );
  return (
    <div className="space-y-3">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search BTC, Tesla, gold…" className="w-full rounded-full bg-background/60 px-4 py-2.5 text-sm outline-none ring-1 ring-border focus:ring-primary" />
      {cats.length > 2 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
          {cats.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${cat === c ? "bg-primary/15 text-primary" : "bg-accent/60 text-muted-foreground"}`}>
              {c}
            </button>
          ))}
        </div>
      )}
      <ul className="-mx-2">
        {list.map((m) => (
          <li key={m.marketId}>
            <button onClick={() => onPick(m.marketId)} className={`flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-accent/50 ${m.marketId === selectedId ? "bg-accent/50" : ""}`}>
              <MarketBadge market={m} size={36} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold">
                  {marketBase(m)}
                  <span className="rounded bg-accent px-1 py-px text-[10px] font-medium text-muted-foreground">{Math.floor(m.maxLeverage())}x</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">{marketName(m) ?? marketSymbol(m)}</span>
              </span>
              <span className="font-semibold tabular-nums">${fmtPrice(m.indexPrice)}</span>
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No markets match.</li>}
      </ul>
    </div>
  );
}

/** Price that flashes green or red on every tick, like an exchange ticker. */
function FlashPrice({ value }: { value: number }) {
  const prev = useRef(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === prev.current) return;
    setDir(value > prev.current ? "up" : "down");
    prev.current = value;
    const t = setTimeout(() => setDir(null), 450);
    return () => clearTimeout(t);
  }, [value]);
  return (
    <p className={`text-[2.1rem] leading-none font-bold tracking-tight tabular-nums transition-colors duration-300 ${dir === "up" ? "text-success" : dir === "down" ? "text-red-300" : ""}`}>${fmtPrice(value)}</p>
  );
}

function compactUsd(v: number) {
  if (!(v > 0)) return "—";
  return "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={`text-sm font-semibold ${tone === "up" ? "text-success" : tone === "down" ? "text-destructive-foreground" : ""}`}>{value}</p>
    </div>
  );
}

export function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function TradePanel({ market, account, onDone, onNeedAccount, initialLong = true }: { market: PerpetualsMarket; account: PerpetualsAccount | null; onDone: () => void; onNeedAccount: () => void; initialLong?: boolean }) {
  const wallet = useWallet();
  const [long, setLong] = useState(initialLong);
  const [sizeUsd, setSizeUsd] = useState("");
  const maxLev = Math.max(1, Math.floor(market.maxLeverage()));
  const [leverage, setLeverage] = useState(Math.min(5, maxLev));
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string }>({ kind: "idle" });

  useEffect(() => {
    setLeverage((l) => Math.min(l, maxLev));
    setStatus({ kind: "idle" });
  }, [market.marketId, maxLev]);

  const price = market.indexPrice;
  const usd = Number(sizeUsd) || 0;
  const margin = usd / leverage;
  const fee = usd * market.marketParams.takerFee;
  const mmr = market.marketParams.marginRatioMaintenance;
  const liq = price > 0 ? (long ? price * (1 - 1 / leverage + mmr) : price * (1 + 1 / leverage - mmr)) : 0;
  const minUsd = market.marketParams.minOrderUsdValue;
  const available = account?.account.availableCollateralUsd ?? 0;
  const funding = market.estimatedFundingRate();

  const error = !sizeUsd
    ? null
    : !(usd > 0)
      ? "Enter a size"
      : usd < minUsd
        ? `Minimum order is ${formatUsd(minUsd)}`
        : account && margin + fee > available
          ? "Not enough margin — deposit more USDC"
          : null;

  async function submit() {
    if (!account) return onNeedAccount();
    if (error || !usd) return;
    setStatus({ kind: "pending" });
    try {
      const { tx } = await marketOrderTx({ account, market, side: long ? PerpetualsOrderSide.Bid : PerpetualsOrderSide.Ask, baseSize: usd / price, leverage });
      await wallet.signAndExecute(tx, { note: { title: `${long ? "Long" : "Short"} ${marketBase(market)} ${leverage}x`, via: "Aftermath Perps", detail: `${formatUsd(usd)} position` } });
      setStatus({ kind: "done", msg: `${long ? "Long" : "Short"} opened` });
      setSizeUsd("");
      onDone();
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyError(e) });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Mark <span className="font-semibold text-foreground">${fmtPrice(price)}</span>
        </span>
        <span>
          Funding {(funding * 100).toFixed(4)}% · Max {maxLev}x
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setLong(true)} className={`flex items-center justify-center gap-1.5 rounded-full py-2.5 font-semibold ${long ? "bg-success text-background" : "bg-accent text-muted-foreground"}`}>
          <TrendingUp className="h-4 w-4" /> Long
        </button>
        <button onClick={() => setLong(false)} className={`flex items-center justify-center gap-1.5 rounded-full py-2.5 font-semibold ${!long ? "bg-red-400 text-background" : "bg-accent text-muted-foreground"}`}>
          <TrendingDown className="h-4 w-4" /> Short
        </button>
      </div>

      <label className="block">
        <span className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>Size (USD)</span>
          {account && <span>Available: {formatUsd(available)}</span>}
        </span>
        <input type="number" inputMode="decimal" value={sizeUsd} onChange={(e) => setSizeUsd(e.target.value)} placeholder="0" className="w-full rounded-xl border bg-background/50 px-3 py-2.5 text-xl font-semibold outline-none focus:border-primary" />
        {usd > 0 && price > 0 && (
          <span className="mt-1 block text-xs text-muted-foreground">
            ≈ {formatAmount(usd / price, 6)} {marketBase(market)}
          </span>
        )}
      </label>

      <LeveragePicker value={leverage} max={maxLev} onChange={setLeverage} />

      {usd > 0 && (
        <div className="space-y-1.5 rounded-xl bg-background/40 p-3 text-xs">
          <Line label="Margin required" value={formatUsd(margin)} />
          <Line label="Est. fee" value={formatUsd(fee)} />
          <Line label="Est. liquidation price" value={liq > 0 ? `$${fmtPrice(liq)}` : "—"} />
        </div>
      )}

      {error && <p className="text-sm text-destructive-foreground">{error}</p>}
      <StatusBox status={status} />

      <button
        onClick={submit}
        disabled={status.kind === "pending" || (!!account && (!!error || !usd))}
        className={`flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-semibold text-background disabled:opacity-40 ${long ? "bg-success" : "bg-red-400"}`}
      >
        {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
        {!account ? "Deposit USDC to trade" : `${long ? "Long" : "Short"} ${marketBase(market)}${usd > 0 ? ` · ${formatUsd(usd)}` : ""}`}
      </button>
    </div>
  );
}

export function LeveragePicker({ value, max, onChange }: { value: number; max: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted-foreground">
        <span>Leverage</span>
        <span className="font-semibold text-foreground">{value}x</span>
      </div>
      <input type="range" min={1} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-sky-400" />
      <div className="mt-1 flex gap-1.5">
        {[1, 2, 3, 5, 10, 20].filter((l) => l <= max).map((l) => (
          <button key={l} onClick={() => onChange(l)} className={`flex-1 rounded-lg border py-1 text-xs ${value === l ? "border-primary bg-accent" : ""}`}>
            {l}x
          </button>
        ))}
      </div>
    </div>
  );
}

export function StatusBox({ status }: { status: { kind: string; msg?: string } }) {
  if (status.kind === "error")
    return (
      <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
      </div>
    );
  if (status.kind === "done")
    return (
      <div className="flex items-center gap-2 rounded-xl bg-success/15 p-3 text-sm text-success">
        <CheckCircle2 className="h-4 w-4" /> {status.msg}
      </div>
    );
  return null;
}

function PositionCard({ position, market, account, onDone }: { position: PerpetualsPosition; market?: PerpetualsMarket; account: PerpetualsAccount; onDone: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = positionView(position, market);
  const roe = v.margin > 0 ? v.pnlUsd / v.margin : 0;

  async function close() {
    if (!market) return;
    setBusy(true);
    setError(null);
    try {
      const { tx } = await marketOrderTx({ account, market, side: v.long ? PerpetualsOrderSide.Ask : PerpetualsOrderSide.Bid, baseSize: v.size, leverage: 1, reduceOnly: true });
      await wallet.signAndExecute(tx, { note: { title: `Closed ${marketBase(market)} ${v.long ? "long" : "short"}`, via: "Aftermath Perps" } });
      onDone();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-3xl bg-card/70 p-4 border border-white/10">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 font-semibold">
          {market && <MarketBadge market={market} size={26} />}
          {market ? marketBase(market) : "Market"}{" "}
          <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${v.long ? "bg-success/20 text-success" : "bg-red-400/20 text-red-300"}`}>{v.long ? "Long" : "Short"}</span>
        </p>
        <p className={`text-right font-semibold ${v.pnlUsd >= 0 ? "text-success" : "text-destructive-foreground"}`}>
          {v.pnlUsd >= 0 ? "+" : ""}
          {formatUsd(v.pnlUsd)} <span className="text-xs">({(roe * 100).toFixed(1)}%)</span>
        </p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <Line label="Size" value={`${formatAmount(v.size, 6)}`} />
        <Line label="Value" value={formatUsd(v.valueUsd)} />
        <Line label="Entry" value={`$${fmtPrice(v.entry)}`} />
        <Line label="Price" value={`$${fmtPrice(v.price)}`} />
        <Line label="Margin" value={formatUsd(v.margin)} />
      </div>
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
      <button onClick={close} disabled={busy || !market} className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-accent py-2.5 text-sm font-medium disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Close position
      </button>
    </div>
  );
}

function FundingSheet({ mode, onClose, account, available, onDone }: { mode: "deposit" | "withdraw" | null; onClose: () => void; account: PerpetualsAccount | null; available: number; onDone: () => void }) {
  const wallet = useWallet();
  const portfolio = usePortfolio();
  const walletUsdc = useMemo(() => portfolio.data?.find((h) => h.coinType === USDC_TYPE)?.amount ?? 0, [portfolio.data]);
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string }>({ kind: "idle" });
  const deposit = mode === "deposit";
  const max = deposit ? walletUsdc : available;
  const n = Number(amount);
  const error = !amount ? null : !(n > 0) ? "Enter an amount" : n > max ? (deposit ? "Not enough USDC in your wallet" : "More than you can withdraw") : null;

  function close() {
    setAmount("");
    setStatus({ kind: "idle" });
    onClose();
  }

  async function submit() {
    if (error || !amount || !wallet.active) return;
    setStatus({ kind: "pending" });
    try {
      const tx = deposit ? (account ? await depositTx(account, n) : await onboardTx(wallet.active.address, n)) : await withdrawTx(account!, n);
      await wallet.signAndExecute(tx, { note: { title: deposit ? "Deposited to Perps" : "Withdrew from Perps", via: "Aftermath Perps" } });
      setStatus({ kind: "done", msg: deposit ? `${amount} USDC deposited` : `${amount} USDC withdrawn to your wallet` });
      onDone();
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyError(e) });
    }
  }

  return (
    <Sheet open={mode !== null} title={deposit ? (account ? "Deposit USDC" : "Create perps account") : "Withdraw USDC"} onClose={close}>
      {status.kind === "done" ? (
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="font-semibold">{status.msg}</p>
          <button onClick={close} className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{deposit ? "USDC from your Suish wallet becomes margin for perps trading on Aftermath." : "Move free USDC from your perps account back to your Suish wallet."}</p>
          <div>
            <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
              <span>Amount (USDC)</span>
              <button onClick={() => setAmount(max > 0 ? String(Math.floor(max * 100) / 100) : "")} className="text-primary">
                Max: {formatAmount(max, 2)}
              </button>
            </div>
            <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus className="w-full rounded-xl border bg-background/50 px-3 py-3 text-2xl font-semibold outline-none focus:border-primary" />
            {deposit && walletUsdc === 0 && <p className="mt-1.5 text-xs text-muted-foreground">No USDC yet? Swap some SUI to USDC in the Swap tab.</p>}
          </div>
          {error && <p className="text-sm text-destructive-foreground">{error}</p>}
          <StatusBox status={status} />
          <button onClick={submit} disabled={!amount || !!error || status.kind === "pending"} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
            {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
            {status.kind === "pending" ? "Confirming…" : deposit ? "Deposit" : "Withdraw"}
          </button>
        </div>
      )}
    </Sheet>
  );
}
