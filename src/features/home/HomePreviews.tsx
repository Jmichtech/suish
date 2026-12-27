import { YetiMark } from "../../components/YetiMark";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Timer } from "lucide-react";
import { TokenIcon } from "../../components/TokenIcon";
import { logoForSymbol } from "../../lib/logos";
import { boardFor, tradeableMarkets, type ActiveMarket } from "../../lib/predict";
import { fetch24h, fetchCandles, fetchMarkets, marketBase, marketImage, type PerpetualsMarket } from "../../lib/aftermathPerps";
import { useNetworkStaking, useStakes } from "../earn/NativeStaking";
import { SUI_TYPE, type TokenHolding } from "../../hooks/usePortfolio";
import { formatAmount } from "../../lib/format";

/** Section title with a "go to page" chevron, like Jupiter's home sections. */
export function SectionHead({ title, onOpen, right, icon }: { title: string; onOpen?: () => void; right?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <button onClick={onOpen} disabled={!onOpen} className="flex items-center gap-1 text-lg font-bold disabled:cursor-default">
        {icon && <span className="mr-1.5 flex">{icon}</span>}
        {title}
        {onOpen && <ChevronRight className="h-5 w-5 text-muted-foreground" />}
      </button>
      {right}
    </div>
  );
}

const usd = (v: number, d = 2) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPrice = (n: number) => (n >= 1000 ? usd(n, 2) : n >= 1 ? usd(n, 3) : "$" + n.toPrecision(4));
const cents = (p: number) => `${Math.round(p * 100)}¢`;

function useMarkets() {
  return useQuery({ queryKey: ["af-markets"], queryFn: fetchMarkets, refetchInterval: 15_000, staleTime: 10_000 });
}

// ── Predictions ───────────────────────────────────────────────────────────

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Leading-point dot with a soft ring that pulses out and fades, like a live chart. */
function LiveDot({ color, style }: { color: string; style: React.CSSProperties }) {
  return (
    <span className="pointer-events-none absolute h-2.5 w-2.5 translate-x-1/2 -translate-y-1/2" style={style}>
      <span className="absolute inset-0 animate-ping rounded-full opacity-70" style={{ background: color }} />
      <span className="absolute inset-0 rounded-full ring-2 ring-background" style={{ background: color }} />
    </span>
  );
}

function Sparkline({ points, target }: { points: number[]; target: number | null }) {
  if (points.length < 2) return <div className="h-16" />;
  const all = target != null ? [...points, target] : points;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const W = 260;
  const H = 64;
  const y = (v: number) => H - 6 - ((v - lo) / span) * (H - 12);
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const up = target == null || last >= target;
  const color = up ? "#3dd6a0" : "#f87171";
  // The dot is HTML (not SVG) so it stays round while the line stretches to fit.
  return (
    <div className="relative h-16 w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" preserveAspectRatio="none" aria-hidden>
        {target != null && <line x1="0" x2={W} y1={y(target)} y2={y(target)} stroke="#94a3b8" strokeOpacity=".5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <LiveDot color={color} style={{ right: 0, top: `${(y(last) / H) * 100}%` }} />
    </div>
  );
}

function PredictionCard({ m, spot, spark, onOpen }: { m: ActiveMarket; spot: number | null; spark: number[]; onOpen: () => void }) {
  const now = useNow();
  const board = useQuery({ queryKey: ["predict-board", m.id, String(m.expiryMs)], queryFn: () => boardFor(m), refetchInterval: 10_000, staleTime: 5_000 });
  const left = Math.max(0, Number(m.expiryMs) - now);
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);
  const target = board.data?.strikeUsd ?? m.referencePrice ?? null;
  const diff = spot != null && target ? (spot - target) / target : null;
  const u = m.underlying ?? "BTC";
  return (
    <button onClick={onOpen} className="w-full rounded-3xl bg-card/80 p-4 text-left hover:bg-card border border-white/10">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">
          {u} Up or Down <span className="font-normal text-muted-foreground">· ends {new Date(Number(m.expiryMs)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        </span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Timer className="h-3.5 w-3.5" />
          {mm}:{String(ss).padStart(2, "0")}
        </span>
      </div>
      <div className="mt-3 flex items-center gap-2.5">
        <TokenIcon src={logoForSymbol(u)} symbol={u} size={36} />
        <div className="min-w-0">
          <p className="font-bold tabular-nums">{spot != null ? fmtPrice(spot) : target ? fmtPrice(target) : "…"}</p>
          <p className={`text-xs ${diff == null ? "text-muted-foreground" : diff >= 0 ? "text-success" : "text-red-300"}`}>
            {diff == null ? "Target loading…" : `${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(2)}% ${diff >= 0 ? "above" : "below"} target`}
          </p>
        </div>
      </div>
      <div className="mt-2">
        <Sparkline points={spark} target={target} />
        {target != null && <p className="-mt-1 text-right text-[10px] text-muted-foreground tabular-nums">Target {fmtPrice(target)}</p>}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm font-semibold">
        <span className="rounded-full bg-[oklch(0.42_0.09_150)] py-2.5 text-center font-bold text-[oklch(0.88_0.17_150)]">Up {board.data ? cents(board.data.up) : "…"}</span>
        <span className="rounded-full bg-[oklch(0.36_0.08_20)] py-2.5 text-center font-bold text-[oklch(0.8_0.15_20)]">Down {board.data ? cents(board.data.down) : "…"}</span>
      </div>
    </button>
  );
}

export function PredictionsPreview({ onOpen }: { onOpen: () => void }) {
  const markets = useQuery({ queryKey: ["predict-markets"], queryFn: tradeableMarkets, refetchInterval: 30_000, staleTime: 15_000 });
  const perps = useMarkets();
  const btc = perps.data?.find((p) => marketBase(p) === "BTC");
  const spark = useQuery({
    queryKey: ["home-spark", btc?.marketId],
    enabled: !!btc,
    refetchInterval: 30_000,
    queryFn: () => fetchCandles(btc!.marketId, "1m", 45),
  });
  const points = useMemo(() => {
    const pts = (spark.data ?? []).map((c) => c.close);
    if (btc?.indexPrice) pts.push(btc.indexPrice);
    return pts;
  }, [spark.data, btc?.indexPrice]);

  const now = useNow(15_000);
  // Rounds closing within a minute can't be bet on in time, so they drop off.
  const list = (markets.data ?? []).filter((x) => Number(x.expiryMs) > now + 60_000).slice(0, 4);
  const [pick, setPick] = useState<string | null>(null);
  const m = list.find((x) => x.id + String(x.expiryMs) === pick) ?? list[0];
  return (
    <section>
      <SectionHead title="Yeti Predictions" onOpen={onOpen} icon={<YetiMark size={28} badge="predict" />} />
      {markets.isPending ? (
        <div className="h-56 animate-pulse rounded-3xl bg-card/60" />
      ) : !m ? (
        <button onClick={onOpen} className="w-full rounded-3xl bg-card/60 p-5 text-center text-sm text-muted-foreground border border-white/10">
          No rounds open right now. The next BTC round starts soon.
        </button>
      ) : (
        <>
          {list.length > 1 && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
              {list.map((x) => {
                const key = x.id + String(x.expiryMs);
                const on = x === m;
                const mins = Math.max(1, Math.round((Number(x.expiryMs) - now) / 60_000));
                return (
                  <button
                    key={key}
                    onClick={() => setPick(key)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${on ? "bg-primary/15 text-primary ring-1 ring-primary/50" : "bg-card/80 text-muted-foreground"}`}
                  >
                    {mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`}
                  </button>
                );
              })}
            </div>
          )}
          <PredictionCard
            key={m.id + String(m.expiryMs)}
            m={m}
            spot={m.underlying === "BTC" ? (btc?.indexPrice ?? null) : null}
            spark={m.underlying === "BTC" ? points : []}
            onOpen={onOpen}
          />
        </>
      )}
    </section>
  );
}

// ── Earn ──────────────────────────────────────────────────────────────────

export function EarnPreview({ holdings, onOpen }: { holdings: TokenHolding[]; onOpen: () => void }) {
  const net = useNetworkStaking();
  const stakes = useStakes();
  const staked = (stakes.data ?? []).reduce((s, p) => s + p.principalSui, 0);
  const bestApy = net.data?.validators?.length ? Math.max(...net.data.validators.map((v) => v.apy)) : (net.data?.baseApy ?? null);
  const suiFree = holdings.find((h) => h.coinType === SUI_TYPE)?.amount ?? 0;
  const earning = staked > 0;
  return (
    <section>
      <SectionHead title="Earn" onOpen={onOpen} />
      <div className="rounded-3xl bg-card/80 p-4 border border-white/10">
        <div className="flex items-start justify-between">
          <TokenIcon src={logoForSymbol("SUI")} symbol="SUI" coinType={SUI_TYPE} size={40} />
          <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${earning ? "bg-success/15 text-success" : "bg-accent text-muted-foreground"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${earning ? "bg-success" : "bg-muted-foreground"}`} />
            {earning ? `Earning on ${formatAmount(staked, 2)} SUI` : "Not earning"}
          </span>
        </div>
        <p className="mt-3 text-lg font-bold">{bestApy != null ? `Earn up to ${(bestApy * 100).toFixed(2)}% APY` : "Stake SUI and earn"}</p>
        <p className="text-sm text-muted-foreground">{formatAmount(suiFree, 2)} SUI available to stake</p>
        <button onClick={onOpen} className="mt-3 w-full rounded-full bg-accent py-2.5 text-sm font-semibold hover:bg-accent/80">
          {earning ? "Manage staking" : "Stake SUI"}
        </button>
      </div>
    </section>
  );
}

// ── Perps ─────────────────────────────────────────────────────────────────

const PIN = ["BTC", "ETH", "SUI", "SOL"];

function PerpCard({ m, onOpen }: { m: PerpetualsMarket; onOpen: () => void }) {
  const base = marketBase(m);
  const day = useQuery({ queryKey: ["af-24h", m.marketId], staleTime: 5 * 60_000, queryFn: () => fetch24h(m.marketId, m.indexPrice) });
  const ch = day.data?.change ?? null;
  return (
    <button onClick={onOpen} className="w-[8.5rem] shrink-0 snap-start rounded-3xl bg-card/80 p-3.5 text-left hover:bg-card border border-white/10">
      <div className="flex items-start justify-between">
        <TokenIcon src={marketImage(m)} fallbackSrc={logoForSymbol(base)} symbol={base} size={36} />
        <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">{Math.floor(m.maxLeverage())}x</span>
      </div>
      <p className="mt-3 truncate text-xs text-muted-foreground">{base}</p>
      <p className="font-bold tabular-nums">{fmtPrice(m.indexPrice)}</p>
      <p className={`text-xs tabular-nums ${ch == null ? "text-muted-foreground" : ch >= 0 ? "text-success" : "text-red-300"}`}>{ch == null ? "—" : `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(2)}%`}</p>
    </button>
  );
}

export function PerpsPreview({ onOpen }: { onOpen: (marketId?: string) => void }) {
  const markets = useMarkets();
  const list = useMemo(() => {
    const all = markets.data ?? [];
    const rank = (m: PerpetualsMarket) => {
      const i = PIN.indexOf(marketBase(m));
      return i === -1 ? 99 : i;
    };
    return [...all].sort((a, b) => rank(a) - rank(b) || b.maxLeverage() - a.maxLeverage()).slice(0, 10);
  }, [markets.data]);
  return (
    <section>
      <SectionHead title="Perps" onOpen={() => onOpen()} />
      {markets.isPending ? (
        <div className="flex gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-36 w-[8.5rem] animate-pulse rounded-3xl bg-card/60" />
          ))}
        </div>
      ) : !list.length ? (
        <p className="rounded-3xl bg-card/60 p-5 text-center text-sm text-muted-foreground border border-white/10">Perps markets are unavailable right now.</p>
      ) : (
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {list.map((m) => (
            <PerpCard key={m.marketId} m={m} onOpen={() => onOpen(m.marketId)} />
          ))}
        </div>
      )}
    </section>
  );
}
