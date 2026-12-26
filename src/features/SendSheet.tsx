import { openReceipt } from "./receipt/Receipt";
import { useMemo, useState } from "react";
import { useWallet } from "../wallet/WalletProvider";
import { useNetwork } from "../wallet/network";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Transaction, coinWithBalance } from "@mysten/sui/transactions";
import { isValidSuiAddress, normalizeSuiAddress, parseToUnits } from "@mysten/sui/utils";
import { AlertCircle, AlertTriangle, ArrowLeft, CheckCircle2, Loader2, ReceiptText } from "lucide-react";
import { Sheet } from "../components/Sheet";
import { TokenIcon } from "../components/TokenIcon";
import { formatAmount, shortAddress } from "../lib/format";
import { SUI_TYPE, type TokenHolding } from "../hooks/usePortfolio";

function looksLikeName(input: string) {
  const v = input.trim().toLowerCase();
  return v.endsWith(".sui") || v.startsWith("@");
}

function useRecipient(input: string) {
  const { client, network } = useNetwork();
  const value = input.trim();

  return useQuery({
    queryKey: ["resolve-recipient", network, value],
    enabled: value.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<{ address: string | null; name?: string }> => {
      if (isValidSuiAddress(value)) return { address: normalizeSuiAddress(value) };
      if (!looksLikeName(value)) return { address: null };
      const { address } = await client.core.resolveNameServiceAddress({ name: value });
      return { address, name: value };
    },
  });
}

export function SendSheet({
  open,
  onClose,
  holdings,
  initialCoinType,
  initialTo,
  initialAmount,
}: {
  open: boolean;
  onClose: () => void;
  holdings: TokenHolding[];
  initialCoinType?: string;
  initialTo?: string;
  initialAmount?: string;
}) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const [coinType, setCoinType] = useState(initialCoinType ?? SUI_TYPE);
  const [to, setTo] = useState(initialTo ?? "");
  const [amount, setAmount] = useState(initialAmount ?? "");
  const [status, setStatus] = useState<{ kind: "idle" | "pending" | "done" | "error"; msg?: string; digest?: string }>({ kind: "idle" });
  // Two-step send: fill in → review the full recipient address → confirm.
  const [reviewing, setReviewing] = useState(false);

  const token = holdings.find((h) => h.coinType === coinType) ?? holdings[0];
  const recipient = useRecipient(to);

  const amountError = useMemo(() => {
    if (!amount || !token) return null;
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return "Enter a valid amount";
    if (n > token.amount) return "Not enough balance";
    // Keep a little SUI back for gas.
    if (token.coinType === SUI_TYPE && n > token.amount - 0.01) return "Leave ~0.01 SUI for gas";
    return null;
  }, [amount, token]);

  const canSend = !!token && !!recipient.data?.address && !!amount && !amountError && status.kind !== "pending";

  function setMax() {
    if (!token) return;
    const max = token.coinType === SUI_TYPE ? Math.max(0, token.amount - 0.02) : token.amount;
    setAmount(String(Number(max.toFixed(Math.min(token.decimals, 9)))));
  }

  async function send() {
    if (!canSend || !token || !recipient.data?.address) return;
    setStatus({ kind: "pending" });
    try {
      const tx = new Transaction();
      const balance = parseToUnits(amount, token.decimals);
      tx.transferObjects([coinWithBalance({ type: token.coinType, balance })], recipient.data.address);
      const { digest } = await wallet.signAndExecute(tx, { expect: { out: [token.coinType] }, note: { title: `Sent ${token.symbol}`, via: "Direct transfer" } });
      setReviewing(false);
      setStatus({ kind: "done", digest });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setStatus({ kind: "error", msg: e instanceof Error ? e.message : "Something went wrong" });
    }
  }

  function close() {
    setReviewing(false);
    setStatus({ kind: "idle" });
    setAmount("");
    setTo("");
    onClose();
  }

  if (status.kind === "done") {
    return (
      <Sheet open={open} title="Sent" onClose={close}>
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CheckCircle2 className="h-14 w-14 text-success" />
          <p className="text-lg font-semibold">
            {amount} {token?.symbol} on its way
          </p>
<button onClick={() => openReceipt(status.digest ?? "", network)} className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">
            <ReceiptText className="h-4 w-4" /> View receipt
          </button>
          <button onClick={close} className="mt-2 w-full rounded-full bg-primary py-3 font-semibold text-primary-foreground">
            Done
          </button>
        </div>
      </Sheet>
    );
  }

  if (reviewing && token && recipient.data?.address) {
    const dest = recipient.data.address;
    const toSelf = wallet.active?.address && normalizeSuiAddress(wallet.active.address) === dest;
    return (
      <Sheet open={open} title="Review send" onClose={close}>
        <div className="space-y-4">
          <div className="rounded-xl border bg-background/50 p-4 text-center">
            <p className="text-sm text-muted-foreground">You're sending</p>
            <p className="mt-1 text-3xl font-bold">
              {amount} {token.symbol}
            </p>
            {token.priceUsd != null && <p className="text-sm text-muted-foreground">≈ ${(Number(amount) * token.priceUsd).toFixed(2)}</p>}
          </div>
          <div className="rounded-xl border bg-background/50 p-4">
            <p className="text-sm text-muted-foreground">To{recipient.data.name ? ` ${recipient.data.name}` : ""}</p>
            <p className="mt-1 font-mono text-xs break-all">{dest}</p>
            <p className="mt-2 text-xs text-muted-foreground">Check the first and last characters match where you mean to send. Transfers can't be undone.</p>
          </div>
          {toSelf && (
            <div className="flex gap-2 rounded-xl border border-amber-300/40 bg-amber-300/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> This is your own address.
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">Network: {network} · Gas is paid in SUI from this account</p>
          {status.kind === "error" && (
            <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {status.msg}
            </div>
          )}
          <div className="flex gap-2">
            <button onClick={() => setReviewing(false)} disabled={status.kind === "pending"} className="flex items-center justify-center gap-1 rounded-xl border px-4 py-3 text-sm">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <button
              onClick={send}
              disabled={status.kind === "pending"}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-60"
            >
              {status.kind === "pending" && <Loader2 className="h-4 w-4 animate-spin" />}
              {status.kind === "pending" ? "Sending…" : "Confirm send"}
            </button>
          </div>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} title="Send" onClose={close}>
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm text-muted-foreground">Token</span>
          <div className="flex items-center gap-3 rounded-xl border bg-background/50 px-3 py-2">
            {token && <TokenIcon src={token.iconUrl} symbol={token.symbol} coinType={token.coinType} size={28} />}
            <select
              value={coinType}
              onChange={(e) => setCoinType(e.target.value)}
              className="w-full bg-transparent py-1 outline-none"
            >
              {holdings.map((h) => (
                <option key={h.coinType} value={h.coinType} className="bg-card">
                  {h.symbol} — {formatAmount(h.amount)}
                </option>
              ))}
            </select>
          </div>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm text-muted-foreground">To</span>
          <input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="0x… address or name.sui"
            className="w-full rounded-xl border bg-background/50 px-3 py-3 font-mono text-sm outline-none focus:border-primary"
            autoComplete="off"
            spellCheck={false}
          />
          <div className="mt-1.5 min-h-5 text-xs">
            {to && recipient.isFetching && <span className="text-muted-foreground">Looking up…</span>}
            {to && !recipient.isFetching && recipient.data?.address && recipient.data.name && (
              <span className="text-success">✓ {recipient.data.name} → {shortAddress(recipient.data.address)}</span>
            )}
            {to && !recipient.isFetching && recipient.data && !recipient.data.address && (
              <span className="text-destructive-foreground">Not a valid address or SuiNS name</span>
            )}
          </div>
        </label>

        <label className="block">
          <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
            <span>Amount</span>
            {token && (
              <button type="button" onClick={setMax} className="text-primary">
                Max: {formatAmount(token.amount)}
              </button>
            )}
          </div>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.0"
            className="w-full rounded-xl border bg-background/50 px-3 py-3 text-2xl font-semibold outline-none focus:border-primary"
          />
          {token?.priceUsd != null && amount && !amountError && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              ≈ ${(Number(amount) * token.priceUsd).toFixed(2)}
            </p>
          )}
          {amountError && <p className="mt-1.5 text-xs text-destructive-foreground">{amountError}</p>}
        </label>

        {status.kind === "error" && (
          <div className="flex items-start gap-2 rounded-xl bg-destructive/30 p-3 text-sm text-destructive-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {status.msg}
          </div>
        )}

        <button
          disabled={!canSend}
          onClick={() => setReviewing(true)}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-40"
        >
          Review
        </button>
      </div>
    </Sheet>
  );
}
