import { openReceipt } from "../receipt/Receipt";
import { useEffect, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeStructTag, parseToUnits } from "@mysten/sui/utils";
import { AlertCircle, ArrowDownToLine, CheckCircle2, Coins, Loader2, ReceiptText, Sprout, TrendingUp, Zap } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";

import { SUI_TYPE, type TokenHolding } from "../../hooks/usePortfolio";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { TokenIcon } from "../../components/TokenIcon";
import { Sheet } from "../../components/Sheet";
import { buildSwapTx, freshQuote, friendlySwapError, getQuote, ROUTER_LABEL } from "../../lib/swapExec";
import { formatAmount, toDecimal } from "../../lib/format";

export const LSTS = [
  { coinType: "0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::AFSUI", protocol: "Aftermath" },
  { coinType: "0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI", protocol: "Haedal" },
  { coinType: "0x549e8b69270defbfafd4f94e17ec44cdbdd99820b33bda2278dea3b9a32d3f55::cert::CERT", protocol: "Volo" },
  { coinType: "0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf::spring_sui::SPRING_SUI", protocol: "SpringSui" },
  { coinType: "0xd1b72982e40348d069bb1ff701e634c117bb5f741f44dff91e472d3b01461e55::stsui::STSUI", protocol: "AlphaFi" },
].map((l) => ({ ...l, coinType: normalizeStructTag(l.coinType) }));

const SLIPPAGE = 0.005;
const GAS_BUFFER_SUI = 0.05;

/** SUI value of 1 LST, from a live quote. */
export function useLstRates() {
  const results = useQueries({
    queries: LSTS.map((l) => ({
      queryKey: ["lst-rate", l.coinType],
      staleTime: 60_000,
      retry: 1,
      queryFn: async () => {
        const q = await getQuote({ tokenIn: l.coinType, tokenOut: SUI_TYPE, amountIn: "1000000000" });
        const out = BigInt(q.returnAmountWithDecimal || "0");
        return out > 0n ? toDecimal(out, 9) : null;
      },
    })),
  });
  const rates: Record<string, number> = {};
  results.forEach((r, i) => r.data && (rates[LSTS[i].coinType] = r.data));
  return rates;
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

type Action = { mode: "stake" | "unstake"; coinType: string } | null;

export function LiquidStaking({ holdings, apy }: { holdings: TokenHolding[]; apy?: number | null }) {
  const infos = useTokenInfos(LSTS.map((l) => l.coinType));
  const rates = useLstRates();
  const [action, setAction] = useState<Action>(null);

  const available = LSTS.filter((l) => infos.map[l.coinType]);
  const steps = [
    { icon: <ArrowDownToLine />, text: "Stake SUI" },
    { icon: <Coins />, text: "Get a reward token" },
    { icon: <TrendingUp />, text: "It grows vs SUI" },
    { icon: <Zap />, text: "Swap back anytime" },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-1.5">
        {steps.map((st, i) => (
          <div key={st.text} className="relative flex flex-col items-center gap-1.5 rounded-2xl bg-card/50 px-1 py-2.5 text-center border border-white/10">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-primary [&_svg]:h-4 [&_svg]:w-4">{st.icon}</span>
            <span className="text-[10.5px] leading-tight text-muted-foreground">{st.text}</span>
            <span className="absolute top-1.5 left-2 text-[9px] font-bold text-muted-foreground/60">{i + 1}</span>
          </div>
        ))}
      </div>

      {infos.loading && !available.length && (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-3xl bg-card/60" />
          ))}
        </div>
      )}

      <ul className="space-y-2">
        {available.map((l, i) => {
          const info = infos.map[l.coinType];
          const held = holdings.find((h) => h.coinType === l.coinType && h.amount > 0);
          const rate = rates[l.coinType];
          return (
            <li key={l.coinType} className="rounded-3xl bg-card/60 p-3.5 ring-1 ring-white/10">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <TokenIcon src={info.iconUrl} symbol={info.symbol} coinType={info.coinType} size={44} />
                  {i === 0 && <span className="absolute -right-1 -bottom-1 rounded-full bg-primary px-1.5 text-[9px] font-bold text-primary-foreground">TOP</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-bold">
                    {info.symbol}
                    <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{l.protocol}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    1 {info.symbol} = {rate ? `${rate.toFixed(4)} SUI` : "…"}
                  </p>
                </div>
                <button
                  onClick={() => setAction({ mode: "stake", coinType: l.coinType })}
                  className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-[0_6px_20px_-6px] shadow-primary/60"
                >
                  Stake
                </button>
              </div>
              {held && (
                <div className="mt-3 flex items-center justify-between rounded-2xl bg-success/10 px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5 text-success">
                    <Sprout className="h-4 w-4" /> Earning
                  </span>
                  <span className="tabular-nums">
                    {formatAmount(held.amount)} {info.symbol}
                    {rate && <span className="text-muted-foreground"> ≈ {formatAmount(held.amount * rate)} SUI</span>}
                  </span>
                  <button onClick={() => setAction({ mode: "unstake", coinType: l.coinType })} className="ml-2 text-xs font-semibold text-primary">
                    Unstake
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {apy != null && available.length > 0 && (
        <p className="px-1 text-[11px] text-muted-foreground/80">Liquid tokens earn close to the network rate (~{(apy * 100).toFixed(2)}%), minus each protocol's fee. Their SUI value only goes up as rewards land.</p>
      )}
      <LstActionSheet action={action} onClose={() => setAction(null)} holdings={holdings} />
    </div>
  );
}

function LstActionSheet({ action, onClose, holdings }: { action: Action; onClose: () => void; holdings: TokenHolding[] }) {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string; digest?: string }>({ kind: "idle" });

  const lstType = action?.coinType ?? LSTS[0].coinType;
  const infos = useTokenInfos([lstType, SUI_TYPE]);
  const lst = infos.map[lstType];
  const sui = infos.map[SUI_TYPE];
  const stake = action?.mode === "stake";
  const inInfo = stake ? sui : lst;
  const outInfo = stake ? lst : sui;
  const inType = stake ? SUI_TYPE : lstType;
  const outType = stake ? lstType : SUI_TYPE;
  const balance = holdings.find((h) => h.coinType === inType)?.amount ?? 0;

  const debounced = useDebounced(amount, 400);
  let rawIn = 0n;
  try {
    rawIn = inInfo && Number(debounced) > 0 ? parseToUnits(debounced, inInfo.decimals) : 0n;
  } catch {
    rawIn = 0n;
  }

  const quote = useQuery({
    queryKey: ["lst-quote", inType, outType, rawIn.toString()],
    enabled: !!action && rawIn > 0n,
    refetchInterval: 15_000,
    retry: 1,
    queryFn: () => getQuote({ tokenIn: inType, tokenOut: outType, amountIn: rawIn.toString() }),
  });
  const out = quote.data && outInfo ? toDecimal(quote.data.returnAmountWithDecimal || "0", outInfo.decimals) : 0;

  const n = Number(amount);
  const error = !amount
    ? null
    : !(n > 0)
      ? "Enter a valid amount"
      : n > balance
        ? "Not enough balance"
        : stake && n > balance - GAS_BUFFER_SUI
          ? `Keep ~${GAS_BUFFER_SUI} SUI for gas`
          : null;
  const ready = !!action && out > 0 && !error && amount === debounced && !quote.isFetching && status.kind !== "pending";

  function close() {
    setAmount("");
    setStatus({ kind: "idle" });
    onClose();
  }

  async function confirm() {
    if (!ready || !quote.data || !wallet.active) return;
    setStatus({ kind: "pending" });
    try {
      const fresh = await freshQuote(quote.data, () => quote.refetch().then((r) => r.data));
      const tx = await buildSwapTx(fresh, wallet.active.address, SLIPPAGE);
      const { digest } = await wallet.signAndExecute(tx, { expect: { out: [inType] }, note: { title: `${stake ? "Liquid staked" : "Unstaked"} ${lst?.symbol ?? ""}`, via: `${ROUTER_LABEL[quote.data.source]} router`, detail: fresh.dexes.length ? `Route: ${fresh.dexes.join(" + ")}` : undefined } });
      setStatus({ kind: "done", digest });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: friendlySwapError(e) });
    }
  }

  const title = `${stake ? "Stake" : "Unstake"} ${lst?.symbol ?? ""}`;

  if (status.kind === "done") {
    return (
      <Sheet open={!!action} title={title} onClose={close}>
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            {stake ? "Staked" : "Unstaked"}! You got ~{formatAmount(out, 6)} {outInfo?.symbol}
          </p>
          <button onClick={() => openReceipt(status.digest ?? "", "mainnet")} className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">
            <ReceiptText className="h-4 w-4" /> View receipt
          </button>
          <button onClick={close} className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open={!!action} title={title} onClose={close}>
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
            <span>Amount ({inInfo?.symbol})</span>
            <button
              onClick={() => {
                const max = stake ? Math.max(0, balance - GAS_BUFFER_SUI) : balance;
                setAmount(max > 0 ? String(Number(max.toFixed(6))) : "");
              }}
              className="text-primary"
            >
              Max: {formatAmount(balance)}
            </button>
          </div>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.0"
            autoFocus
            className="w-full rounded-xl border bg-background/50 px-3 py-3 text-2xl font-semibold outline-none focus:border-primary"
          />
        </div>
        <div className="flex justify-between rounded-xl bg-background/40 px-3 py-3 text-sm">
          <span className="text-muted-foreground">You'll receive</span>
          <span className="font-medium">
            {quote.isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : out > 0 ? `~${formatAmount(out, 6)} ${outInfo?.symbol}` : "—"}
          </span>
        </div>
        {quote.isError && <p className="text-sm text-destructive-foreground">Couldn't get a price. Try again.</p>}
        {error && <p className="text-sm text-destructive-foreground">{error}</p>}
        {status.kind === "error" && (
          <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {status.msg}
          </div>
        )}
        <button onClick={confirm} disabled={!ready} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40">
          {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
          {status.kind === "pending" ? "Confirming…" : title}
        </button>
        <p className="text-center text-xs text-muted-foreground">{quote.data ? `Best rate via ${ROUTER_LABEL[quote.data.source]}` : "Best rate from Aftermath + Cetus"}. 0.5% max slippage.</p>
      </div>
    </Sheet>
  );
}
