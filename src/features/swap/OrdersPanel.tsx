import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Inbox, Loader2, Target } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { explorerTxUrl } from "../../wallet/network";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { cancelOrders, fetchOrders, friendlyOrderError, toBig, type DcaOrderObject, type LimitOrderObject } from "../../lib/orders";
import { formatAmount, toDecimal } from "../../lib/format";
import { normalizeStructTag } from "@mysten/sui/utils";

const norm = (t: string) => {
  try {
    return normalizeStructTag(t);
  } catch {
    return t;
  }
};

export function useOrders() {
  const wallet = useWallet();
  const address = wallet.active?.address;
  return useQuery({
    queryKey: ["af-orders", address],
    enabled: !!address,
    refetchInterval: 30_000,
    staleTime: 10_000,
    queryFn: () => fetchOrders(address!, wallet.getActiveKeypair()),
  });
}

const every = (ms: number) => {
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.round(ms / 60_000)} min`;
  if (h < 24) return `${+h.toFixed(1)}h`;
  const d = h / 24;
  return d % 7 === 0 ? `${d / 7} week${d / 7 > 1 ? "s" : ""}` : `${+d.toFixed(1)} day${d > 1 ? "s" : ""}`;
};

const STATUS_STYLE: Record<string, string> = {
  Active: "bg-primary/15 text-primary",
  Filled: "bg-success/15 text-success",
  Canceled: "bg-accent text-muted-foreground",
  Expired: "bg-accent text-muted-foreground",
  Failed: "bg-destructive/30 text-destructive-foreground",
  StopLossTriggered: "bg-amber-500/15 text-amber-300",
  Done: "bg-success/15 text-success",
};

/** Open limit / recurring orders and their history (Jupiter's "Open orders · History"). */
export function OrdersPanel() {
  const wallet = useWallet();
  const qc = useQueryClient();
  const orders = useOrders();
  const [tab, setTab] = useState<"open" | "history">("open");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const d = orders.data;
  const types = [
    ...new Set(
      [...(d?.limitActive ?? []), ...(d?.limitPast ?? [])]
        .flatMap((o) => [o.allocatedCoin.coin, o.buyCoin.coin])
        .concat([...(d?.dcaActive ?? []), ...(d?.dcaPast ?? [])].flatMap((o) => [o.overview.allocatedCoin.coin, o.overview.buyCoin.coin]))
        .map(norm),
    ),
  ];
  const { map } = useTokenInfos(types);
  const info = (t: string) => map[norm(t)];
  const amt = (t: string, raw: unknown) => {
    const i = info(t);
    return `${formatAmount(toDecimal(toBig(raw), i?.decimals ?? 9), 6)} ${i?.symbol ?? t.split("::").pop()}`;
  };

  async function cancel(kind: "limit" | "dca", id: string) {
    if (!wallet.active) return;
    setBusy(id);
    setErr(null);
    try {
      const ok = await cancelOrders(kind, [id], wallet.active.address, wallet.getActiveKeypair());
      if (!ok && kind === "limit") throw new Error("Aftermath didn't cancel the order. Try again.");
      await qc.invalidateQueries({ queryKey: ["af-orders"] });
      qc.invalidateQueries({ queryKey: ["portfolio"] });
    } catch (e) {
      setErr(friendlyOrderError(e));
    } finally {
      setBusy(null);
    }
  }

  const limitRow = (o: LimitOrderObject, open: boolean) => (
    <li key={o.objectId} className="rounded-2xl bg-card/70 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Target className="h-4 w-4 text-primary" /> Limit
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[o.status] ?? "bg-accent"}`}>{o.status === "StopLossTriggered" ? "Stop loss" : o.status}</span>
      </div>
      <p className="mt-1.5 text-sm">
        Sell <b>{amt(o.allocatedCoin.coin, o.allocatedCoin.amount)}</b> for at least <b>{amt(o.buyCoin.coin, o.buyCoin.amount)}</b>
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {toBig(o.currentAmountSold) > 0n && `Filled ${amt(o.allocatedCoin.coin, o.currentAmountSold)} · `}
        {Number(o.expiryTimestamp) > 0 && Number(o.expiryTimestamp) < 8e15 ? `Expires ${new Date(Number(o.expiryTimestamp)).toLocaleString()}` : "No expiry"}
      </p>
      {open ? (
        <button onClick={() => cancel("limit", o.objectId)} disabled={!!busy} className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full bg-accent py-2 text-sm font-medium disabled:opacity-50">
          {busy === o.objectId && <Loader2 className="h-4 w-4 animate-spin" />} Cancel order
        </button>
      ) : (
        o.finished?.txnDigest && (
          <a href={explorerTxUrl("mainnet", o.finished.txnDigest)} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-xs text-primary underline">
            View transaction
          </a>
        )
      )}
    </li>
  );

  const dcaRow = (o: DcaOrderObject, open: boolean) => {
    const v = o.overview;
    const done = v.totalTrades - v.tradesRemaining;
    return (
      <li key={o.objectId} className="rounded-2xl bg-card/70 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CalendarClock className="h-4 w-4 text-primary" /> Recurring
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[open ? "Active" : "Done"]}`}>{open ? "Active" : "Ended"}</span>
        </div>
        <p className="mt-1.5 text-sm">
          Buy <b>{info(v.buyCoin.coin)?.symbol ?? "token"}</b> with <b>{amt(v.allocatedCoin.coin, toBig(v.allocatedCoin.amount) / BigInt(Math.max(1, v.totalTrades)))}</b> every {every(Number(v.intervalMs))}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-accent">
          <div className="h-full rounded-full bg-primary" style={{ width: `${(done / Math.max(1, v.totalTrades)) * 100}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {done}/{v.totalTrades} orders done · bought {amt(v.buyCoin.coin, v.buyCoin.amount)}
          {open && v.nextTrade?.timestamp ? ` · next ${new Date(Number(v.nextTrade.timestamp)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}
        </p>
        {o.failed?.length > 0 && <p className="mt-0.5 text-xs text-amber-300">{o.failed.length} order(s) skipped (price or liquidity)</p>}
        {open && (
          <button onClick={() => cancel("dca", o.objectId)} disabled={!!busy} className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full bg-accent py-2 text-sm font-medium disabled:opacity-50">
            {busy === o.objectId && <Loader2 className="h-4 w-4 animate-spin" />} Stop and withdraw the rest
          </button>
        )}
      </li>
    );
  };

  const openList = [...(d?.limitActive ?? []).map((o) => ({ t: Number(o.created.timestamp), el: limitRow(o, true) })), ...(d?.dcaActive ?? []).map((o) => ({ t: Number(o.overview.created.timestamp), el: dcaRow(o, true) }))];
  const pastList = [...(d?.limitPast ?? []).map((o) => ({ t: Number(o.created.timestamp), el: limitRow(o, false) })), ...(d?.dcaPast ?? []).map((o) => ({ t: Number(o.overview.created.timestamp), el: dcaRow(o, false) }))];
  const list = (tab === "open" ? openList : pastList).sort((a, b) => b.t - a.t).slice(0, 30);

  return (
    <section className="mt-6">
      <div className="-mx-4 mb-3 flex gap-5 border-b border-white/5 px-4">
        {(["open", "history"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`relative pb-2 text-[15px] font-semibold ${tab === t ? "text-foreground" : "text-muted-foreground"}`}>
            {t === "open" ? `Open orders${openList.length ? ` (${openList.length})` : ""}` : "History"}
            {tab === t && <span className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-primary" />}
          </button>
        ))}
      </div>
      {err && <p className="mb-2 rounded-xl bg-destructive/30 p-2.5 text-sm text-destructive-foreground">{err}</p>}
      {orders.isPending ? (
        <div className="space-y-2">
          <div className="h-24 animate-pulse rounded-2xl bg-card/60" />
        </div>
      ) : orders.isError ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Couldn't load your orders.</p>
      ) : list.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 py-8 text-center">
          <Inbox className="h-9 w-9 text-primary/70" />
          <p className="font-semibold">{tab === "open" ? "No open orders" : "No past orders"}</p>
          <p className="text-sm text-muted-foreground">{tab === "open" ? "Limit and recurring orders you place show up here." : "Finished, cancelled and expired orders show up here."}</p>
        </div>
      ) : (
        <ul className="space-y-2">{list.map((x) => x.el)}</ul>
      )}
    </section>
  );
}
