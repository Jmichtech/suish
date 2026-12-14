import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { CHART_INTERVALS, fetchCandles, intervalMs, type Candle, type ChartInterval } from "../../lib/aftermathPerps";

const UP = "#3dd6a0";
const DOWN = "#f87171";
const IV_KEY = "suish.chartInterval";

/** Candlestick chart for a perps market (Aftermath candle history + live index price). */
export function PerpsChart({ marketId, price, decimals }: { marketId: string; price: number; decimals: number }) {
  const [interval, setIntervalState] = useState<ChartInterval>(() => {
    const v = localStorage.getItem(IV_KEY) as ChartInterval | null;
    return v && CHART_INTERVALS.includes(v) ? v : "15m";
  });
  const setInterval_ = (v: ChartInterval) => {
    localStorage.setItem(IV_KEY, v);
    last.current = null;
    setIntervalState(v);
  };

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const last = useRef<Candle | null>(null);

  const q = useQuery({
    queryKey: ["af-candles", marketId, interval],
    queryFn: () => fetchCandles(marketId, interval),
    refetchInterval: Math.max(30_000, Math.min(intervalMs(interval), 120_000)),
    staleTime: 15_000,
  });

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8ea0bd", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(148,170,210,0.06)" }, horzLines: { color: "rgba(148,170,210,0.06)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(125,211,252,0.4)", labelBackgroundColor: "#1b2a44" }, horzLine: { color: "rgba(125,211,252,0.4)", labelBackgroundColor: "#1b2a44" } },
      // Let the page scroll on phones; pinch and drag still zoom and pan the chart.
      handleScroll: { vertTouchDrag: false, mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true },
      handleScale: { axisPressedMouseMove: false, mouseWheel: false, pinch: true },
    });
    candles.current = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceLineColor: "#7dd3fc" });
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = candles.current = volume.current = null;
    };
  }, []);

  // Price precision follows the market.
  useEffect(() => {
    candles.current?.applyOptions({ priceFormat: { type: "price", precision: decimals, minMove: 1 / 10 ** decimals } });
  }, [decimals]);

  // History.
  useEffect(() => {
    const data = q.data;
    if (!data || !candles.current || !volume.current) return;
    candles.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, open: d.open, high: d.high, low: d.low, close: d.close })));
    volume.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, value: d.volume, color: d.close >= d.open ? "rgba(61,214,160,0.35)" : "rgba(248,113,113,0.35)" })));
    last.current = data.length ? data[data.length - 1] : null;
    chart.current?.timeScale().fitContent();
  }, [q.data]);

  // Live: move the latest candle with the index price.
  useEffect(() => {
    const l = last.current;
    if (!l || !candles.current || !(price > 0)) return;
    const step = intervalMs(interval) / 1000;
    const now = Math.floor(Date.now() / 1000);
    const bucket = now - (now % step);
    const bar = bucket > l.time ? { time: bucket, open: l.close, high: Math.max(l.close, price), low: Math.min(l.close, price), close: price, volume: 0 } : { ...l, high: Math.max(l.high, price), low: Math.min(l.low, price), close: price };
    last.current = bar;
    candles.current.update({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close });
  }, [price, interval]);

  return (
    <div>
      <div className="mb-2 flex items-center gap-1">
        {CHART_INTERVALS.map((iv) => (
          <button key={iv} onClick={() => setInterval_(iv)} className={`rounded-full px-2.5 py-1 text-xs font-medium ${interval === iv ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {iv === "1d" ? "1D" : iv.toUpperCase().replace("M", "m")}
          </button>
        ))}
      </div>
      <div className="relative h-72 w-full">
        <div ref={box} className="absolute inset-0" />
        {q.isPending && <div className="absolute inset-0 animate-pulse rounded-2xl bg-card/50" />}
        {q.isError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            Couldn't load the chart.
            <button onClick={() => q.refetch()} className="rounded-full bg-accent px-3 py-1 text-xs text-primary">
              Retry
            </button>
          </div>
        )}
        {q.data && q.data.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">No trades in this range yet.</div>}
      </div>
      <p className="mt-1 text-right text-[10px] text-muted-foreground/70">
        Charts by{" "}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="underline">
          TradingView
        </a>
      </p>
    </div>
  );
}
