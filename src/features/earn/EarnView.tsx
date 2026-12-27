import { useState } from "react";
import { Clock, Droplets, Landmark, Sparkles, Sprout, Zap } from "lucide-react";
import { useNetwork } from "../../wallet/network";
import { usePortfolio, SUI_TYPE } from "../../hooks/usePortfolio";
import { formatAmount, formatUsd } from "../../lib/format";
import { LSTS, LiquidStaking, useLstRates } from "./LiquidStaking";
import { NativeStaking, useNetworkStaking, useStakes } from "./NativeStaking";

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
const TAB_KEY = "suish.earnTab";

export function EarnView() {
  const { network } = useNetwork();
  const portfolio = usePortfolio();
  const holdings = portfolio.data ?? [];
  const stakes = useStakes();
  const net = useNetworkStaking();
  const rates = useLstRates();
  const [tab, setTab] = useState<"liquid" | "native">(() =>
    network !== "mainnet" ? "native" : localStorage.getItem(TAB_KEY) === "native" ? "native" : "liquid",
  );
  const pick = (t: "liquid" | "native") => {
    setTab(t);
    localStorage.setItem(TAB_KEY, t);
  };

  const sui = holdings.find((h) => h.coinType === SUI_TYPE);
  const suiPrice = sui?.priceUsd ?? null;
  const nativeSui = (stakes.data ?? []).reduce((s, p) => s + p.principalSui, 0);
  const liquidSui = LSTS.reduce((s, l) => {
    const h = holdings.find((x) => x.coinType === l.coinType);
    return s + (h && rates[l.coinType] ? h.amount * rates[l.coinType] : 0);
  }, 0);
  const total = nativeSui + liquidSui;
  const apy = net.data?.validators?.length ? Math.max(...net.data.validators.map((v) => v.apy)) : (net.data?.baseApy ?? null);
  const liquidShare = total > 0 ? liquidSui / total : 0;

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[oklch(0.34_0.09_215)] via-[oklch(0.25_0.06_235)] to-[oklch(0.2_0.04_255)] p-5 ring-1 ring-white/10">
        <div className="pointer-events-none absolute -top-16 -right-10 h-48 w-48 rounded-full bg-primary/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-10 h-44 w-44 rounded-full bg-success/20 blur-3xl" />
        <Sprout className="pointer-events-none absolute top-4 right-4 h-20 w-20 text-white/[0.07]" strokeWidth={1.5} />

        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-primary uppercase">
            <Sparkles className="h-3 w-3" /> Earn on your SUI
          </span>
          <p className="mt-3 text-sm text-white/70">Earn up to</p>
          <p className="text-5xl font-extrabold tracking-tight text-white tabular-nums">
            {apy != null ? pct(apy) : "—"}
            <span className="ml-1.5 text-lg font-semibold text-success">APY</span>
          </p>

          <div className="mt-5 rounded-2xl bg-black/25 p-4 backdrop-blur-sm">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-white/60">Your staked SUI</p>
                <p className="text-2xl font-bold text-white tabular-nums">{formatAmount(total)} SUI</p>
                {suiPrice != null && <p className="text-xs text-white/60 tabular-nums">{formatUsd(total * suiPrice)}</p>}
              </div>
              <div className="text-right">
                <p className="text-xs text-white/60">Ready to stake</p>
                <p className="font-semibold text-white tabular-nums">{formatAmount(sui?.amount ?? 0)} SUI</p>
              </div>
            </div>
            {total > 0 ? (
              <>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="bg-primary" style={{ width: `${liquidShare * 100}%` }} />
                  <div className="bg-success" style={{ width: `${(1 - liquidShare) * 100}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-white/70">
                  <span className="flex items-center gap-1.5">
                    <i className="h-2 w-2 rounded-full bg-primary" /> Liquid {formatAmount(liquidSui)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="h-2 w-2 rounded-full bg-success" /> Native {formatAmount(nativeSui)}
                  </span>
                </div>
              </>
            ) : (
              <p className="mt-3 text-xs text-white/60">Nothing staked yet. Your SUI is sitting idle.</p>
            )}
          </div>
        </div>
      </section>

      {apy != null && <Calculator apy={apy} balance={sui?.amount ?? 0} price={suiPrice} />}

      {/* Choose how to stake */}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { id: "liquid", title: "Liquid", icon: <Droplets />, perks: [<Zap key="z" />, "Exit any time"] },
            { id: "native", title: "Native", icon: <Landmark />, perks: [<Clock key="c" />, "Direct to validator"] },
          ] as const
        ).map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => pick(t.id)}
              className={`rounded-3xl p-3.5 text-left transition ${on ? "bg-primary/15 ring-2 ring-primary" : "bg-card/60 ring-1 ring-white/10"}`}
            >
              <span className={`flex h-9 w-9 items-center justify-center rounded-2xl [&_svg]:h-5 [&_svg]:w-5 ${on ? "bg-primary text-primary-foreground" : "bg-accent text-primary"}`}>
                {t.icon}
              </span>
              <p className="mt-2 font-bold">{t.title} staking</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground [&_svg]:h-3 [&_svg]:w-3">
                {t.perks[0]}
                {t.perks[1]}
              </p>
            </button>
          );
        })}
      </div>

      {tab === "liquid" ? (
        network === "mainnet" ? (
          <LiquidStaking holdings={holdings} apy={net.data?.baseApy ?? null} />
        ) : (
          <p className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground border border-white/10">Liquid staking runs on mainnet. Switch networks in Settings.</p>
        )
      ) : (
        <NativeStaking holdings={holdings} />
      )}
    </div>
  );
}

const PRESETS = [100, 1_000, 10_000];

/** "If you stake X, you'd earn Y" — the number that makes staking feel real. */
function Calculator({ apy, balance, price }: { apy: number; balance: number; price: number | null }) {
  const mine = balance >= 1 ? Math.floor(balance) : null;
  const [amt, setAmt] = useState<number>(mine ?? 1_000);
  const year = amt * apy;
  const chips = [...(mine ? [mine] : []), ...PRESETS.filter((p) => p !== mine)].slice(0, 4);
  return (
    <section className="rounded-3xl bg-card/60 p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <p className="font-semibold">Rewards calculator</p>
        <p className="text-xs text-muted-foreground">at {pct(apy)}</p>
      </div>
      <div className="mt-3 flex gap-1.5 overflow-x-auto">
        {chips.map((c) => (
          <button
            key={c}
            onClick={() => setAmt(c)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${c === amt ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground"}`}
          >
            {c === mine ? `My ${formatAmount(c)} SUI` : `${c.toLocaleString()} SUI`}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["Per day", year / 365],
          ["Per month", year / 12],
          ["Per year", year],
        ].map(([k, v]) => (
          <div key={k as string} className={`rounded-2xl p-2.5 ${k === "Per year" ? "bg-success/12 ring-1 ring-success/30" : "bg-background/40"}`}>
            <p className="text-[11px] text-muted-foreground">{k}</p>
            <p className={`font-bold tabular-nums ${k === "Per year" ? "text-success" : ""}`}>+{formatAmount(v as number, 4)}</p>
            {price != null && <p className="text-[10px] text-muted-foreground tabular-nums">{formatUsd((v as number) * price)}</p>}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground/80">Estimate in SUI. Rates move with network rewards and aren't guaranteed.</p>
    </section>
  );
}
