import { openReceipt } from "../receipt/Receipt";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseToUnits } from "@mysten/sui/utils";
import { AlertCircle, CheckCircle2, Loader2, ReceiptText } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { Keypad, applyKey } from "../../components/Keypad";
import { TokenIcon } from "../../components/TokenIcon";
import { useWallet } from "../../wallet/WalletProvider";

import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { USDC_TYPE } from "../../lib/tokens";
import { buildSwapTx, freshQuote, friendlySwapError, getQuote, ROUTER_LABEL } from "../../lib/swapExec";
import { formatAmount, toDecimal } from "../../lib/format";
import { useTokenInfos } from "../../hooks/useTokenInfo";

const SLIPPAGE = 0.01;
const GAS_BUFFER_SUI = 0.05;
const PAY = [
  { type: USDC_TYPE, symbol: "USDC", decimals: 6, chips: [5, 20, 50] },
  { type: SUI_TYPE, symbol: "SUI", decimals: 9, chips: [1, 5, 10] },
];

/**
 * Buy a token right where you're looking at it, paying with USDC or SUI from your wallet
 * (best of Aftermath and Cetus, 1% max slippage). The Swap tab still does any-to-any.
 */
export function QuickBuySheet({ open, onClose, buyType, symbol, iconUrl }: { open: boolean; onClose: () => void; buyType: string; symbol: string; iconUrl: string | null }) {
  const wallet = useWallet();
  const qc = useQueryClient();
  const portfolio = usePortfolio();
  const holdings = portfolio.data ?? [];
  const bal = (t: string) => holdings.find((h) => h.coinType === t)?.amount ?? 0;
  const options = PAY.filter((p) => p.type !== buyType);
  const [payType, setPayType] = useState(() => (bal(USDC_TYPE) >= 1 && buyType !== USDC_TYPE ? USDC_TYPE : options[options.length - 1].type));
  const pay = options.find((p) => p.type === payType) ?? options[0];
  const [amount, setAmount] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string; digest?: string }>({ kind: "idle" });

  useEffect(() => {
    if (!open) {
      setAmount("");
      setStatus({ kind: "idle" });
    }
  }, [open]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(amount), 350);
    return () => clearTimeout(t);
  }, [amount]);

  const balance = bal(pay.type);
  const spendable = pay.type === SUI_TYPE ? Math.max(0, balance - GAS_BUFFER_SUI) : balance;
  const raw = useMemo(() => {
    try {
      return Number(debounced) > 0 ? parseToUnits(debounced, pay.decimals) : 0n;
    } catch {
      return 0n;
    }
  }, [debounced, pay.decimals]);

  const quote = useQuery({
    queryKey: ["quickbuy", pay.type, buyType, raw.toString()],
    enabled: open && raw > 0n,
    refetchInterval: 15_000,
    retry: 1,
    queryFn: () => getQuote({ tokenIn: pay.type, tokenOut: buyType, amountIn: raw.toString() }),
  });
  const infos = useTokenInfos([buyType]);
  const buyDecimals = (infos.map[buyType] ?? Object.values(infos.map)[0])?.decimals ?? null;
  const outRaw = quote.data ? BigInt(quote.data.returnAmountWithDecimal || "0") : 0n;

  const n = Number(amount) || 0;
  const error = !amount ? null : !(n > 0) ? "Enter an amount" : n > spendable ? (pay.type === SUI_TYPE && n <= balance ? `Keep ~${GAS_BUFFER_SUI} SUI for gas` : "Insufficient balance") : null;
  const stale = amount !== debounced || quote.isFetching;
  const canBuy = !!amount && !error && !stale && outRaw > 0n && status.kind !== "pending";

  async function buy() {
    if (!canBuy || !quote.data || !wallet.active) return;
    setStatus({ kind: "pending" });
    try {
      const fresh = await freshQuote(quote.data, () => quote.refetch().then((r) => r.data));
      const tx = await buildSwapTx(fresh, wallet.active.address, SLIPPAGE);
      const { digest } = await wallet.signAndExecute(tx, { expect: { out: [pay.type] }, demo: { changes: [{ coinType: pay.type, amount: -raw }, { coinType: buyType, amount: BigInt(fresh.returnAmountWithDecimal || "0") }] }, note: { title: `Bought ${symbol}`, via: `${ROUTER_LABEL[quote.data.source]} router`, detail: fresh.dexes.length ? `Route: ${fresh.dexes.join(" + ")}` : undefined } });
      setStatus({ kind: "done", digest });
      qc.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: friendlySwapError(e) });
    }
  }

  const outText = (dec: number | null) => (outRaw > 0n && dec != null ? formatAmount(toDecimal(outRaw, dec), 6) : null);

  return (
    <Sheet open={open} title={`Buy ${symbol}`} onClose={onClose}>
      {status.kind === "done" ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            Bought {symbol} with {formatAmount(n)} {pay.symbol}
          </p>
          <button onClick={() => openReceipt(status.digest ?? "", "mainnet")} className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">
            <ReceiptText className="h-4 w-4" /> View receipt
          </button>
          <button onClick={onClose} className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-2">
            <span className="text-xs text-muted-foreground">Pay with</span>
            {options.map((p) => (
              <button
                key={p.type}
                onClick={() => {
                  setPayType(p.type);
                  setAmount("");
                }}
                className={`flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-sm font-semibold ${p.type === pay.type ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground"}`}
              >
                <TokenIcon src={null} symbol={p.symbol} coinType={p.type} size={22} />
                {p.symbol}
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-muted-foreground">
            Balance: {formatAmount(balance)} {pay.symbol}
          </p>
          <div className="text-center">
            <p className={`text-5xl font-bold tabular-nums ${amount ? "" : "text-muted-foreground/50"}`}>{amount || "0"}</p>
            <p className="mt-1 flex h-5 items-center justify-center gap-1.5 text-sm text-muted-foreground">
              {raw > 0n &&
                (quote.isFetching && !outRaw ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : quote.isError ? (
                  "Couldn't get a price"
                ) : quote.data && outRaw === 0n ? (
                  "No route for this token"
                ) : (
                  <>
                    <TokenIcon src={iconUrl} symbol={symbol} coinType={buyType} size={16} />≈ {outText(buyDecimals) ?? "…"} {symbol}
                  </>
                ))}
            </p>
          </div>
          <div className="flex justify-center gap-1.5">
            {pay.chips.map((c) => (
              <button key={c} onClick={() => setAmount(String(c))} className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold">
                {c} {pay.symbol}
              </button>
            ))}
          </div>
          {(error || status.kind === "error") && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-destructive-foreground">
              <AlertCircle className="h-4 w-4" /> {error ?? status.msg}
            </p>
          )}
          <Keypad
            onKey={(k) => setAmount((v) => applyKey(v, k, pay.decimals))}
            percentEnabled={spendable > 0}
            onPercent={(pct) => setAmount(String(Number((spendable * pct).toFixed(pay.decimals === 6 ? 2 : 4))))}
          />
          <button onClick={buy} disabled={!canBuy} className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3.5 font-semibold text-primary-foreground disabled:opacity-40">
            {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
            {status.kind === "pending" ? "Buying…" : !amount ? "Enter amount" : (error ?? (stale ? "Getting best price…" : `Buy ${symbol}`))}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">{quote.data && outRaw > 0n ? `Best price via ${ROUTER_LABEL[quote.data.source]}` : "Best of Aftermath + Cetus"} · max 1% slippage · no Suish fee</p>
        </div>
      )}
    </Sheet>
  );
}
