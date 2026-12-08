import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Loader2, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { usePortfolio } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { Sheet } from "../../components/Sheet";
import { formatAmount, formatUsd } from "../../lib/format";
import {
  PerpetualsOrderSide,
  depositTx,
  fetchAccount,
  fetchMarkets,
  friendlyError,
  marketBase,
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

export function AftermathPerps() {
  const wallet = useWallet();
  const address = wallet.active?.address;
  const queryClient = useQueryClient();
  const [marketId, setMarketId] = useState<string | null>(null);
  const [funding, setFunding] = useState<"deposit" | "withdraw" | null>(null);

  const markets = useQuery({ queryKey: ["af-markets"], queryFn: fetchMarkets, refetchInterval: 10_000 });
  const acct = useQuery({ queryKey: ["af-account", address], enabled: !!address, refetchInterval: 8_000, queryFn: () => fetchAccount(address!) });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["af-account"] });
    queryClient.invalidateQueries({ queryKey: ["portfolio"] });
  };

  const selected = markets.data?.find((m) => m.marketId === marketId) ?? markets.data?.[0];
  const account = acct.data?.account ?? null;
  const a = account?.account;
  const positions = (a?.positions ?? []).filter((p) => p.baseAssetAmount !== 0);

  return (
    <div className="space-y-4">
      {acct.isPending ? (
        <div className="h-32 animate-pulse rounded-2xl bg-card/60" />
      ) : !account ? (
        <div className="rounded-2xl border bg-card/70 p-5 text-center">
          <Zap className="mx-auto mb-2 h-8 w-8 text-primary" />
          <p className="font-semibold">Trade perpetuals with leverage</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">Long or short BTC, ETH, SUI and more on Aftermath. Start by depositing USDC — this creates your perps account.</p>
          {acct.isError && <p className="mt-2 text-sm text-destructive-foreground">{friendlyError(acct.error)}</p>}
          <button onClick={() => setFunding("deposit")} className="mt-4 w-full rounded-xl bg-primary py-3 font-semibold text-primary-foreground">
            Deposit USDC to start
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border bg-card/70 p-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label="Equity" value={formatUsd(a!.totalEquityUsd)} />
            <Stat label="Available" value={formatUsd(a!.availableCollateralUsd)} />
            <Stat label="Unrealized PnL" value={formatUsd(a!.totalUnrealizedPnlUsd)} tone={a!.totalUnrealizedPnlUsd >= 0 ? "up" : "down"} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button onClick={() => setFunding("deposit")} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium">
              <ArrowDownToLine className="h-4 w-4 text-primary" /> Deposit
            </button>
            <button onClick={() => setFunding("withdraw")} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium">
              <ArrowUpFromLine className="h-4 w-4 text-primary" /> Withdraw
            </button>
          </div>
        </div>
      )}

      {markets.isError && <p className="text-sm text-destructive-foreground">Couldn't load markets: {friendlyError(markets.error)}</p>}
      {markets.isPending ? (
        <div className="h-16 animate-pulse rounded-2xl bg-card/60" />
      ) : (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {markets.data?.map((m) => (
            <button
              key={m.marketId}
              onClick={() => setMarketId(m.marketId)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-left ${selected?.marketId === m.marketId ? "border-primary bg-accent" : "bg-card/60"}`}
            >
              <p className="text-sm font-semibold">{marketBase(m)}</p>
              <p className="text-xs text-muted-foreground">${fmtPrice(m.indexPrice)}</p>
            </button>
          ))}
        </div>
      )}

      {selected && <TradePanel market={selected} account={account} onDone={refresh} onNeedAccount={() => setFunding("deposit")} />}

      {account && (
        <section className="space-y-2">
          <h2 className="px-1 font-semibold">Positions</h2>
          {positions.length === 0 ? (
            <p className="rounded-2xl border bg-card/50 p-4 text-center text-sm text-muted-foreground">No open positions.</p>
          ) : (
            positions.map((p) => <PositionCard key={p.marketId} position={p} market={markets.data?.find((m) => m.marketId === p.marketId)} account={account} onDone={refresh} />)
          )}
        </section>
      )}

      <FundingSheet mode={funding} onClose={() => setFunding(null)} account={account} available={a?.availableCollateral ?? 0} onDone={refresh} />
    </div>
  );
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

function TradePanel({ market, account, onDone, onNeedAccount }: { market: PerpetualsMarket; account: PerpetualsAccount | null; onDone: () => void; onNeedAccount: () => void }) {
  const wallet = useWallet();
  const [long, setLong] = useState(true);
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
      await wallet.signAndExecute(tx);
      setStatus({ kind: "done", msg: `${long ? "Long" : "Short"} opened` });
      setSizeUsd("");
      onDone();
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyError(e) });
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border bg-card/70 p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-lg font-bold">{marketSymbol(market)}</p>
          <p className="text-xs text-muted-foreground">
            Funding {(funding * 100).toFixed(4)}% · Max {maxLev}x
          </p>
        </div>
        <p className="text-lg font-semibold">${fmtPrice(price)}</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setLong(true)} className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold ${long ? "bg-success text-background" : "bg-accent text-muted-foreground"}`}>
          <TrendingUp className="h-4 w-4" /> Long
        </button>
        <button onClick={() => setLong(false)} className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold ${!long ? "bg-red-400 text-background" : "bg-accent text-muted-foreground"}`}>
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
        className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 font-semibold text-background disabled:opacity-40 ${long ? "bg-success" : "bg-red-400"}`}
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
      await wallet.signAndExecute(tx);
      onDone();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border bg-card/60 p-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold">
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
      <button onClick={close} disabled={busy || !market} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-sm font-medium disabled:opacity-50">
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
      await wallet.signAndExecute(tx);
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
          <button onClick={close} className="mt-2 w-full rounded-xl bg-primary py-3 font-semibold text-primary-foreground">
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
          <button onClick={submit} disabled={!amount || !!error || status.kind === "pending"} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
            {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
            {status.kind === "pending" ? "Confirming…" : deposit ? "Deposit" : "Withdraw"}
          </button>
        </div>
      )}
    </Sheet>
  );
}
