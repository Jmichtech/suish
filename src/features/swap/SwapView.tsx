import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeStructTag, parseToUnits } from "@mysten/sui/utils";
import { Config, buildTx, getQuote, getTokenPrices, isSuiTransaction } from "@bluefin-exchange/bluefin7k-aggregator-sdk";
import { AlertCircle, AlertTriangle, ArrowDownUp, CheckCircle2, ChevronDown, Loader2, Route, Settings2 } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { explorerTxUrl, getClient, useNetwork } from "../../wallet/network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { useTokenInfos, type TokenInfo } from "../../hooks/useTokenInfo";
import { TokenIcon } from "../../components/TokenIcon";
import { Sheet } from "../../components/Sheet";
import { TokenPicker } from "./TokenPicker";
import { USDC_TYPE } from "../../lib/tokens";
import { formatAmount, formatUsd, toDecimal } from "../../lib/format";

// The aggregator only supports mainnet.
Config.setSuiClient(getClient("mainnet"));

const GAS_BUFFER_SUI = 0.05;
const SLIPPAGE_PRESETS = [0.001, 0.005, 0.01];

const DEX_NAMES: Record<string, string> = {
  cetus: "Cetus",
  cetus_dlmm: "Cetus",
  turbos: "Turbos",
  aftermath: "Aftermath",
  deepbook_v3: "DeepBook",
  bluefin: "Bluefin",
  bluefinx: "BluefinX",
  flowx: "FlowX",
  flowx_v3: "FlowX",
  kriya: "Kriya",
  kriya_v3: "Kriya",
  momentum: "Momentum",
  fullsail: "Full Sail",
  magma: "Magma",
  steamm: "STEAMM",
  springsui: "SpringSui",
  stsui: "stSUI",
  bluemove: "BlueMove",
  suiswap: "SuiSwap",
  ferra_dlmm: "Ferra",
  ferra_clmm: "Ferra",
};

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function safeUnits(amount: string, decimals: number): bigint {
  try {
    if (!amount || Number(amount) <= 0) return 0n;
    return parseToUnits(amount, decimals);
  } catch {
    return 0n;
  }
}

export function SwapView() {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const holdings = network === "mainnet" ? (portfolio.data ?? []) : [];

  const [fromType, setFromType] = useState(SUI_TYPE);
  const [toType, setToType] = useState(USDC_TYPE);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(0.005);
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string; digest?: string }>({ kind: "idle" });
  const [extraInfo, setExtraInfo] = useState<Record<string, TokenInfo>>({});

  const infos = useTokenInfos([fromType, toType]);
  const fromInfo = extraInfo[fromType] ?? infos.map[fromType];
  const toInfo = extraInfo[toType] ?? infos.map[toType];
  const fromHolding = holdings.find((h) => h.coinType === fromType);
  const toHolding = holdings.find((h) => h.coinType === toType);

  const debouncedAmount = useDebounced(amount, 400);
  const rawIn = fromInfo ? safeUnits(debouncedAmount, fromInfo.decimals) : 0n;

  const quote = useQuery({
    queryKey: ["swap-quote", fromType, toType, rawIn.toString()],
    enabled: network === "mainnet" && rawIn > 0n && fromType !== toType,
    refetchInterval: 15_000,
    retry: 1,
    queryFn: () => getQuote({ tokenIn: fromType, tokenOut: toType, amountIn: rawIn.toString() }),
  });

  const prices = useQuery({
    queryKey: ["swap-prices", fromType, toType],
    refetchInterval: 30_000,
    queryFn: async () => {
      try {
        const raw = await getTokenPrices([fromType, toType]);
        const p: Record<string, number> = {};
        for (const [k, v] of Object.entries(raw ?? {})) p[normalizeStructTag(k)] = Number(v);
        return { from: p[fromType] || null, to: p[toType] || null };
      } catch {
        return { from: null, to: null };
      }
    },
  });

  const q = quote.data;
  const hasRoute = !!q && BigInt(q.returnAmountWithDecimal || "0") > 0n;
  const outAmount = hasRoute && toInfo ? toDecimal(q.returnAmountWithDecimal, toInfo.decimals) : 0;
  const inAmount = Number(debouncedAmount) || 0;
  const minReceived = outAmount * (1 - slippage);
  const inUsd = prices.data?.from ? inAmount * prices.data.from : null;
  const outUsd = prices.data?.to ? outAmount * prices.data.to : null;
  const priceImpact = inUsd && outUsd && inUsd > 0 ? Math.max(0, 1 - outUsd / inUsd) : null;

  const dexes = useMemo(() => {
    const names = new Set<string>();
    q?.routes?.forEach((r) => r.hops.forEach((h) => names.add(DEX_NAMES[h.pool.type] ?? h.pool.type)));
    return [...names];
  }, [q]);

  const balance = fromHolding?.amount ?? 0;
  const amountError = useMemo(() => {
    const n = Number(amount);
    if (!amount) return null;
    if (!Number.isFinite(n) || n <= 0) return "Enter a valid amount";
    if (n > balance) return `Not enough ${fromInfo?.symbol ?? ""}`;
    if (fromType === SUI_TYPE && n > balance - GAS_BUFFER_SUI) return `Keep ~${GAS_BUFFER_SUI} SUI for gas`;
    return null;
  }, [amount, balance, fromType, fromInfo]);

  const stale = amount !== debouncedAmount || quote.isFetching;
  const canSwap = network === "mainnet" && hasRoute && !amountError && !stale && status.kind !== "pending" && !!wallet.active;

  function setMax() {
    const max = fromType === SUI_TYPE ? Math.max(0, balance - GAS_BUFFER_SUI) : balance;
    setAmount(max > 0 ? String(Number(max.toFixed(Math.min(fromInfo?.decimals ?? 9, 9)))) : "");
  }

  function flip() {
    setFromType(toType);
    setToType(fromType);
    setAmount(outAmount > 0 ? String(Number(outAmount.toFixed(6))) : "");
  }

  function choose(t: TokenInfo) {
    setExtraInfo((m) => ({ ...m, [t.coinType]: t }));
    if (picker === "from") {
      if (t.coinType === toType) setToType(fromType);
      setFromType(t.coinType);
    } else {
      if (t.coinType === fromType) setFromType(toType);
      setToType(t.coinType);
    }
  }

  async function swap() {
    if (!canSwap || !q || !wallet.active) return;
    setStatus({ kind: "pending" });
    try {
      const { tx } = await buildTx({
        quoteResponse: q,
        accountAddress: wallet.active.address,
        slippage,
        commission: { partner: wallet.active.address, commissionBps: 0 },
      });
      if (!isSuiTransaction(tx)) throw new Error("This route isn't supported yet — try a different amount");
      const { digest } = await wallet.signAndExecute(tx);
      setStatus({ kind: "done", digest });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Swap failed";
      setStatus({ kind: "error", msg: /slippage|MoveAbort/i.test(msg) ? "Price moved too much. Try again or raise slippage." : msg });
    }
  }

  if (network !== "mainnet") {
    return (
      <div className="rounded-2xl border bg-card/60 p-6 text-center text-sm text-muted-foreground">
        Swaps run on Sui mainnet. Switch to mainnet in Settings to swap.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Swap</h1>
        <button onClick={() => setShowSettings(true)} className="flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground">
          <Settings2 className="h-3.5 w-3.5" /> {(slippage * 100).toFixed(1)}% slippage
        </button>
      </div>

      <div className="relative space-y-1.5">
        {/* From */}
        <div className="rounded-2xl border bg-card/70 p-4">
          <div className="mb-2 flex justify-between text-xs text-muted-foreground">
            <span>You pay</span>
            <button onClick={setMax} className="hover:text-primary">
              Balance: {formatAmount(balance)} <span className="text-primary">MAX</span>
            </button>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="number"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="min-w-0 flex-1 bg-transparent text-3xl font-semibold outline-none"
            />
            <TokenButton info={fromInfo} onClick={() => setPicker("from")} />
          </div>
          <p className="mt-1 h-4 text-xs text-muted-foreground">{inUsd != null && inAmount > 0 ? formatUsd(inUsd) : ""}</p>
        </div>

        <button
          onClick={flip}
          className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-xl border-4 border-background bg-accent p-2 text-primary hover:rotate-180 transition-transform"
          aria-label="Flip tokens"
        >
          <ArrowDownUp className="h-4 w-4" />
        </button>

        {/* To */}
        <div className="rounded-2xl border bg-card/70 p-4">
          <div className="mb-2 flex justify-between text-xs text-muted-foreground">
            <span>You receive</span>
            <span>Balance: {formatAmount(toHolding?.amount ?? 0)}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1 truncate text-3xl font-semibold">
              {quote.isFetching && !hasRoute ? <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /> : outAmount > 0 ? formatAmount(outAmount, 6) : <span className="text-muted-foreground">0</span>}
            </div>
            <TokenButton info={toInfo} onClick={() => setPicker("to")} />
          </div>
          <p className="mt-1 h-4 text-xs text-muted-foreground">{outUsd != null && outAmount > 0 ? formatUsd(outUsd) : ""}</p>
        </div>
      </div>

      {/* Quote details */}
      {rawIn > 0n && (
        <div className="space-y-2 rounded-2xl border bg-card/50 p-4 text-sm">
          {quote.isError ? (
            <p className="flex items-center gap-2 text-destructive-foreground">
              <AlertCircle className="h-4 w-4" /> Couldn't get a quote. Check your connection and try again.
            </p>
          ) : q && !hasRoute ? (
            <p className="text-muted-foreground">No route found for this pair. Try a different token or amount.</p>
          ) : hasRoute && fromInfo && toInfo ? (
            <>
              <Row label="Rate" value={`1 ${fromInfo.symbol} ≈ ${formatAmount(outAmount / inAmount, 6)} ${toInfo.symbol}`} />
              <Row label="Minimum received" value={`${formatAmount(minReceived, 6)} ${toInfo.symbol}`} />
              {priceImpact != null && (
                <Row
                  label="Price impact"
                  value={<span className={priceImpact > 0.05 ? "text-destructive-foreground" : priceImpact > 0.02 ? "text-amber-300" : "text-success"}>{(priceImpact * 100).toFixed(2)}%</span>}
                />
              )}
              {dexes.length > 0 && (
                <Row
                  label={
                    <span className="flex items-center gap-1">
                      <Route className="h-3.5 w-3.5" /> Route
                    </span>
                  }
                  value={dexes.join(" + ")}
                />
              )}
              <p className="pt-1 text-xs text-muted-foreground">Best price across Sui DEXs. No Suish fee.</p>
            </>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Finding the best price…
            </p>
          )}
        </div>
      )}

      {priceImpact != null && priceImpact > 0.05 && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-500/15 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> High price impact — you'll get noticeably less than market value. Consider a smaller amount.
        </div>
      )}
      {amountError && <p className="text-sm text-destructive-foreground">{amountError}</p>}
      {status.kind === "error" && (
        <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
        </div>
      )}

      <button onClick={swap} disabled={!canSwap} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3.5 font-semibold text-primary-foreground disabled:opacity-40">
        {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
        {status.kind === "pending" ? "Swapping…" : !amount ? "Enter an amount" : amountError ? amountError : stale && rawIn > 0n ? "Getting best price…" : "Swap"}
      </button>

      <TokenPicker open={picker !== null} onClose={() => setPicker(null)} onSelect={choose} holdings={holdings} exclude={picker === "from" ? fromType : toType} />

      <Sheet open={showSettings} title="Slippage tolerance" onClose={() => setShowSettings(false)}>
        <p className="mb-3 text-sm text-muted-foreground">Your swap cancels if the price moves against you by more than this.</p>
        <div className="grid grid-cols-4 gap-2">
          {SLIPPAGE_PRESETS.map((s) => (
            <button key={s} onClick={() => setSlippage(s)} className={`rounded-xl border py-2.5 text-sm ${slippage === s ? "border-primary bg-accent font-semibold" : ""}`}>
              {(s * 100).toFixed(1)}%
            </button>
          ))}
          <input
            type="number"
            inputMode="decimal"
            placeholder="Custom"
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              if (v > 0 && v <= 0.5) setSlippage(v);
            }}
            className="rounded-xl border bg-background/50 px-2 text-center text-sm outline-none focus:border-primary"
          />
        </div>
        {slippage > 0.03 && <p className="mt-3 text-xs text-amber-300">High slippage makes your swap easier to front-run.</p>}
        <button onClick={() => setShowSettings(false)} className="mt-5 w-full rounded-xl bg-primary py-3 font-semibold text-primary-foreground">
          Done
        </button>
      </Sheet>

      <Sheet
        open={status.kind === "done"}
        title="Swap complete"
        onClose={() => {
          setStatus({ kind: "idle" });
          setAmount("");
        }}
      >
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            Swapped {formatAmount(inAmount)} {fromInfo?.symbol} for ~{formatAmount(outAmount, 6)} {toInfo?.symbol}
          </p>
          <a className="text-sm text-primary underline" href={explorerTxUrl("mainnet", status.digest ?? "")} target="_blank" rel="noreferrer">
            View on Suiscan
          </a>
          <button
            onClick={() => {
              setStatus({ kind: "idle" });
              setAmount("");
            }}
            className="mt-2 w-full rounded-xl bg-primary py-3 font-semibold text-primary-foreground"
          >
            Done
          </button>
        </div>
      </Sheet>
    </div>
  );
}

function TokenButton({ info, onClick }: { info?: TokenInfo; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex shrink-0 items-center gap-2 rounded-full bg-accent py-1.5 pr-2.5 pl-1.5 font-semibold hover:bg-accent/70">
      {info ? <TokenIcon src={info.iconUrl} symbol={info.symbol} size={26} /> : <span className="h-[26px] w-[26px] animate-pulse rounded-full bg-muted" />}
      {info?.symbol ?? "…"}
      <ChevronDown className="h-4 w-4 text-muted-foreground" />
    </button>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}
