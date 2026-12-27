import { TokenIcon } from "../../components/TokenIcon";
import { logoForSymbol } from "../../lib/logos";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { usePortfolio } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { formatAmount, formatUsd } from "../../lib/format";
import {
  MAX_LEVERAGE,
  closePositionTx,
  discoverManagers,
  enabledPools,
  fetchPositions,
  friendlyMarginError,
  openManagerTx,
  openPositionTx,
  poolBase,
  poolInfo,
  withdrawAllTx,
  type MarginPosition,
  type PoolKey,
} from "../../lib/deepbookMargin";
import { LeveragePicker, Line, StatusBox, fmtPrice } from "./AftermathPerps";

export function DeepBookMargin() {
  const wallet = useWallet();
  const owner = wallet.active?.address ?? "";
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const walletUsdc = useMemo(() => portfolio.data?.find((h) => h.coinType === USDC_TYPE)?.amount ?? 0, [portfolio.data]);

  const pools = useQuery({ queryKey: ["db-pools", owner], enabled: !!owner, staleTime: 10 * 60_000, queryFn: () => enabledPools(owner) });
  const managers = useQuery({ queryKey: ["db-managers", owner, pools.data], enabled: !!pools.data, queryFn: () => discoverManagers(owner, pools.data!) });
  const positions = useQuery({ queryKey: ["db-positions", owner, managers.data], enabled: !!managers.data, refetchInterval: 15_000, queryFn: () => fetchPositions(owner, managers.data!) });

  const [poolKey, setPoolKey] = useState<PoolKey | null>(null);
  const selected = poolKey ?? pools.data?.[0] ?? null;
  const info = useQuery({ queryKey: ["db-pool", selected], enabled: !!selected, refetchInterval: 10_000, queryFn: () => poolInfo(owner, selected!) });

  const [long, setLong] = useState(true);
  const [collateral, setCollateral] = useState("");
  const [leverage, setLeverage] = useState(2);
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string }>({ kind: "idle" });

  useEffect(() => setStatus({ kind: "idle" }), [selected]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["db-managers"] });
    queryClient.invalidateQueries({ queryKey: ["db-positions"] });
    queryClient.invalidateQueries({ queryKey: ["portfolio"] });
  };

  const c = Number(collateral) || 0;
  const price = info.data?.price ?? 0;
  const notional = c * leverage;
  const qty = price > 0 ? notional / price : 0;
  const liq = price > 0 && leverage > 1 ? (long ? price * (1 - 1 / leverage) * 1.1 : price * (1 + 1 / leverage) / 1.1) : 0;
  const hasManager = !!(selected && managers.data?.[selected]);
  const error = !collateral ? null : !(c > 0) ? "Enter an amount" : c > walletUsdc ? "Not enough USDC in your wallet" : info.data && qty < info.data.minSize ? `Minimum size is ${info.data.minSize} ${selected ? poolBase(selected) : ""}` : null;

  async function trade() {
    if (!selected || !info.data || error || !c) return;
    setStatus({ kind: "pending", msg: hasManager ? "Opening position…" : "Creating margin account…" });
    try {
      let mgrs = managers.data ?? {};
      let addCollateral = c;
      if (!mgrs[selected]) {
        // First trade on this pool: create and fund the margin account, then trade from it.
        await wallet.signAndExecute(openManagerTx(owner, selected, c), { note: { title: "Opened margin account", via: "DeepBook Margin" } });
        mgrs = await discoverManagers(owner, pools.data ?? [selected]);
        if (!mgrs[selected]) throw new Error("Margin account created, but couldn't find it yet. Refresh in a moment and trade again.");
        addCollateral = 0;
        setStatus({ kind: "pending", msg: "Opening position…" });
      }
      await wallet.signAndExecute(
        openPositionTx({ owner, managers: mgrs, poolKey: selected, long, addCollateralQuote: addCollateral, equityQuote: c, leverage, price: info.data.price, lotSize: info.data.lotSize, minSize: info.data.minSize }),
        { note: { title: `${long ? "Long" : "Short"} ${poolBase(selected)} ${leverage}x`, via: "DeepBook Margin" } },
      );
      setStatus({ kind: "done", msg: `${long ? "Long" : "Short"} ${poolBase(selected)} opened at ${leverage}x` });
      setCollateral("");
      refresh();
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyMarginError(e) });
      refresh();
    }
  }

  return (
    <div className="space-y-4">
      <details className="group rounded-2xl bg-card/50 px-3.5 py-2.5 text-sm border border-white/10">
        <summary className="flex cursor-pointer list-none items-center justify-between text-muted-foreground">
          <span>
            Trade the real coin with up to <b className="text-foreground">{MAX_LEVERAGE}x</b> on DeepBook
          </span>
          <span className="text-xs text-primary group-open:hidden">How it works</span>
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          You put up USDC, borrow from DeepBook's lending pools and hold the real coin. No expiry; you pay borrow interest instead of funding.
        </p>
      </details>

      {pools.isError && <p className="text-sm text-destructive-foreground">Couldn't load DeepBook margin pools.</p>}
      {pools.isPending ? (
        <div className="h-14 animate-pulse rounded-2xl bg-card/60" />
      ) : pools.data?.length === 0 ? (
        <p className="rounded-3xl bg-card/60 p-4 text-center text-sm text-muted-foreground border border-white/10">No DeepBook pools have margin enabled right now.</p>
      ) : (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {pools.data?.map((k) => (
            <button key={k} onClick={() => setPoolKey(k)} className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 text-sm font-semibold ${selected === k ? "bg-accent ring-1 ring-primary/60" : "bg-card/70"}`}>
              <PairIcons base={poolBase(k)} size={20} />
              {poolBase(k)}/USDC
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="space-y-4 rounded-3xl bg-card/70 p-4 border border-white/10">
          <div className="flex items-center justify-between">
            <p className="flex min-w-0 items-center gap-2.5 font-bold">
              <PairIcons base={poolBase(selected)} size={26} />
              <span className="truncate">{poolBase(selected)}/USDC</span>
            </p>
            <p className="font-semibold tabular-nums">{price ? `$${fmtPrice(price)}` : "…"}</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setLong(true)} className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-sm font-semibold ${long ? "bg-success text-background" : "bg-accent text-muted-foreground"}`}>
              <TrendingUp className="h-4 w-4" /> Long
            </button>
            <button onClick={() => setLong(false)} className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-sm font-semibold ${!long ? "bg-red-400 text-background" : "bg-accent text-muted-foreground"}`}>
              <TrendingDown className="h-4 w-4" /> Short
            </button>
          </div>

          <label className="block">
            <span className="mb-1 flex justify-between text-xs text-muted-foreground">
              <span>Collateral (USDC)</span>
              <button onClick={() => setCollateral(walletUsdc > 0 ? String(Math.floor(walletUsdc * 100) / 100) : "")} className="text-primary">
                Wallet: {formatAmount(walletUsdc, 2)}
              </button>
            </span>
            <input type="number" inputMode="decimal" value={collateral} onChange={(e) => setCollateral(e.target.value)} placeholder="0" className="w-full rounded-2xl border bg-background/50 px-3.5 py-2.5 text-lg font-semibold outline-none focus:border-primary" />
          </label>

          <LeveragePicker value={leverage} max={MAX_LEVERAGE} onChange={setLeverage} />

          {c > 0 && (
            <div className="space-y-1.5 rounded-xl bg-background/40 p-3 text-xs">
              <Line label="Position size" value={`${formatAmount(qty, 4)} ${poolBase(selected)} (${formatUsd(notional)})`} />
              <Line label={long ? "Borrowing" : "Borrowing"} value={long ? formatUsd(notional - c) + " USDC" : `${formatAmount(qty, 4)} ${poolBase(selected)}`} />
              <Line label="Est. liquidation price" value={liq > 0 ? `$${fmtPrice(liq)}` : "—"} />
              {!hasManager && <p className="pt-1 text-muted-foreground">First trade on this pool creates your margin account (2 quick transactions).</p>}
            </div>
          )}

          {error && <p className="text-sm text-destructive-foreground">{error}</p>}
          {status.kind === "pending" && <p className="text-sm text-muted-foreground">{status.msg}</p>}
          <StatusBox status={status} />

          <button
            onClick={trade}
            disabled={!c || !!error || status.kind === "pending" || !info.data}
            className={`flex w-full items-center justify-center gap-2 rounded-full py-3 font-semibold text-background disabled:opacity-40 ${long ? "bg-success" : "bg-red-400"}`}
          >
            {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
            {long ? "Long" : "Short"} {poolBase(selected)} · {leverage}x
          </button>
        </div>
      )}

      <section className="space-y-2">
        <h2 className="px-1 font-semibold">Margin positions</h2>
        {positions.isPending && managers.isPending ? (
          <div className="h-20 animate-pulse rounded-2xl bg-card/60" />
        ) : (positions.data ?? []).length === 0 ? (
          <p className="rounded-3xl bg-card/50 p-4 text-center text-sm text-muted-foreground border border-white/10">No margin positions.</p>
        ) : (
          positions.data!.map((p) => <MarginCard key={p.managerId} p={p} owner={owner} managers={managers.data ?? {}} lotSize={info.data?.lotSize ?? 0.01} onDone={refresh} />)
        )}
      </section>
    </div>
  );
}

function MarginCard({ p, owner, managers, lotSize, onDone }: { p: MarginPosition; owner: string; managers: Record<string, string>; lotSize: number; onDone: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState<"close" | "withdraw" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasDebt = Number(p.state.baseDebt) > 0 || Number(p.state.quoteDebt) > 0;
  const longPos = p.base > 0;
  const rr = p.riskRatio;
  const rrTone = !hasDebt || rr >= 2 ? "text-success" : rr >= 1.25 ? "text-amber-300" : "text-destructive-foreground";

  async function run(kind: "close" | "withdraw") {
    setBusy(kind);
    setError(null);
    try {
      const tx = kind === "close" ? closePositionTx({ owner, managers, position: p, lotSize }) : withdrawAllTx({ owner, managers, position: p });
      await wallet.signAndExecute(tx, { note: { title: kind === "close" ? `Closed ${poolBase(p.poolKey)} margin position` : "Withdrew margin collateral", via: "DeepBook Margin" } });
      onDone();
    } catch (e) {
      setError(friendlyMarginError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-3xl bg-card/60 p-4 border border-white/10">
      <div className="flex items-center justify-between">
        <p className="font-semibold">
          {poolBase(p.poolKey)}/USDC{" "}
          {hasDebt && <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${longPos ? "bg-success/20 text-success" : "bg-red-400/20 text-red-300"}`}>{longPos ? "Long" : "Short"}</span>}
        </p>
        <p className="font-semibold">{formatUsd(p.equityQuote)}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <Line label="Holding" value={`${formatAmount(Number(p.state.baseAsset), 4)} ${poolBase(p.poolKey)}`} />
        <Line label="USDC" value={formatAmount(Number(p.state.quoteAsset), 2)} />
        <Line label="Debt" value={Number(p.state.baseDebt) > 0 ? `${formatAmount(Number(p.state.baseDebt), 4)} ${poolBase(p.poolKey)}` : `${formatAmount(Number(p.state.quoteDebt), 2)} USDC`} />
        <div className="flex justify-between">
          <span className="text-muted-foreground">Risk ratio</span>
          <span className={rrTone}>{hasDebt ? rr.toFixed(2) : "—"}</span>
        </div>
      </div>
      {hasDebt && rr < 1.4 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
          <ShieldAlert className="h-3.5 w-3.5" /> Close to liquidation — add collateral or close.
        </p>
      )}
      {error && <p className="mt-2 text-xs text-destructive-foreground">{error}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button onClick={() => run("close")} disabled={!!busy || !hasDebt} className="flex items-center justify-center gap-2 rounded-full bg-accent py-2 text-sm font-medium disabled:opacity-40">
          {busy === "close" && <Loader2 className="h-4 w-4 animate-spin" />} Close
        </button>
        <button onClick={() => run("withdraw")} disabled={!!busy || hasDebt || p.equityQuote <= 0} className="flex items-center justify-center gap-2 rounded-full bg-accent py-2 text-sm font-medium disabled:opacity-40">
          {busy === "withdraw" && <Loader2 className="h-4 w-4 animate-spin" />} Withdraw
        </button>
      </div>
    </div>
  );
}

/** Base coin logo with USDC tucked behind it. */
function PairIcons({ base, size }: { base: string; size: number }) {
  return (
    <span className="relative flex shrink-0 items-center" style={{ width: size * 1.55, height: size }}>
      <span className="absolute left-0 z-10 rounded-full ring-2 ring-background">
        <TokenIcon src={logoForSymbol(base)} symbol={base} size={size} />
      </span>
      <span className="absolute right-0 rounded-full ring-2 ring-background">
        <TokenIcon src={logoForSymbol("USDC")} symbol="USDC" size={size} />
      </span>
    </span>
  );
}
