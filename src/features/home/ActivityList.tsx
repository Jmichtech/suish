import { SnowyEmpty } from "../../components/Personality";
import { openReceipt } from "../receipt/Receipt";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CircleDot, Sprout, XCircle } from "lucide-react";
import { useActivity, timeAgo, type ActivityItem } from "../../hooks/useActivity";
import { useTokenInfos } from "../../hooks/useTokenInfo";
import { TokenIcon } from "../../components/TokenIcon";
import { useNetwork } from "../../wallet/network";
import { coinTypeLabel, formatAmount, shortAddress, toDecimal } from "../../lib/format";

const META: Record<ActivityItem["kind"], { label: string; icon: React.ReactNode }> = {
  sent: { label: "Sent", icon: <ArrowUpRight /> },
  received: { label: "Received", icon: <ArrowDownLeft /> },
  swap: { label: "Swapped", icon: <ArrowLeftRight /> },
  stake: { label: "Staking", icon: <Sprout /> },
  other: { label: "App interaction", icon: <CircleDot /> },
};

export function ActivityList({ limit }: { limit?: number } = {}) {
  const { network } = useNetwork();
  const activity = useActivity();
  const types = [...new Set((activity.data ?? []).flatMap((a) => a.changes.map((c) => c.coinType)))];
  const { map } = useTokenInfos(types);

  const fmt = (coinType: string, amount: bigint) => {
    const info = map[coinType];
    const n = toDecimal(amount < 0n ? -amount : amount, info?.decimals ?? 9);
    return `${amount < 0n ? "−" : "+"}${formatAmount(n)} ${info?.symbol ?? coinTypeLabel(coinType)}`;
  };

  if (activity.isPending) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-card/60" />
        ))}
      </div>
    );
  }
  if (activity.isError)
    return (
      <div className="rounded-3xl bg-card/60 p-5 text-center text-sm">
        <p className="text-muted-foreground">Couldn't load activity right now.</p>
        <button onClick={() => activity.refetch()} className="mt-3 rounded-full bg-accent px-4 py-1.5 text-xs text-primary hover:bg-accent/70">
          {activity.isFetching ? "Retrying…" : "Try again"}
        </button>
      </div>
    );
  if (!activity.data?.length) return <SnowyEmpty title="No footprints in the snow yet">Your sends, swaps and trades will show up here.</SnowyEmpty>;

  return (
    <ul className="-mx-2">
      {(limit ? activity.data.slice(0, limit) : activity.data).map((a) => {
        const meta = META[a.kind];
        const ups = a.changes.filter((c) => c.amount > 0n);
        const downs = a.changes.filter((c) => c.amount < 0n);
        return (
          <li key={a.digest}>
            <button onClick={() => openReceipt(a.digest, network)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-card/70">
              <ActivityIcon a={a} meta={meta} icon={(t, size) => <TokenIcon src={map[t]?.iconUrl ?? null} symbol={map[t]?.symbol ?? coinTypeLabel(t)} coinType={t} size={size} />} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{a.success ? meta.label : `${meta.label} (failed)`}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {a.counterparty ? `${a.kind === "received" ? "From" : "To"} ${shortAddress(a.counterparty)} · ` : ""}
                  {timeAgo(a.timestampMs)}
                </p>
              </div>
              <div className="text-right text-xs">
                {ups.slice(0, 2).map((c) => (
                  <p key={c.coinType} className="text-success">
                    {fmt(c.coinType, c.amount)}
                  </p>
                ))}
                {downs.slice(0, 2).map((c) => (
                  <p key={c.coinType} className="text-muted-foreground">
                    {fmt(c.coinType, c.amount)}
                  </p>
                ))}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The token that moved, with a small badge for what happened (like Backpack / Phantom). Swaps show both tokens. */
function ActivityIcon({ a, meta, icon }: { a: ActivityItem; meta: { icon: React.ReactNode }; icon: (coinType: string, size: number) => React.ReactNode }) {
  const out = a.changes.find((c) => c.amount < 0n)?.coinType;
  const inn = a.changes.find((c) => c.amount > 0n)?.coinType;
  const main = a.kind === "received" ? (inn ?? out) : (out ?? inn);
  const badgeTone = !a.success ? "bg-[oklch(0.62_0.2_25)] text-white" : a.kind === "received" ? "bg-success text-background" : a.kind === "sent" ? "bg-[oklch(0.62_0.2_25)] text-white" : "bg-primary text-primary-foreground";
  const badge = (
    <span className={`absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full ring-2 ring-background [&_svg]:h-[11px] [&_svg]:w-[11px] [&_svg]:stroke-[3] ${badgeTone}`}>
      {a.success ? meta.icon : <XCircle />}
    </span>
  );
  if (!main) {
    return (
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card text-primary [&_svg]:h-[18px] [&_svg]:w-[18px]">
        {a.success ? meta.icon : <XCircle className="text-destructive-foreground" />}
      </div>
    );
  }
  if (a.kind === "swap" && out && inn) {
    return (
      <div className="relative h-10 w-10 shrink-0">
        <span className="absolute top-0 left-0">{icon(out, 28)}</span>
        <span className="absolute right-0 bottom-0 rounded-full ring-2 ring-background">{icon(inn, 28)}</span>
      </div>
    );
  }
  return (
    <div className="relative h-10 w-10 shrink-0">
      {icon(main, 40)}
      {badge}
    </div>
  );
}
