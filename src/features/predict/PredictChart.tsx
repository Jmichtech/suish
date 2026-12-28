import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Timer } from "lucide-react";
import { fetchCandles, fetchMarkets, marketBase } from "../../lib/aftermathPerps";
import { TokenIcon } from "../../components/TokenIcon";
import { logoForSymbol } from "../../lib/logos";

const fmt = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Live price chart for the round you're looking at: the last hour of 1-minute candles plus live
 * ticks, with the round's fixed target drawn across it, so you can judge Up or Down while you bet.
 */
export function PredictChart({ underlying, target, expiryMs, label, compact }: { underlying: string; target: number | null; expiryMs: number | null; label?: string; compact?: boolean }) {
  const markets = useQuery({ queryKey: ["af-markets"], queryFn: fetchMarkets, refetchInterval: 3_000, staleTime: 2_000 });
  const perp = markets.data?.find((p) => marketBase(p) === underlying);
  const candles = useQuery({
    queryKey: ["predict-chart", perp?.marketId],
    enabled: !!perp,
    refetchInterval: 30_000,
    queryFn: () => fetchCandles(perp!.marketId, "1m", 60),
  });

  // Live ticks between candle refreshes, so the line keeps moving.
  const [ticks, setTicks] = useState<{ t: number; v: number }[]>([]);
  const live = perp?.indexPrice ?? null;
  useEffect(() => {
    if (live == null) return;
    setTicks((cur) => [...cur.filter((x) => x.t > Date.now() - 65 * 60_000), { t: Date.now(), v: live }].slice(-400));
  }, [live]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const points = useMemo(() => {
    const c = (candles.data ?? []).map((x) => ({ t: x.time * 1000, v: x.close }));
    const lastT = c.length ? c[c.length - 1].t : 0;
    return [...c, ...ticks.filter((x) => x.t > lastT)];
  }, [candles.data, ticks]);

  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Flash the price green or red on every tick, like a trading screen.
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; n: number } | null>(null);
  useEffect(() => {
    if (live == null) return;
    if (prev.current != null && live !== prev.current) setFlash((f) => ({ dir: live > prev.current! ? "up" : "down", n: (f?.n ?? 0) + 1 }));
    prev.current = live;
  }, [live]);

  const H = compact ? 120 : 200;
  const price = live ?? points[points.length - 1]?.v ?? null;
  const diff = price != null && target ? (price - target) / target : null;
  const above = diff == null || diff >= 0;
  const color = above ? "#3dd6a0" : "#f87171";
  const left = expiryMs ? expiryMs - now : null;

  let chart: React.ReactNode = <div className="animate-pulse rounded-xl bg-accent" style={{ height: H }} />;
  if (points.length > 1) {
    const vals = points.map((p) => p.v).concat(target != null ? [target] : []);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const pad = (hi - lo || hi * 0.001) * 0.12;
    lo -= pad;
    hi += pad;
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const PR = 0; // the price label sits in HTML, outside the drawing
    const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * (w - PR);
    const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
    const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
    const last = points[points.length - 1];
    const ty = target != null ? y(target) : null;
    chart = (
      <div className="relative" style={{ height: H }}>
        <svg width={w} height={H} className="block overflow-visible" aria-label={`${underlying} price, last hour`}>
          <defs>
            <linearGradient id="pc-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.22" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${d} L${x(last.t).toFixed(1)} ${H} L0 ${H} Z`} fill="url(#pc-fill)" />
          {ty != null && <line x1="0" x2={w} y1={ty} y2={ty} stroke="#cbd5e1" strokeOpacity="0.7" strokeDasharray="5 5" />}
          <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {ty != null && (
          <span className="absolute left-2 -translate-y-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[10px] font-bold text-background tabular-nums" style={{ top: Math.min(H - 8, Math.max(8, ty)) }}>
            Target {fmt(target!)}
          </span>
        )}
        <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2" style={{ left: x(last.t), top: y(last.v) }}>
          <span className="absolute inset-0 animate-ping rounded-full opacity-70" style={{ background: color }} />
          <span className="absolute inset-0 rounded-full ring-2 ring-background" style={{ background: color }} />
        </span>
      </div>
    );
  }

  return (
    <section className="rounded-3xl bg-card p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <TokenIcon src={logoForSymbol(underlying)} symbol={underlying} size={compact ? 30 : 36} />
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{underlying} live{label ? ` · ${label}` : ""}</p>
            <p
              key={flash?.n ?? 0}
              className={`${compact ? "text-lg" : "text-2xl"} font-bold tabular-nums ${flash ? (flash.dir === "up" ? "price-flash-up" : "price-flash-down") : ""}`}
            >
              {price != null ? fmt(price) : "…"}
            </p>
          </div>
        </div>
        <div className="text-right">
          {left != null && (
            <p className={`flex items-center justify-end gap-1 text-xs font-bold tabular-nums ${left < 60_000 ? "text-amber-300" : "text-foreground"}`}>
              <Timer className="h-3.5 w-3.5" /> {clock(left)} left
            </p>
          )}
          {diff != null && (
            <p className={`mt-0.5 text-xs font-semibold tabular-nums ${above ? "text-success" : "text-destructive-foreground"}`}>
              {above ? "+" : ""}
              {(diff * 100).toFixed(2)}% {above ? "above" : "below"} target
            </p>
          )}
        </div>
      </div>
      <div ref={wrap} className="w-full">
        {chart}
      </div>
      {!compact && <p className="mt-2 text-[10px] text-muted-foreground">Last hour, live. Chart: Aftermath {underlying} index. Rounds settle on the Pyth price.</p>}
    </section>
  );
}
