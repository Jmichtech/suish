/**
 * The review screen shown before every signature. It renders the simulated result of the exact
 * transaction (see wallet/txReview.ts): coins out, coins in, items handed over, network fee.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, BadgePercent, Fuel, Package, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { TokenIcon } from "../../components/TokenIcon";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { getPrices } from "../../lib/prices";
import { formatAmount, formatUsd, shortAddress, toDecimal } from "../../lib/format";
import { normalizeStructTag } from "@mysten/sui/utils";
import { onReviewRequest, shortType, type TxPreview } from "../../wallet/txReview";

/** Mounted once in App. Shows a preview whenever the wallet is about to sign. */
export function TxReviewHost() {
  const [req, setReq] = useState<{ id: number; p: TxPreview; done: (ok: boolean) => void } | null>(null);
  useEffect(
    () =>
      onReviewRequest((p, done) =>
        setReq((prev) => {
          prev?.done(false); // a newer request replaces an unanswered one
          return { id: (prev?.id ?? 0) + 1, p, done };
        }),
      ),
    [],
  );
  if (!req) return null;
  const answer = (ok: boolean) => {
    req.done(ok);
    setReq(null);
  };
  return <TxReviewSheet key={req.id} p={req.p} onAnswer={answer} />;
}

function TxReviewSheet({ p, onAnswer }: { p: TxPreview; onAnswer: (ok: boolean) => void }) {
  const [ack, setAck] = useState(false);
  const types = p.changes.map((c) => c.coinType);
  const infos = useTokenInfos(p.fee ? [...types, p.fee.coinType] : types);
  const prices = useQuery({ queryKey: ["review-prices", ...types], queryFn: () => getPrices(types), staleTime: 30_000, enabled: types.length > 0 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onAnswer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);

  const info = (t: string) => infos.map[t] ?? infos.map[safeNorm(t)];
  const meta = info;
  const outs = p.changes.filter((c) => c.amount < 0n);
  const ins = p.changes.filter((c) => c.amount > 0n);
  const flagged = p.unexpected.length > 0;
  const blocked = !p.ok && !p.unreachable;
  const strictBlock = p.strict && (flagged || !p.ok);
  const canSign = !strictBlock && (p.ok || (p.unreachable && ack)) && (!flagged || ack);

  const row = (c: { coinType: string; amount: bigint }, sign: "-" | "+") => {
    const i = info(c.coinType);
    const abs = c.amount < 0n ? -c.amount : c.amount;
    const amt = i ? toDecimal(abs, i.decimals) : null;
    const px = prices.data?.[c.coinType] ?? prices.data?.[safeNorm(c.coinType)];
    return (
      <li key={c.coinType + sign} className="flex items-center gap-3 py-2">
        <TokenIcon src={i?.iconUrl ?? null} symbol={i?.symbol ?? shortType(c.coinType)} coinType={c.coinType} size={34} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{i?.symbol ?? shortType(c.coinType)}</span>
          {amt != null && px ? <span className="text-xs text-muted-foreground">{formatUsd(amt * px)}</span> : null}
        </span>
        <span className={`font-bold tabular-nums ${sign === "-" ? "text-destructive-foreground" : "text-success"}`}>
          {sign}
          {amt != null ? formatAmount(amt, 6) : abs.toString()}
        </span>
      </li>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center" role="dialog" aria-label="Review transaction" onClick={() => onAnswer(false)}>
      <div className="suish-page w-full max-w-md rounded-t-3xl border border-white/10 bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${blocked || strictBlock ? "bg-accent text-destructive-foreground" : flagged ? "bg-accent text-amber-300" : "bg-accent text-primary"}`}>
            {blocked || strictBlock ? <ShieldAlert className="h-5 w-5" /> : flagged ? <AlertTriangle className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold leading-tight">{p.note?.title ?? "Review transaction"}</span>
            <span className="block text-xs text-muted-foreground">{p.demo ? "Demo preview with sample amounts. Nothing will be signed." : p.ok ? `Simulated on Sui${p.note?.via ? ` · ${p.note.via}` : ""}. This is what will happen.` : p.unreachable ? "Couldn't simulate this transaction." : "This transaction would fail."}</span>
          </span>
          <button onClick={() => onAnswer(false)} aria-label="Cancel" className="rounded-full p-1.5 text-muted-foreground hover:bg-accent">
            <X className="h-5 w-5" />
          </button>
        </div>

        {p.ok && (
          <div className="space-y-3">
            {outs.length > 0 && (
              <section>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <ArrowUpRight className="h-3.5 w-3.5" /> You send
                </p>
                <ul className="divide-y divide-white/5">{outs.map((c) => row(c, "-"))}</ul>
              </section>
            )}
            {ins.length > 0 && (
              <section>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <ArrowDownLeft className="h-3.5 w-3.5" /> You receive
                </p>
                <ul className="divide-y divide-white/5">{ins.map((c) => row(c, "+"))}</ul>
              </section>
            )}
            {p.objectsOut.length > 0 && (
              <section>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Package className="h-3.5 w-3.5" /> Items handed over
                </p>
                <ul className="mt-1 space-y-1 text-xs">
                  {p.objectsOut.slice(0, 4).map((o) => (
                    <li key={o.id} className="flex justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
                      <span className="truncate">{shortType(o.type.split("<")[0]) || shortAddress(o.id)}</span>
                      <span className="shrink-0 text-muted-foreground">to {shortAddress(o.to)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!outs.length && !ins.length && !p.objectsOut.length && <p className="rounded-2xl bg-white/[0.04] p-3 text-sm text-muted-foreground">No coins move except the network fee.</p>}
            {p.fee && p.fee.amount > 0n && (
              <p className="flex items-center justify-between rounded-2xl bg-background px-3 py-2.5 text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <BadgePercent className="h-4 w-4" /> {p.fee.label}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatAmount(toDecimal(p.fee.amount, meta(p.fee.coinType)?.decimals ?? 6), 6)} {meta(p.fee.coinType)?.symbol ?? shortType(p.fee.coinType)}
                </span>
              </p>
            )}
            <p className="flex items-center justify-between rounded-2xl bg-background px-3 py-2.5 text-sm">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Fuel className="h-4 w-4" /> Network fee
              </span>
              {p.ok && p.feeSui === 0 ? (
                <span className="font-semibold text-success">Free · no SUI needed</span>
              ) : (
                <span className="font-semibold tabular-nums">{p.feeSui < 0.000001 ? "< 0.000001" : formatAmount(p.feeSui, 6)} SUI</span>
              )}
            </p>
          </div>
        )}

        {p.error && <p className={`mt-3 rounded-2xl p-3 text-sm ${p.unreachable ? "bg-accent text-amber-300" : "bg-accent text-destructive-foreground"}`}>{p.error}</p>}

        {flagged && (
          <div className="mt-3 rounded-2xl border border-border bg-accent p-3 text-sm text-amber-300">
            <p className="font-semibold">{p.strict ? "Blocked: this doesn't match the request" : "Check this before signing"}</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {p.unexpected.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </div>
        )}

        {!strictBlock && (flagged || p.unreachable) && (
          <label className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-amber-400" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            {p.unreachable ? "Sign without a preview. I trust where this transaction came from." : "I understand and still want to sign."}
          </label>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={() => onAnswer(false)} className="rounded-full bg-accent py-3 font-semibold">
            Cancel
          </button>
          <button onClick={() => onAnswer(true)} disabled={!canSign} className="rounded-full bg-primary py-3 font-bold text-primary-foreground disabled:opacity-40">
            {blocked || strictBlock ? "Can't sign" : p.demo ? "Sign (demo)" : "Sign"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function safeNorm(t: string) {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
}
