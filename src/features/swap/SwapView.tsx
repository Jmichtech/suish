import { openReceipt } from "../receipt/Receipt";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeStructTag, parseToUnits } from "@mysten/sui/utils";
import { getPrices } from "../../lib/prices";
import { buildSwapTx, freshQuote, friendlySwapError, getQuote, pickQuote, quoteAge, QUOTE_TTL_MS, ROUTER_LABEL, type RouteChoice, type SwapQuote } from "../../lib/swapExec";
import { AlertCircle, AlertTriangle, ArrowDownUp, BadgePercent, Bot, CheckCircle2, ChevronDown, ChevronUp, Loader2, ReceiptText, Route, Settings2, ShieldCheck, Trophy, Undo2, Wallet } from "lucide-react";
import { Keypad, applyKey, type PadKey } from "../../components/Keypad";
import { TradeTabs } from "../../components/TradeTabs";
import { OrdersPanel } from "./OrdersPanel";
import { buildDcaOrder, buildLimitOrder, friendlyOrderError, minLimitOrderUsd } from "../../lib/orders";
import type { Transaction } from "@mysten/sui/transactions";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { useTokenInfos, type TokenInfo } from "../../hooks/useTokenInfo";
import { TokenIcon } from "../../components/TokenIcon";
import { Sheet } from "../../components/Sheet";
import { TokenPicker } from "./TokenPicker";
import { USDC_TYPE, isCoinType } from "../../lib/tokens";
import { formatAmount, formatUsd, toDecimal } from "../../lib/format";

const GAS_BUFFER_SUI = 0.05;
const SLIPPAGE_PRESETS = [0.001, 0.005, 0.01];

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

type Mode = "market" | "limit" | "recurring";
const EXPIRIES = [
  { label: "1 day", ms: 86_400_000 },
  { label: "7 days", ms: 7 * 86_400_000 },
  { label: "30 days", ms: 30 * 86_400_000 },
  { label: "Never", ms: 0 },
];
const FREQS = [
  { label: "Hour", ms: 3_600_000 },
  { label: "Day", ms: 86_400_000 },
  { label: "Week", ms: 7 * 86_400_000 },
];
const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export function SwapView({ goTo }: { goTo: (t: string) => void }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const portfolio = usePortfolio();
  const holdings = network === "mainnet" ? (portfolio.data ?? []) : [];

  // Optional pre-selected pair from the URL, e.g. #swap?from=…&to=…
  const [initial] = useState(() => {
    const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
    const valid = (t: string | null) => (t && isCoinType(t) ? normalizeStructTag(t) : null);
    const amt = Number(params.get("amount"));
    return { from: valid(params.get("from")) ?? SUI_TYPE, to: valid(params.get("to")) ?? USDC_TYPE, amount: amt > 0 ? String(amt) : "" };
  });
  const [fromType, setFromType] = useState(initial.from);
  const [toType, setToType] = useState(initial.to === initial.from ? USDC_TYPE : initial.to);
  const [amount, setAmount] = useState(initial.amount);
  const [slippage, setSlippage] = useState(0.005);
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [mode, setMode] = useState<Mode>("market");
  const [pad, setPad] = useState(false);
  const [field, setField] = useState<"amount" | "price">("amount");
  const [limitPrice, setLimitPrice] = useState("");
  const [expiry, setExpiry] = useState(EXPIRIES[1].ms);
  const [freq, setFreq] = useState(FREQS[1].ms);
  const [orders, setOrders] = useState(5);
  const [review, setReview] = useState<{ tx: Transaction; title: string; lines: [string, string][] } | null>(null);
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
      const p = await getPrices([fromType, toType]);
      return { from: p[fromType] ?? null, to: p[toType] ?? null };
    },
  });

  // Route picker: Auto (best price) or a specific router; remembered.
  const [route, setRoute] = useState<RouteChoice>(() => {
    const v = localStorage.getItem("suish.swapRoute");
    return v === "aftermath" || v === "cetus" ? v : "auto";
  });
  const chooseRoute = (r: RouteChoice) => {
    setRoute(r);
    localStorage.setItem("suish.swapRoute", r);
  };
  const q = quote.data ? pickQuote(quote.data, route) : undefined;
  // Quote freshness, ticking once a second for the countdown.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const age = quote.data ? quoteAge(quote.data) : 0;
  const expired = !!quote.data && age > QUOTE_TTL_MS;
  const hasRoute = !!q && BigInt(q.returnAmountWithDecimal || "0") > 0n;
  const outAmount = hasRoute && toInfo ? toDecimal(q.returnAmountWithDecimal, toInfo.decimals) : 0;
  const inAmount = Number(debouncedAmount) || 0;
  const minReceived = outAmount * (1 - slippage);
  const inUsd = prices.data?.from ? inAmount * prices.data.from : null;
  const outUsd = prices.data?.to ? outAmount * prices.data.to : null;
  const priceImpact = inUsd && outUsd && inUsd > 0 ? Math.max(0, 1 - outUsd / inUsd) : null;

  const dexes = q?.dexes ?? [];

  const balance = fromHolding?.amount ?? 0;
  const amountError = useMemo(() => {
    const n = Number(amount);
    if (!amount) return null;
    if (!Number.isFinite(n) || n <= 0) return "Enter a valid amount";
    if (n > balance) return `Not enough ${fromInfo?.symbol ?? ""}`;
    if (fromType === SUI_TYPE && n > balance - GAS_BUFFER_SUI) return `Keep ~${GAS_BUFFER_SUI} SUI for gas`;
    return null;
  }, [amount, balance, fromType, fromInfo]);

  const stale = amount !== debouncedAmount || quote.isFetching || expired;
  // Above 15% impact the user must explicitly acknowledge the loss before swapping.
  const extremeImpact = priceImpact != null && priceImpact > 0.15;
  const [impactOk, setImpactOk] = useState(false);
  useEffect(() => setImpactOk(false), [amount, fromType, toType]);
  const canSwap = network === "mainnet" && hasRoute && !amountError && !stale && status.kind !== "pending" && !!wallet.active && (!extremeImpact || impactOk);

  const [spin, setSpin] = useState(0);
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
      // Never sign an old price: refresh first if the quote is close to expiring.
      const fresh = pickQuote(await freshQuote(quote.data!, () => quote.refetch().then((r) => r.data)), route);
      const tx = await buildSwapTx(fresh, wallet.active.address, slippage);
      const { digest } = await wallet.signAndExecute(tx, { expect: { out: [fromType] }, note: { title: "Swap", via: `${ROUTER_LABEL[fresh.source]} router`, detail: fresh.dexes.length ? `Route: ${fresh.dexes.join(" + ")}` : undefined } });
      setStatus({ kind: "done", digest });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: friendlySwapError(e) });
    }
  }

  // ── Limit & recurring ─────────────────────────────────────────────────
  // Market rate: 1 sell token = marketRate buy tokens (from the live quote, else USD prices).
  const marketRate =
    hasRoute && inAmount > 0 && outAmount > 0 ? outAmount / inAmount : prices.data?.from && prices.data?.to ? prices.data.from / prices.data.to : null;
  useEffect(() => {
    if (mode === "limit" && !limitPrice && marketRate) setLimitPrice(String(Number(marketRate.toPrecision(6))));
  }, [mode, marketRate, limitPrice]);
  useEffect(() => setLimitPrice(""), [fromType, toType]);
  const priceN = Number(limitPrice) || 0;
  const vsMarket = marketRate && priceN ? priceN / marketRate - 1 : null;
  const limitOut = priceN * (Number(amount) || 0);
  const minUsd = useQuery({ queryKey: ["af-limit-min"], queryFn: minLimitOrderUsd, staleTime: 3_600_000, enabled: mode === "limit" });
  const amountUsd = prices.data?.from ? (Number(amount) || 0) * prices.data.from : null;
  const perOrder = (Number(amount) || 0) / orders;

  const orderError = (() => {
    if (mode === "market" || !amount) return null;
    if (amountError) return amountError;
    if (mode === "limit") {
      if (!(priceN > 0)) return "Enter a price";
      if (minUsd.data && amountUsd != null && amountUsd < minUsd.data) return `Minimum order is $${minUsd.data}`;
    }
    if (mode === "recurring" && perOrder <= 0) return "Amount too small";
    return null;
  })();

  function setPct(p: number) {
    const max = fromType === SUI_TYPE ? Math.max(0, balance - GAS_BUFFER_SUI) : balance;
    const v = max * p;
    setField("amount");
    setAmount(v > 0 ? String(Number(v.toFixed(Math.min(fromInfo?.decimals ?? 9, 9)))) : "");
  }
  function press(k: PadKey) {
    if (field === "price") setLimitPrice((v) => applyKey(v, k, 9));
    else setAmount((v) => applyKey(v, k, fromInfo?.decimals ?? 9));
  }
  const focus = (f: "amount" | "price") => {
    setField(f);
    if (coarse) setPad(true);
  };

  async function prepareOrder() {
    if (!wallet.active || !fromInfo || !toInfo || orderError) return;
    const raw = safeUnits(amount, fromInfo.decimals);
    if (raw <= 0n) return;
    setStatus({ kind: "pending", msg: "Checking your order with a free dry run…" });
    try {
      if (mode === "limit") {
        const { tx, minOutRaw } = await buildLimitOrder({
          owner: wallet.active.address,
          sellType: fromType,
          buyType: toType,
          sellRaw: raw,
          sellDecimals: fromInfo.decimals,
          buyDecimals: toInfo.decimals,
          price: priceN,
          expiryMs: expiry,
        });
        setReview({
          tx,
          title: "Place limit order",
          lines: [
            ["Sell", `${formatAmount(Number(amount))} ${fromInfo.symbol}`],
            ["Receive at least", `${formatAmount(toDecimal(minOutRaw, toInfo.decimals), 6)} ${toInfo.symbol}`],
            ["Price", `1 ${fromInfo.symbol} = ${formatAmount(priceN, 6)} ${toInfo.symbol}`],
            ["Expires", EXPIRIES.find((e) => e.ms === expiry)?.label ?? "—"],
          ],
        });
      } else {
        const tx = await buildDcaOrder({
          owner: wallet.active.address,
          sellType: fromType,
          buyType: toType,
          totalRaw: raw,
          orders,
          everyMs: freq,
          slippageBps: Math.round(slippage * 10_000),
        });
        setReview({
          tx,
          title: "Start recurring buy",
          lines: [
            ["Total", `${formatAmount(Number(amount))} ${fromInfo.symbol}`],
            ["Each order", `${formatAmount(perOrder, 6)} ${fromInfo.symbol} → ${toInfo.symbol}`],
            ["Every", `1 ${FREQS.find((f) => f.ms === freq)?.label.toLowerCase()}`],
            ["Orders", String(orders)],
          ],
        });
      }
      setStatus({ kind: "idle" });
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyOrderError(e) });
    }
  }

  async function confirmOrder() {
    if (!review) return;
    const tx = review.tx;
    setReview(null);
    setStatus({ kind: "pending", msg: "Placing order…" });
    try {
      const { digest } = await wallet.signAndExecute(tx, {
        note: { title: review.title === "Place limit order" ? "Limit order placed" : "Recurring buy started", via: "Aftermath", detail: review.lines.map(([k, v]) => `${k}: ${v}`).join(" · ") },
      });
      setStatus({ kind: "done", digest, msg: mode === "limit" ? "Limit order placed" : "Recurring buy started" });
      setAmount("");
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["af-orders"] }), 2500);
    } catch (e) {
      setStatus({ kind: "error", msg: friendlyOrderError(e) });
    }
  }

  const ctaLabel =
    status.kind === "pending"
      ? (status.msg ?? "Swapping…")
      : !amount
        ? "Enter amount"
        : mode === "market"
          ? amountError
            ? amountError
            : stale && rawIn > 0n
              ? "Getting best price…"
              : "Swap"
          : (orderError ?? (mode === "limit" ? "Place limit order" : "Start recurring buy"));
  const ctaEnabled = mode === "market" ? canSwap : !!amount && !orderError && status.kind !== "pending" && !!fromInfo && !!toInfo;

  if (network !== "mainnet") {
    return (
      <>
        <TradeTabs active="swap" goTo={goTo} />
        <div className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground border border-white/10">Swaps run on Sui mainnet. Switch to mainnet in Settings to swap.</div>
      </>
    );
  }

  return (
    <div>
      <TradeTabs active="swap" goTo={goTo} />

      {/* The swap card */}
      <div className="relative">
        <div className="pointer-events-none absolute -top-10 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-primary/20 blur-3xl" />
        <div className="relative rounded-[2rem] bg-gradient-to-b from-card/95 to-card/70 p-2 shadow-[0_30px_80px_-30px] shadow-primary/30 ring-1 ring-white/10">
          {/* Mode + slippage */}
          <div className="flex items-center justify-between gap-2 p-1.5 pb-2.5">
            <div className="relative grid grid-cols-3 rounded-full bg-background/60 p-1 ring-1 ring-white/10">
              <span
                className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-gradient-to-b from-white/15 to-white/5 shadow-sm ring-1 ring-white/10 transition-transform duration-300 ease-out"
                style={{ transform: `translateX(${["market", "limit", "recurring"].indexOf(mode) * 100}%)` }}
              />
              {(["market", "limit", "recurring"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setMode(m);
                    setStatus({ kind: "idle" });
                    if (m !== "limit") setField("amount");
                  }}
                  className={`relative z-10 px-3.5 py-1.5 text-sm font-semibold capitalize transition-colors ${mode === m ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {m}
                </button>
              ))}
            </div>
            <button onClick={() => setShowSettings(true)} className="flex items-center gap-1.5 rounded-full bg-background/60 px-3 py-2 text-xs font-semibold text-muted-foreground ring-1 ring-white/10 hover:text-foreground" aria-label="Slippage settings">
              <Settings2 className="h-3.5 w-3.5" /> {(slippage * 100).toFixed(1)}%
            </button>
          </div>

          {/* Sell */}
          <div className={`rounded-[1.6rem] bg-background/55 p-4 ring-1 transition ${field === "amount" && pad ? "ring-primary/50" : "ring-white/10"}`}>
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wide text-muted-foreground uppercase">{mode === "recurring" ? "Spend in total" : "You pay"}</span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Wallet className="h-3.5 w-3.5" /> {formatAmount(balance)} {fromInfo?.symbol}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <TokenButton info={fromInfo} onClick={() => setPicker("from")} />
              <input
                value={amount}
                onFocus={() => focus("amount")}
                onClick={() => focus("amount")}
                onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
                inputMode={coarse ? "none" : "decimal"}
                readOnly={coarse}
                placeholder="0"
                aria-label="Amount to sell"
                className="min-w-0 flex-1 bg-transparent text-right text-4xl font-bold tracking-tight outline-none placeholder:text-muted-foreground/40"
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex gap-1">
                {[0.25, 0.5, 1].map((p) => (
                  <button
                    key={p}
                    onClick={() => setPct(p)}
                    disabled={!(balance > 0)}
                    className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] font-bold text-muted-foreground ring-1 ring-white/10 hover:bg-primary/15 hover:text-primary disabled:opacity-40"
                  >
                    {p === 1 ? "MAX" : `${p * 100}%`}
                  </button>
                ))}
              </div>
              <span className="text-sm text-muted-foreground tabular-nums">{inUsd != null && inAmount > 0 ? formatUsd(inUsd) : "$0.00"}</span>
            </div>
          </div>

          {/* Flip */}
          <div className="relative z-10 -my-3.5 flex justify-center">
            <button
              onClick={() => {
                setSpin((n) => n + 1);
                flip();
              }}
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-300 to-primary text-primary-foreground shadow-lg shadow-primary/30 ring-[5px] ring-card transition-transform duration-300 active:scale-95"
              style={{ transform: `rotate(${spin * 180}deg)` }}
              aria-label="Flip tokens"
            >
              <ArrowDownUp className="h-5 w-5" />
            </button>
          </div>

          {/* Buy */}
          <div className="rounded-[1.6rem] bg-background/35 p-4 ring-1 ring-white/10">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wide text-muted-foreground uppercase">{mode === "limit" ? "You receive · at your price" : mode === "recurring" ? "You buy" : "You receive"}</span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Wallet className="h-3.5 w-3.5" /> {formatAmount(toHolding?.amount ?? 0)} {toInfo?.symbol}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <TokenButton info={toInfo} onClick={() => setPicker("to")} />
              <div className="min-w-0 flex-1 truncate text-right text-4xl font-bold tracking-tight">
                {mode === "limit" ? (
                  limitOut > 0 ? formatAmount(limitOut, 6) : <span className="text-muted-foreground/40">0</span>
                ) : mode === "recurring" ? (
                  <span className="text-base font-medium text-muted-foreground">{perOrder > 0 && marketRate ? `~${formatAmount(perOrder * marketRate, 4)} each order` : "Spread over time"}</span>
                ) : quote.isFetching && !hasRoute ? (
                  <Loader2 className="ml-auto h-8 w-8 animate-spin text-primary/70" />
                ) : outAmount > 0 ? (
                  <span className="bg-gradient-to-r from-foreground to-sky-200 bg-clip-text text-transparent">{formatAmount(outAmount, 6)}</span>
                ) : (
                  <span className="text-muted-foreground/40">0</span>
                )}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">{fromInfo && toInfo && marketRate ? `1 ${fromInfo.symbol} ≈ ${formatAmount(marketRate, 6)} ${toInfo.symbol}` : ""}</span>
              <span className="shrink-0 text-sm tabular-nums">{mode === "market" && outUsd != null && outAmount > 0 ? formatUsd(outUsd) : ""}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="relative mt-1.5 space-y-1.5">
        {/* Limit price */}
        {mode === "limit" && fromInfo && toInfo && (
          <div className={`rounded-3xl bg-card/70 p-4 ring-1 ${field === "price" && pad ? "ring-primary/40" : "ring-transparent"}`}>
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-medium text-muted-foreground">Sell {fromInfo.symbol} at</span>
              {vsMarket != null && (
                <span className={`text-xs font-semibold ${vsMarket >= 0 ? "text-success" : "text-red-300"}`}>
                  {vsMarket >= 0 ? "+" : ""}
                  {(vsMarket * 100).toFixed(2)}% vs market
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                value={limitPrice}
                onFocus={() => focus("price")}
                onClick={() => focus("price")}
                onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setLimitPrice(e.target.value)}
                inputMode={coarse ? "none" : "decimal"}
                readOnly={coarse}
                placeholder="0"
                aria-label="Limit price"
                className="min-w-0 flex-1 bg-transparent text-2xl font-semibold outline-none"
              />
              <span className="shrink-0 text-sm text-muted-foreground">{toInfo.symbol} each</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[0, 0.01, 0.05, 0.1].map((d) => (
                <button
                  key={d}
                  disabled={!marketRate}
                  onClick={() => marketRate && setLimitPrice(String(Number((marketRate * (1 + d)).toPrecision(6))))}
                  className="rounded-full bg-accent px-3 py-1 text-xs font-medium disabled:opacity-40"
                >
                  {d === 0 ? "Market" : `+${d * 100}%`}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Expires</span>
              <div className="flex gap-1">
                {EXPIRIES.map((e) => (
                  <button key={e.label} onClick={() => setExpiry(e.ms)} className={`rounded-full px-2.5 py-1 font-medium ${expiry === e.ms ? "bg-primary/15 text-primary" : "text-muted-foreground"}`}>
                    {e.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Recurring schedule */}
        {mode === "recurring" && (
          <div className="space-y-3 rounded-3xl bg-card/70 p-4 text-sm border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-muted-foreground">Buy every</span>
              <div className="flex gap-1">
                {FREQS.map((f) => (
                  <button key={f.label} onClick={() => setFreq(f.ms)} className={`rounded-full px-3 py-1 text-xs font-semibold ${freq === f.ms ? "bg-primary/15 text-primary" : "bg-accent text-muted-foreground"}`}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-muted-foreground">Number of orders</span>
              <div className="flex items-center gap-2">
                <button onClick={() => setOrders((n) => Math.max(2, n - 1))} className="h-8 w-8 rounded-full bg-accent text-lg font-semibold" aria-label="Fewer orders">
                  −
                </button>
                <span className="w-8 text-center text-base font-bold tabular-nums">{orders}</span>
                <button onClick={() => setOrders((n) => Math.min(100, n + 1))} className="h-8 w-8 rounded-full bg-accent text-lg font-semibold" aria-label="More orders">
                  +
                </button>
              </div>
            </div>
            {perOrder > 0 && fromInfo && toInfo && (
              <p className="rounded-2xl bg-background/40 p-3 text-xs text-muted-foreground">
                Buys {toInfo.symbol} with <b className="text-foreground">{formatAmount(perOrder, 6)} {fromInfo.symbol}</b> every {FREQS.find((f) => f.ms === freq)?.label.toLowerCase()}, {orders} times. Starts now. You can stop anytime and get back what's left.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Quote details (market) */}
      {mode === "market" && rawIn > 0n && (
        <div className="mt-3 space-y-2.5 rounded-3xl bg-card/60 p-4 text-sm ring-1 ring-white/10">
          {quote.isError ? (
            <p className="flex items-center gap-2 text-destructive-foreground">
              <AlertCircle className="h-4 w-4" /> Couldn't get a quote. Check your connection and try again.
            </p>
          ) : q && !hasRoute ? (
            <p className="text-muted-foreground">No route found for this pair. Try a different token or amount.</p>
          ) : hasRoute && fromInfo && toInfo ? (
            <>
              {quote.data && toInfo && <RoutePicker q={quote.data} choice={route} onChoose={chooseRoute} decimals={toInfo.decimals} symbol={toInfo.symbol} age={age} refreshing={quote.isFetching} />}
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
            </>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Finding the best price…
            </p>
          )}
        </div>
      )}

      {mode === "market" && priceImpact != null && priceImpact > 0.05 && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-500/15 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> High price impact — you'll get noticeably less than market value. Consider a smaller amount.
        </div>
      )}
      {mode === "market" && extremeImpact && (
        <label className="mt-3 flex items-center gap-2 text-xs text-amber-200">
          <input type="checkbox" checked={impactOk} onChange={(e) => setImpactOk(e.target.checked)} />I understand I'll lose about {(priceImpact! * 100).toFixed(0)}% of the value on this swap.
        </label>
      )}
      {status.kind === "error" && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
        </div>
      )}

      {/* Action + keypad toggle */}
      <div className="mt-4 flex items-center gap-2">
        <button
          onClick={mode === "market" ? swap : prepareOrder}
          disabled={!ctaEnabled}
          className={`relative flex min-w-0 flex-1 items-center justify-center gap-2 overflow-hidden rounded-full py-4 text-base font-bold transition ${
            ctaEnabled
              ? "bg-gradient-to-r from-sky-300 via-primary to-cyan-300 text-primary-foreground shadow-[0_12px_32px_-10px] shadow-primary/70 active:scale-[0.99]"
              : "bg-card/80 text-muted-foreground ring-1 ring-white/10"
          }`}
        >
          {ctaEnabled && <span className="suish-shine pointer-events-none absolute inset-0" />}
          {status.kind === "pending" && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
          <span className="truncate">{ctaLabel}</span>
        </button>
        <button onClick={() => setPad(!pad)} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-card/80 ring-1 ring-white/10" aria-label={pad ? "Hide keypad" : "Show keypad"}>
          {pad ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
        </button>
      </div>

      {pad ? (
        <div className="mt-3">
          <Keypad onKey={press} onPercent={setPct} percentEnabled={field === "amount" && balance > 0} />
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {(mode === "market"
              ? [
                  [<Trophy key="t" />, "Best price", "Aftermath + Cetus"],
                  [<ShieldCheck key="s" />, "Protected", `${(slippage * 100).toFixed(1)}% max slippage`],
                  [<BadgePercent key="b" />, "0% fee", "No Suish cut"],
                ]
              : [
                  [<Bot key="k" />, "Auto-filled", "By Aftermath keepers"],
                  [<ShieldCheck key="s" />, "Dry-run", "Checked before signing"],
                  [<Undo2 key="u" />, "Cancel anytime", "Get the rest back"],
                ]
            ).map(([icon, title, sub], i) => (
              <div key={i} className="rounded-2xl bg-card/50 px-2 py-2.5 ring-1 ring-white/10">
                <span className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-primary [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>
                <p className="text-xs font-bold">{title}</p>
                <p className="text-[10px] leading-tight text-muted-foreground">{sub}</p>
              </div>
            ))}
          </div>
          <OrdersPanel />
        </>
      )}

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
              if (v > 0 && v <= 0.1) setSlippage(v); // capped at 10%: higher just invites sandwich attacks
            }}
            className="rounded-xl border bg-background/50 px-2 text-center text-sm outline-none focus:border-primary"
          />
        </div>
        {slippage > 0.03 && <p className="mt-3 text-xs text-amber-300">High slippage makes your swap easier to front-run.</p>}
        <button onClick={() => setShowSettings(false)} className="mt-5 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
          Done
        </button>
      </Sheet>

      <Sheet open={!!review} title={review?.title ?? ""} onClose={() => setReview(null)}>
        {review && (
          <div className="space-y-4">
            <div className="space-y-2 rounded-2xl bg-background/40 p-4 text-sm">
              {review.lines.map(([k, v]) => (
                <Row key={k} label={k} value={<b>{v}</b>} />
              ))}
            </div>
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> Dry run passed. Your coins move into the order now; cancel anytime to get back what hasn't been used.
            </p>
            <button onClick={confirmOrder} className="w-full rounded-full bg-primary py-3.5 font-semibold text-primary-foreground">
              Confirm
            </button>
          </div>
        )}
      </Sheet>

      <Sheet
        open={status.kind === "done"}
        title={status.msg ?? "Swap complete"}
        onClose={() => {
          setStatus({ kind: "idle" });
          setAmount("");
        }}
      >
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            {status.msg ? `${status.msg}. Track it under Open orders.` : `Swapped ${formatAmount(inAmount)} ${fromInfo?.symbol} for ~${formatAmount(outAmount, 6)} ${toInfo?.symbol}`}
          </p>
          <button onClick={() => openReceipt(status.digest ?? "", "mainnet")} className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">
            <ReceiptText className="h-4 w-4" /> View receipt
          </button>
          <button
            onClick={() => {
              setStatus({ kind: "idle" });
              setAmount("");
            }}
            className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground"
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
    <button onClick={onClick} className="flex shrink-0 items-center gap-2 rounded-full bg-white/[0.07] py-1.5 pr-3 pl-1.5 text-lg font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12]">
      {info ? <TokenIcon src={info.iconUrl} symbol={info.symbol} coinType={info.coinType} size={32} /> : <span className="h-8 w-8 animate-pulse rounded-full bg-muted" />}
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

/**
 * Route picker: Auto takes the best price; or pin a router. Shows what each one pays out and
 * how fresh the quote is (prices refresh every 15s and are never signed when older than 30s).
 */
function RoutePicker({ q, choice, onChoose, decimals, symbol, age, refreshing }: { q: SwapQuote; choice: RouteChoice; onChoose: (r: RouteChoice) => void; decimals: number; symbol: string; age: number; refreshing: boolean }) {
  const best = q.all[0];
  const bestOut = Number(best.returnAmountWithDecimal);
  const left = Math.max(0, Math.ceil((QUOTE_TTL_MS - age) / 1000));
  const pinnedMissing = choice !== "auto" && !q.all.some((r) => r.source === choice);
  const options: { id: RouteChoice; label: string; out: string; sub: string }[] = [
    { id: "auto", label: "Auto", out: formatAmount(toDecimal(best.returnAmountWithDecimal, decimals), 6), sub: `Best: ${ROUTER_LABEL[best.source]}` },
    ...(["aftermath", "cetus"] as const).map((id) => {
      const r = q.all.find((x) => x.source === id);
      const diff = r && bestOut > 0 ? Number(r.returnAmountWithDecimal) / bestOut - 1 : null;
      return {
        id,
        label: ROUTER_LABEL[id],
        out: r ? formatAmount(toDecimal(r.returnAmountWithDecimal, decimals), 6) : "—",
        sub: !r ? "No route" : diff != null && diff > -0.00005 ? "Best price" : `${(diff! * 100).toFixed(2)}%`,
      };
    }),
  ];
  return (
    <div className="-mx-1 mb-1 space-y-2">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Trophy className="h-3.5 w-3.5 text-primary" /> Route
        </span>
        <span className="flex items-center gap-1.5 tabular-nums" title="Quotes refresh automatically and are never signed when older than 30 seconds">
          <span className="relative h-3.5 w-3.5">
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 -rotate-90">
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={37.7} strokeDashoffset={37.7 * (1 - left / 30)} className="text-primary transition-[stroke-dashoffset] duration-1000 ease-linear" />
            </svg>
          </span>
          {refreshing ? "Refreshing…" : left > 0 ? `Price valid ${left}s` : "Refreshing…"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((o) => {
          const on = choice === o.id;
          const disabled = o.out === "—";
          return (
            <button
              key={o.id}
              disabled={disabled}
              onClick={() => onChoose(o.id)}
              className={`rounded-2xl px-2.5 py-2 text-left transition disabled:opacity-40 ${on ? "bg-primary/15 ring-1 ring-primary/50" : "bg-white/[0.04] ring-1 ring-white/10 hover:bg-white/[0.07]"}`}
            >
              <span className={`block text-[11px] font-semibold ${on ? "text-primary" : "text-muted-foreground"}`}>{o.label}</span>
              <span className="block truncate text-sm font-bold tabular-nums">{o.out}</span>
              <span className={`block truncate text-[10px] ${o.sub.startsWith("-") ? "text-amber-300" : "text-muted-foreground"}`}>{o.id === "auto" ? o.sub : o.sub === "Best price" ? `✓ ${o.sub}` : o.sub}</span>
            </button>
          );
        })}
      </div>
      {pinnedMissing && <p className="text-[11px] text-amber-300">{ROUTER_LABEL[choice as "aftermath"]} has no route right now, so Auto is used.</p>}
      <p className="text-[10px] text-muted-foreground">You receive {symbol}. No Suish fee on any route.</p>
    </div>
  );
}
