import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeft, ArrowLeftRight, ArrowUpRight, Check, CircleDot, Copy, ExternalLink, Loader2, Share2, Sprout, XCircle } from "lucide-react";
import { TokenIcon } from "../../components/TokenIcon";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { useWallet } from "../../wallet/WalletProvider";
import { explorerTxUrl, useNetwork, type Network } from "../../wallet/network";
import { appName, fetchReceipt, type Receipt, type ReceiptKind } from "../../lib/receipt";
import { getPriceInfo } from "../../lib/prices";
import { coinTypeLabel, formatAmount, formatUsd, shortAddress, toDecimal } from "../../lib/format";

const EVENT = "suish:receipt";

/** Open the receipt for a transaction from anywhere in the app. */
export function openReceipt(digest: string, network?: Network) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { digest, network } }));
}

/** Mounted once in App; shows the receipt when someone calls openReceipt. */
export function ReceiptHost() {
  const [open, setOpen] = useState<{ digest: string; network?: Network } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return open ? <ReceiptScreen key={open.digest} digest={open.digest} network={open.network} onClose={() => setOpen(null)} /> : null;
}

const TITLE: Record<ReceiptKind, string> = { sent: "Sent", received: "Received", swap: "Swapped", stake: "Staked", unstake: "Unstaked", app: "App transaction" };
const BADGE: Record<ReceiptKind, ReactNode> = {
  sent: <ArrowUpRight />,
  received: <ArrowDownLeft />,
  swap: <ArrowLeftRight />,
  stake: <Sprout />,
  unstake: <Sprout />,
  app: <CircleDot />,
};

function ReceiptScreen({ digest, network: forced, onClose }: { digest: string; network?: Network; onClose: () => void }) {
  const { network: current } = useNetwork();
  const network = forced ?? current;
  const { active } = useWallet();
  const me = active?.address ?? "";

  const q = useQuery({
    queryKey: ["receipt", network, digest, me],
    queryFn: () => fetchReceipt(digest, network, me),
    // Fresh transactions take a moment to land in a checkpoint; keep checking until they do.
    refetchInterval: (query) => (query.state.data && !query.state.data.timestampMs ? 3_000 : false),
    retry: 4,
    retryDelay: (n) => 1_500 * (n + 1),
  });
  const r = q.data;
  const types = r ? [...new Set([...r.mine.map((c) => c.coinType), ...r.recipients.map((c) => c.coinType)])] : [];
  const infos = useTokenInfos(types);
  const prices = useQuery({
    queryKey: ["receipt-prices", types.join(",")],
    enabled: types.length > 0,
    staleTime: 60_000,
    queryFn: () => getPriceInfo([...types, "0x2::sui::SUI"]),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const sym = (t: string) => infos.map[t]?.symbol ?? coinTypeLabel(t);
  const dec = (t: string) => infos.map[t]?.decimals ?? 9;
  const amt = (t: string, raw: bigint) => toDecimal(raw < 0n ? -raw : raw, dec(t));
  const usd = (t: string, raw: bigint) => {
    const p = prices.data?.[t]?.price ?? null;
    return p != null ? amt(t, raw) * p : null;
  };
  const suiPrice = prices.data?.["0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI"]?.price ?? prices.data?.["0x2::sui::SUI"]?.price ?? null;

  return createPortal(
    <div className="fixed inset-0 z-[110] overflow-y-auto overscroll-contain bg-background" role="dialog" aria-label="Transaction receipt">
      <div className="mx-auto max-w-md px-4 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <div className="sticky top-0 z-10 -mx-4 flex items-center gap-3 bg-background/90 px-4 py-3 backdrop-blur">
          <button onClick={onClose} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full bg-card hover:bg-accent">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <p className="flex-1 text-center font-semibold">{r ? (r.note?.title ?? TITLE[r.kind]) : "Receipt"}</p>
          <span className="w-9" />
        </div>

        {!r ? (
          <div className="flex flex-col items-center gap-3 py-24 text-center text-sm text-muted-foreground">
            {q.isError ? (
              <>
                <p>Couldn't load this transaction yet.</p>
                <button onClick={() => q.refetch()} className="rounded-full bg-accent px-4 py-1.5 text-primary">
                  Try again
                </button>
              </>
            ) : (
              <>
                <Loader2 className="h-6 w-6 animate-spin" /> Loading receipt…
              </>
            )}
          </div>
        ) : (
          <>
            <Hero r={r} sym={sym} amt={amt} />

            <dl className="mt-5 overflow-hidden rounded-3xl bg-card/70 ring-1 ring-white/10">
              <Row label="Date">{r.timestampMs ? fullDate(r.timestampMs) : <span className="text-amber-300">Finalizing…</span>}</Row>
              <Row label="Type">{r.note?.title ?? TITLE[r.kind]}</Row>

              {r.kind === "swap" ? (
                <>
                  {r.mine
                    .filter((c) => c.amount < 0n)
                    .map((c) => (
                      <Row key={"p" + c.coinType} label="You paid">
                        <Amount v={`${formatAmount(amt(c.coinType, c.amount), 6)} ${sym(c.coinType)}`} usd={usd(c.coinType, c.amount)} />
                      </Row>
                    ))}
                  {r.mine
                    .filter((c) => c.amount > 0n)
                    .map((c) => (
                      <Row key={"g" + c.coinType} label="You received">
                        <Amount v={`${formatAmount(amt(c.coinType, c.amount), 6)} ${sym(c.coinType)}`} usd={usd(c.coinType, c.amount)} good />
                      </Row>
                    ))}
                  <SwapRate r={r} sym={sym} amt={amt} />
                </>
              ) : (
                r.mine.map((c) => (
                  <Row key={c.coinType} label={r.mine.length > 1 ? (c.amount > 0n ? "In" : "Out") : "Amount"}>
                    <Amount v={`${c.amount > 0n ? "+" : "−"}${formatAmount(amt(c.coinType, c.amount), 6)} ${sym(c.coinType)}`} usd={usd(c.coinType, c.amount)} good={c.amount > 0n} />
                  </Row>
                ))
              )}

              {r.kind === "received" && (
                <Row label="From">
                  <Addr a={r.sender} me={me} />
                </Row>
              )}
              {r.kind === "sent" &&
                [...new Set(r.recipients.map((x) => x.address))].map((a) => (
                  <Row key={a} label="To">
                    <Addr a={a} me={me} />
                  </Row>
                ))}
              {r.kind !== "received" && r.sender !== me && (
                <Row label="Sent by">
                  <Addr a={r.sender} me={me} />
                </Row>
              )}

              {appName(r) && <Row label={r.note?.via ? "Via" : "App"}>{appName(r)}</Row>}
              {r.note?.detail && <Row label="Details">{r.note.detail}</Row>}

              <Row label="Network fee">
                <Amount v={`${formatAmount(toDecimal(r.fee.net > 0n ? r.fee.net : 0n, 9), 6)} SUI`} usd={suiPrice != null ? toDecimal(r.fee.net > 0n ? r.fee.net : 0n, 9) * suiPrice : null} />
              </Row>
              <Row label="Fee paid by">
                <Addr a={r.feePayer} me={me} />
              </Row>
              <Row label="Status">
                {r.success ? (
                  <span className="font-semibold text-success">{r.timestampMs ? "Confirmed" : "Executed"}</span>
                ) : (
                  <span className="text-right font-semibold text-red-400">
                    Failed
                    <span className="block max-w-[14rem] text-xs font-normal break-words text-muted-foreground">{r.error}</span>
                  </span>
                )}
              </Row>
              {r.checkpoint && (
                <Row label="Checkpoint">
                  <span className="tabular-nums">
                    {Number(r.checkpoint).toLocaleString()}
                    {r.epoch && <span className="text-muted-foreground"> · epoch {r.epoch}</span>}
                  </span>
                </Row>
              )}
              <Row label="Transaction ID">
                <span className="flex items-center gap-2">
                  <CopyText text={r.digest} label={`${r.digest.slice(0, 6)}…${r.digest.slice(-6)}`} />
                  <a href={explorerTxUrl(r.network, r.digest)} target="_blank" rel="noreferrer" aria-label="Open on Suiscan" className="text-primary">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </span>
              </Row>
            </dl>

            <details className="mt-3 rounded-3xl bg-card/40 px-4 py-3 text-sm border border-white/10">
              <summary className="cursor-pointer font-medium text-muted-foreground">Fee breakdown & contracts</summary>
              <div className="mt-2 space-y-1.5 text-xs">
                <Line k="Computation" v={`${formatAmount(toDecimal(r.fee.computation, 9), 6)} SUI`} />
                <Line k="Storage" v={`${formatAmount(toDecimal(r.fee.storage, 9), 6)} SUI`} />
                <Line k="Storage rebate" v={`−${formatAmount(toDecimal(r.fee.rebate, 9), 6)} SUI`} />
                <Line k="Events emitted" v={String(r.eventCount)} />
                {r.calls.map((c, i) => (
                  <Line key={i} k={i === 0 ? "Contracts" : ""} v={`${shortAddress(c.pkg)}::${c.module}::${c.fn}`} mono />
                ))}
                <p className="pt-1 text-[10px] text-muted-foreground/80">$ values use today's prices. Network fee = computation + storage − rebate.</p>
              </div>
            </details>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <ShareButton r={r} sym={sym} amt={amt} />
              <a href={explorerTxUrl(r.network, r.digest)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-full bg-accent py-3 text-sm font-semibold">
                <ExternalLink className="h-4 w-4" /> Suiscan
              </a>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

type Fmt = { sym: (t: string) => string; amt: (t: string, raw: bigint) => number };

function Hero({ r, sym, amt }: { r: Receipt } & Fmt) {
  const ups = r.mine.filter((c) => c.amount > 0n);
  const downs = r.mine.filter((c) => c.amount < 0n);
  const main = r.kind === "received" || r.kind === "unstake" ? ups[0] : r.kind === "swap" ? ups[0] : (downs[0] ?? ups[0]);
  const tone = !r.success ? "text-red-400" : main && main.amount > 0n ? "text-success" : "text-foreground";
  const badge = r.success ? BADGE[r.kind] : <XCircle />;
  return (
    <div className="flex flex-col items-center pt-4 text-center">
      <div className="relative">
        {r.kind === "swap" && downs[0] && ups[0] ? (
          <div className="flex items-center">
            <TokenIcon src={null} symbol={sym(downs[0].coinType)} coinType={downs[0].coinType} size={64} />
            <span className="-ml-4 rounded-full ring-4 ring-background">
              <TokenIcon src={null} symbol={sym(ups[0].coinType)} coinType={ups[0].coinType} size={64} />
            </span>
          </div>
        ) : main ? (
          <TokenIcon src={null} symbol={sym(main.coinType)} coinType={main.coinType} size={80} />
        ) : (
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-card text-primary [&_svg]:h-9 [&_svg]:w-9">{badge}</span>
        )}
        {main && (
          <span
            className={`absolute -right-1 -bottom-1 flex h-8 w-8 items-center justify-center rounded-full ring-4 ring-background [&_svg]:h-4 [&_svg]:w-4 ${!r.success ? "bg-red-500 text-white" : main.amount > 0n ? "bg-success text-background" : "bg-primary text-primary-foreground"}`}
          >
            {badge}
          </span>
        )}
      </div>
      {r.kind === "swap" && downs[0] && ups[0] ? (
        <>
          <p className="mt-4 text-lg text-muted-foreground tabular-nums">
            −{formatAmount(amt(downs[0].coinType, downs[0].amount), 6)} {sym(downs[0].coinType)}
          </p>
          <p className={`text-3xl font-bold tabular-nums ${tone}`}>
            +{formatAmount(amt(ups[0].coinType, ups[0].amount), 6)} {sym(ups[0].coinType)}
          </p>
        </>
      ) : main ? (
        <p className={`mt-4 text-3xl font-bold tabular-nums ${tone}`}>
          {main.amount > 0n ? "+" : "−"}
          {formatAmount(amt(main.coinType, main.amount), 6)} {sym(main.coinType)}
        </p>
      ) : (
        <p className={`mt-4 text-xl font-bold ${tone}`}>{r.note?.title ?? TITLE[r.kind]}</p>
      )}
      <p className={`mt-1 text-sm ${r.success ? "text-muted-foreground" : "text-red-400"}`}>{r.success ? (r.note?.title ?? TITLE[r.kind]) : "Transaction failed · nothing moved but the fee"}</p>
    </div>
  );
}

function SwapRate({ r, sym, amt }: { r: Receipt } & Fmt) {
  const d = r.mine.find((c) => c.amount < 0n);
  const u = r.mine.find((c) => c.amount > 0n);
  if (!d || !u) return null;
  const rate = amt(u.coinType, u.amount) / amt(d.coinType, d.amount);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return <Row label="Rate">{`1 ${sym(d.coinType)} = ${formatAmount(rate, 6)} ${sym(u.coinType)}`}</Row>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/10 px-4 py-3.5 text-sm last:border-0">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

function Line({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className={`truncate ${mono ? "font-mono text-[11px]" : "tabular-nums"}`}>{v}</span>
    </div>
  );
}

function Amount({ v, usd, good }: { v: string; usd: number | null; good?: boolean }) {
  return (
    <span className="block tabular-nums">
      <span className={good ? "text-success" : ""}>{v}</span>
      {usd != null && <span className="block text-xs font-normal text-muted-foreground">≈ {formatUsd(usd)}</span>}
    </span>
  );
}

function Addr({ a, me }: { a: string; me: string }) {
  const isMe = me && a.toLowerCase() === me.toLowerCase();
  return <CopyText text={a} label={isMe ? `You (${shortAddress(a)})` : shortAddress(a)} />;
}

function CopyText({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      className="inline-flex items-center gap-1.5 font-mono text-[13px] text-primary"
    >
      {label}
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function ShareButton({ r, sym, amt }: { r: Receipt } & Fmt) {
  const [copied, setCopied] = useState(false);
  const summary = () => {
    const lines = [`Suish receipt · ${r.note?.title ?? TITLE[r.kind]}`];
    if (r.timestampMs) lines.push(fullDate(r.timestampMs));
    r.mine.forEach((c) => lines.push(`${c.amount > 0n ? "+" : "−"}${formatAmount(amt(c.coinType, c.amount), 6)} ${sym(c.coinType)}`));
    lines.push(`Fee: ${formatAmount(toDecimal(r.fee.net > 0n ? r.fee.net : 0n, 9), 6)} SUI`);
    lines.push(`Status: ${r.success ? "Confirmed" : "Failed"}`);
    lines.push(explorerTxUrl(r.network, r.digest));
    return lines.join("\n");
  };
  return (
    <button
      onClick={async () => {
        const text = summary();
        try {
          if (navigator.share) return await navigator.share({ title: "Suish receipt", text });
        } catch {
          /* cancelled: fall through to copy */
        }
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="flex items-center justify-center gap-2 rounded-full bg-primary py-3 text-sm font-semibold text-primary-foreground"
    >
      {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />} {copied ? "Copied" : "Share receipt"}
    </button>
  );
}

function fullDate(ms: number) {
  return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}
