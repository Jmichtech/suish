import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Loader2, TrendingDown, TrendingUp, X, Zap } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { Sheet } from "../../components/Sheet";
import { formatAmount, formatUsd } from "../../lib/format";
import {
  OrderSide,
  fetchMarkets,
  friendlyPerpsError,
  fromE9,
  getTradingSdk,
  hasTradingSession,
  maxLeverage,
  placeOrder,
  toE9,
  type Market,
  type Position,
  type TickerResponse,
} from "../../lib/perps";

const base = (symbol: string) => symbol.replace("-PERP", "");
const fmtPrice = (n: number) => (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));

function useTradingSession() {
  const wallet = useWallet();
  const address = wallet.active?.address;
  const [ready, setReady] = useState(() => (address ? hasTradingSession(address) : false));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setReady(address ? hasTradingSession(address) : false);
    setError(null);
  }, [address]);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await getTradingSdk(wallet.getActiveKeypair());
      setReady(true);
    } catch (e) {
      setError(friendlyPerpsError(e));
    } finally {
      setBusy(false);
    }
  }

  const sdk = () => getTradingSdk(wallet.getActiveKeypair());
  return { ready, busy, error, connect, sdk, address };
}

export function PerpsView() {
  const { network } = useNetwork();
  const session = useTradingSession();
  const queryClient = useQueryClient();
  const [symbol, setSymbol] = useState<string | null>(null);
  const [funding, setFunding] = useState<"deposit" | "withdraw" | null>(null);

  const markets = useQuery({ queryKey: ["perps-markets"], queryFn: fetchMarkets, refetchInterval: 10_000, enabled: network === "mainnet" });

  const account = useQuery({
    queryKey: ["perps-account", session.address],
    enabled: session.ready && !!session.address,
    refetchInterval: 8_000,
    queryFn: async () => {
      const sdk = await session.sdk();
      const [acct, orders] = await Promise.all([sdk.accountDataApi.getAccountDetails(session.address), sdk.getOpenOrders()]);
      return { account: acct.data, orders: orders.data };
    },
  });

  const selected = markets.data?.markets.find((m) => m.symbol === symbol) ?? markets.data?.markets[0];
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["perps-account"] });

  if (network !== "mainnet") {
    return <p className="rounded-2xl border bg-card/60 p-6 text-center text-sm text-muted-foreground">Perps trade on Sui mainnet. Switch networks in Settings.</p>;
  }

  const acct = account.data?.account;
  const positions = (acct?.positions ?? []).filter((p) => fromE9(p.sizeE9) > 0);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <h1 className="text-2xl font-bold">Perps</h1>
        <span className="text-xs text-muted-foreground">Powered by Bluefin</span>
      </div>

      {/* Account */}
      {!session.ready ? (
        <div className="rounded-2xl border bg-card/70 p-5 text-center">
          <Zap className="mx-auto mb-2 h-8 w-8 text-primary" />
          <p className="font-semibold">Trade perpetuals with leverage</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">Long or short BTC, ETH, SUI and more. Enabling signs a login message for Bluefin — no gas, no funds moved.</p>
          {session.error && <p className="mt-3 text-sm text-destructive-foreground">{session.error}</p>}
          <button onClick={session.connect} disabled={session.busy} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-50">
            {session.busy && <Loader2 className="h-4 w-4 animate-spin" />} Enable perps trading
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border bg-card/70 p-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label="Account value" value={acct ? formatUsd(fromE9(acct.totalAccountValueE9)) : "…"} />
            <Stat label="Available" value={acct ? formatUsd(fromE9(acct.marginAvailableE9)) : "…"} />
            <Stat
              label="Unrealized PnL"
              value={acct ? formatUsd(fromE9(acct.totalUnrealizedPnlE9)) : "…"}
              tone={acct ? (fromE9(acct.totalUnrealizedPnlE9) >= 0 ? "up" : "down") : undefined}
            />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button onClick={() => setFunding("deposit")} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium">
              <ArrowDownToLine className="h-4 w-4 text-primary" /> Deposit USDC
            </button>
            <button onClick={() => setFunding("withdraw")} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium">
              <ArrowUpFromLine className="h-4 w-4 text-primary" /> Withdraw
            </button>
          </div>
        </div>
      )}

      {/* Markets */}
      {markets.isError && <p className="text-sm text-destructive-foreground">Couldn't load markets: {friendlyPerpsError(markets.error)}</p>}
      {markets.isPending ? (
        <div className="h-16 animate-pulse rounded-2xl bg-card/60" />
      ) : (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {markets.data?.markets.map((m) => {
            const t = markets.data!.tickers[m.symbol];
            const ch = fromE9(t?.priceChangePercent24hrE9);
            const active = selected?.symbol === m.symbol;
            return (
              <button key={m.symbol} onClick={() => setSymbol(m.symbol)} className={`shrink-0 rounded-xl border px-3 py-2 text-left ${active ? "border-primary bg-accent" : "bg-card/60"}`}>
                <p className="text-sm font-semibold">{base(m.symbol)}</p>
                <p className="text-xs">
                  {t ? fmtPrice(fromE9(t.markPriceE9)) : "…"} <span className={ch >= 0 ? "text-success" : "text-destructive-foreground"}>{(ch * 100).toFixed(2)}%</span>
                </p>
              </button>
            );
          })}
        </div>
      )}

      {selected && markets.data && (
        <TradePanel
          market={selected}
          ticker={markets.data.tickers[selected.symbol]}
          session={session}
          available={acct ? fromE9(acct.marginAvailableE9) : 0}
          onPlaced={refresh}
        />
      )}

      {/* Positions */}
      {session.ready && (
        <section className="space-y-2">
          <h2 className="px-1 font-semibold">Positions</h2>
          {positions.length === 0 ? (
            <p className="rounded-2xl border bg-card/50 p-4 text-center text-sm text-muted-foreground">No open positions.</p>
          ) : (
            positions.map((p) => <PositionCard key={p.symbol} position={p} market={markets.data?.markets.find((m) => m.symbol === p.symbol)} session={session} onDone={refresh} />)
          )}
          {(account.data?.orders?.length ?? 0) > 0 && (
            <>
              <h2 className="px-1 pt-2 font-semibold">Open orders</h2>
              {account.data!.orders.map((o) => (
                <div key={o.orderHash} className="flex items-center gap-3 rounded-xl border bg-card/60 p-3 text-sm">
                  <span className={o.side === "LONG" ? "text-success" : "text-destructive-foreground"}>{o.side === "LONG" ? "Long" : "Short"}</span>
                  <span className="flex-1">
                    {fromE9(o.quantityE9)} {base(o.symbol)} @ {fmtPrice(fromE9(o.priceE9))}
                  </span>
                  <button
                    onClick={async () => {
                      const sdk = await session.sdk();
                      await sdk.cancelOrder({ symbol: o.symbol, orderHashes: [o.orderHash] }).catch(() => undefined);
                      refresh();
                    }}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent"
                    aria-label="Cancel order"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </>
          )}
        </section>
      )}

      <FundingSheet mode={funding} onClose={() => setFunding(null)} session={session} withdrawable={acct ? fromE9(acct.assets.find((a) => a.symbol === "USDC")?.maxWithdrawQuantityE9) : 0} onDone={refresh} />
      <p className="text-center text-xs text-muted-foreground">Leverage trading is risky — you can lose your whole margin. Trade small.</p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={`text-sm font-semibold ${tone === "up" ? "text-success" : tone === "down" ? "text-destructive-foreground" : ""}`}>{value}</p>
    </div>
  );
}

type Session = ReturnType<typeof useTradingSession>;

function TradePanel({ market, ticker, session, available, onPlaced }: { market: Market; ticker?: TickerResponse; session: Session; available: number; onPlaced: () => void }) {
  const [side, setSide] = useState<OrderSide>(OrderSide.Long);
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [sizeUsd, setSizeUsd] = useState("");
  const [limit, setLimit] = useState("");
  const maxLev = maxLeverage(market);
  const [leverage, setLeverage] = useState(Math.min(5, maxLev));
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string }>({ kind: "idle" });

  useEffect(() => {
    setLeverage((l) => Math.min(l, maxLev));
    setStatus({ kind: "idle" });
  }, [market.symbol, maxLev]);

  const mark = fromE9(ticker?.markPriceE9);
  const change = fromE9(ticker?.priceChangePercent24hrE9);
  const fundingRate = fromE9(ticker?.lastFundingRateE9);
  const price = kind === "limit" && Number(limit) > 0 ? Number(limit) : mark;
  const usd = Number(sizeUsd) || 0;
  const qty = price > 0 ? usd / price : 0;
  const step = fromE9(market.stepSizeE9) || 0.0001;
  const qtySnapped = Math.floor(qty / step) * step;
  const minQty = fromE9(market.minOrderQuantityE9);
  const margin = usd / leverage;
  const fee = usd * fromE9(market.defaultTakerFeeE9);
  const mmr = fromE9(market.maintenanceMarginRatioE9);
  const liq = price > 0 ? (side === OrderSide.Long ? price * (1 - 1 / leverage + mmr) : price * (1 + 1 / leverage - mmr)) : 0;

  const error = !sizeUsd
    ? null
    : !(usd > 0)
      ? "Enter a size"
      : qtySnapped < minQty
        ? `Minimum size is ${minQty} ${market.baseAssetSymbol} (~${formatUsd(minQty * price)})`
        : session.ready && margin + fee > available
          ? "Not enough margin — deposit USDC first"
          : kind === "limit" && !(Number(limit) > 0)
            ? "Enter a limit price"
            : null;

  async function submit() {
    if (!session.ready) return session.connect();
    if (error || !usd) return;
    setStatus({ kind: "pending" });
    try {
      const sdk = await session.sdk();
      await placeOrder(sdk, { market, side, quantity: qtySnapped, leverage, markPrice: mark, limitPrice: kind === "limit" ? Number(limit) : undefined });
      setStatus({ kind: "done", msg: kind === "market" ? "Order filled" : "Limit order placed" });
      setSizeUsd("");
      setTimeout(onPlaced, 800);
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyPerpsError(e) });
    }
  }

  const long = side === OrderSide.Long;
  return (
    <div className="space-y-4 rounded-2xl border bg-card/70 p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-lg font-bold">{market.symbol}</p>
          <p className="text-xs text-muted-foreground">
            Funding {(fundingRate * 100).toFixed(4)}% · Max {maxLev}x
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">${fmtPrice(mark)}</p>
          <p className={`text-xs ${change >= 0 ? "text-success" : "text-destructive-foreground"}`}>{(change * 100).toFixed(2)}% 24h</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setSide(OrderSide.Long)} className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold ${long ? "bg-success text-background" : "bg-accent text-muted-foreground"}`}>
          <TrendingUp className="h-4 w-4" /> Long
        </button>
        <button onClick={() => setSide(OrderSide.Short)} className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold ${!long ? "bg-red-400 text-background" : "bg-accent text-muted-foreground"}`}>
          <TrendingDown className="h-4 w-4" /> Short
        </button>
      </div>

      <div className="flex gap-4 text-sm">
        {(["market", "limit"] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`capitalize ${kind === k ? "font-semibold text-primary" : "text-muted-foreground"}`}>
            {k}
          </button>
        ))}
      </div>

      {kind === "limit" && (
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">Limit price (USD)</span>
          <input type="number" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={fmtPrice(mark)} className="w-full rounded-xl border bg-background/50 px-3 py-2.5 outline-none focus:border-primary" />
        </label>
      )}

      <label className="block">
        <span className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>Size (USD)</span>
          {session.ready && <span>Available: {formatUsd(available)}</span>}
        </span>
        <input type="number" inputMode="decimal" value={sizeUsd} onChange={(e) => setSizeUsd(e.target.value)} placeholder="0" className="w-full rounded-xl border bg-background/50 px-3 py-2.5 text-xl font-semibold outline-none focus:border-primary" />
        {qtySnapped > 0 && (
          <span className="mt-1 block text-xs text-muted-foreground">
            ≈ {formatAmount(qtySnapped, 6)} {market.baseAssetSymbol}
          </span>
        )}
      </label>

      <div>
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>Leverage</span>
          <span className="font-semibold text-foreground">{leverage}x</span>
        </div>
        <input type="range" min={1} max={maxLev} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} className="w-full accent-sky-400" />
        <div className="mt-1 flex gap-1.5">
          {[1, 2, 5, 10, 20].filter((l) => l <= maxLev).map((l) => (
            <button key={l} onClick={() => setLeverage(l)} className={`flex-1 rounded-lg border py-1 text-xs ${leverage === l ? "border-primary bg-accent" : ""}`}>
              {l}x
            </button>
          ))}
        </div>
      </div>

      {usd > 0 && (
        <div className="space-y-1.5 rounded-xl bg-background/40 p-3 text-xs">
          <Line label="Margin required" value={formatUsd(margin)} />
          <Line label="Est. fee" value={formatUsd(fee)} />
          <Line label="Est. liquidation price" value={liq > 0 ? `$${fmtPrice(liq)}` : "—"} />
        </div>
      )}

      {error && <p className="text-sm text-destructive-foreground">{error}</p>}
      {status.kind === "error" && (
        <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
        </div>
      )}
      {status.kind === "done" && (
        <div className="flex items-center gap-2 rounded-xl bg-success/15 p-3 text-sm text-success">
          <CheckCircle2 className="h-4 w-4" /> {status.msg}
        </div>
      )}

      <button
        onClick={submit}
        disabled={status.kind === "pending" || session.busy || (session.ready && (!!error || !usd))}
        className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 font-semibold text-background disabled:opacity-40 ${long ? "bg-success" : "bg-red-400"}`}
      >
        {(status.kind === "pending" || session.busy) && <Loader2 className="h-4 w-4 animate-spin" />}
        {!session.ready ? "Enable perps to trade" : `${long ? "Long" : "Short"} ${base(market.symbol)}${usd > 0 ? ` · ${formatUsd(usd)}` : ""}`}
      </button>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function PositionCard({ position: p, market, session, onDone }: { position: Position; market?: Market; session: Session; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pnl = fromE9(p.unrealizedPnlE9);
  const size = fromE9(p.sizeE9);
  const long = p.side === "LONG";
  const margin = fromE9(p.isIsolated ? p.isolatedMarginE9 : p.marginRequiredE9);
  const roe = margin > 0 ? pnl / margin : 0;

  async function close() {
    if (!market) return;
    setBusy(true);
    setError(null);
    try {
      const sdk = await session.sdk();
      await placeOrder(sdk, {
        market,
        side: long ? OrderSide.Short : OrderSide.Long,
        quantity: size,
        leverage: Math.max(1, Math.round(fromE9(p.clientSetLeverageE9))),
        markPrice: fromE9(p.markPriceE9),
        reduceOnly: true,
        slippage: 0.02,
      });
      setTimeout(onDone, 800);
    } catch (e) {
      setError(friendlyPerpsError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border bg-card/60 p-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold">
          {base(p.symbol)} <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${long ? "bg-success/20 text-success" : "bg-red-400/20 text-red-300"}`}>{long ? "Long" : "Short"} {Math.round(fromE9(p.clientSetLeverageE9))}x</span>
        </p>
        <p className={`text-right font-semibold ${pnl >= 0 ? "text-success" : "text-destructive-foreground"}`}>
          {pnl >= 0 ? "+" : ""}
          {formatUsd(pnl)} <span className="text-xs">({(roe * 100).toFixed(1)}%)</span>
        </p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <Line label="Size" value={`${formatAmount(size, 6)} ${market?.baseAssetSymbol ?? ""}`} />
        <Line label="Value" value={formatUsd(fromE9(p.notionalValueE9))} />
        <Line label="Entry" value={`$${fmtPrice(fromE9(p.avgEntryPriceE9))}`} />
        <Line label="Mark" value={`$${fmtPrice(fromE9(p.markPriceE9))}`} />
        <Line label="Liq. price" value={`$${fmtPrice(fromE9(p.liquidationPriceE9))}`} />
        <Line label="Margin" value={formatUsd(margin)} />
      </div>
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
      <button onClick={close} disabled={busy || !market} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-sm font-medium disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Close position
      </button>
    </div>
  );
}

function FundingSheet({ mode, onClose, session, withdrawable, onDone }: { mode: "deposit" | "withdraw" | null; onClose: () => void; session: Session; withdrawable: number; onDone: () => void }) {
  const portfolio = usePortfolio();
  const queryClient = useQueryClient();
  const walletUsdc = useMemo(() => portfolio.data?.find((h) => h.coinType === USDC_TYPE)?.amount ?? 0, [portfolio.data]);
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string }>({ kind: "idle" });
  const deposit = mode === "deposit";
  const max = deposit ? walletUsdc : withdrawable;
  const n = Number(amount);
  const error = !amount ? null : !(n > 0) ? "Enter an amount" : n > max ? (deposit ? "Not enough USDC in your wallet" : "More than you can withdraw") : null;

  function close() {
    setAmount("");
    setStatus({ kind: "idle" });
    onClose();
  }

  async function submit() {
    if (error || !amount) return;
    setStatus({ kind: "pending" });
    try {
      const sdk = await session.sdk();
      if (deposit) await sdk.deposit(toE9(n));
      else await sdk.withdraw("USDC", toE9(n));
      setStatus({ kind: "done", msg: deposit ? `${amount} USDC deposited` : `${amount} USDC withdrawal requested — it lands in your wallet shortly` });
      onDone();
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyPerpsError(e) });
    }
  }

  return (
    <Sheet open={mode !== null} title={deposit ? "Deposit USDC" : "Withdraw USDC"} onClose={close}>
      {status.kind === "done" ? (
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="font-semibold">{status.msg}</p>
          <button onClick={close} className="mt-2 w-full rounded-xl bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{deposit ? "Move USDC from your Suish wallet into your perps account to use as margin." : "Move free USDC from your perps account back to your Suish wallet."}</p>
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
          {status.kind === "error" && (
            <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
            </div>
          )}
          <button onClick={submit} disabled={!amount || !!error || status.kind === "pending"} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
            {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
            {status.kind === "pending" ? "Confirming…" : deposit ? "Deposit" : "Withdraw"}
          </button>
        </div>
      )}
    </Sheet>
  );
}
