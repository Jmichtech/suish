import { useEffect, useRef, useState } from "react";
import { CandlestickChart, LineChart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { AreaSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LastPriceAnimationMode, LineType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { fetchCandles, intervalMs, type Candle, type ChartInterval } from "../../lib/aftermathPerps";
import { usePerpsLive } from "../../lib/perpsLive";

const UP = "#3dd6a0";
const DOWN = "#f87171";
const RANGE_KEY = "suish.chartRange";
const MODE_KEY = "suish.chartMode";

/** Time ranges like Jupiter's: each maps to a candle size and how many candles to show. */
const RANGES = { "1H": { iv: "1m", bars: 60 }, "1D": { iv: "15m", bars: 96 }, "1W": { iv: "1h", bars: 168 }, "1M": { iv: "4h", bars: 180 } } as const satisfies Record<string, { iv: ChartInterval; bars: number }>;
type Range = keyof typeof RANGES;

/** Perps chart: a line by default (candles on tap), Aftermath history plus live candles and oracle ticks over websocket. */
export function PerpsChart({ marketId, price, decimals, onLivePrice }: { marketId: string; price: number; decimals: number; onLivePrice?: (p: number | null) => void }) {
  const [range, setRangeState] = useState<Range>(() => {
    const v = localStorage.getItem(RANGE_KEY) as Range | null;
    return v && v in RANGES ? v : "1D";
  });
  const [mode, setModeState] = useState<"line" | "candles">(() => (localStorage.getItem(MODE_KEY) === "candles" ? "candles" : "line"));
  const interval: ChartInterval = RANGES[range].iv;
  const setRange = (r: Range) => {
    localStorage.setItem(RANGE_KEY, r);
    last.current = null;
    setRangeState(r);
  };
  const toggleMode = () => {
    const m = mode === "line" ? "candles" : "line";
    localStorage.setItem(MODE_KEY, m);
    setModeState(m);
  };
  const area = useRef<ISeriesApi<"Area"> | null>(null);

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const last = useRef<Candle | null>(null);
  const first = useRef<Candle | null>(null);

  const live = usePerpsLive(marketId, interval);
  const q = useQuery({
    queryKey: ["af-candles", marketId, interval, RANGES[range].bars],
    queryFn: () => fetchCandles(marketId, interval, RANGES[range].bars),
    // The websocket keeps the chart current; history is only refreshed to heal gaps.
    refetchInterval: live.status === "live" ? 5 * 60_000 : 30_000,
    staleTime: 15_000,
  });

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8ea0bd", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(148,170,210,0.05)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(125,211,252,0.4)", labelBackgroundColor: "#1b2a44" }, horzLine: { color: "rgba(125,211,252,0.4)", labelBackgroundColor: "#1b2a44" } },
      // Let the page scroll on phones; pinch and drag still zoom and pan the chart.
      handleScroll: { vertTouchDrag: false, mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true },
      handleScale: { axisPressedMouseMove: false, mouseWheel: false, pinch: true },
    });
    candles.current = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceLineColor: "#7dd3fc" });
    area.current = c.addSeries(AreaSeries, {
      lineColor: UP,
      lineWidth: 2,
      lineType: LineType.Simple,
      topColor: "rgba(61,214,160,0.28)",
      bottomColor: "rgba(61,214,160,0)",
      priceLineVisible: false,
      crosshairMarkerRadius: 4,
      lastPriceAnimation: LastPriceAnimationMode.Continuous,
    });
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = candles.current = volume.current = area.current = null;
    };
  }, []);

  // Price precision follows the market.
  useEffect(() => {
    const priceFormat = { type: "price" as const, precision: decimals, minMove: 1 / 10 ** decimals };
    candles.current?.applyOptions({ priceFormat });
    area.current?.applyOptions({ priceFormat });
  }, [decimals]);

  // Line or candles: show one, hide the other (volume only with candles).
  useEffect(() => {
    candles.current?.applyOptions({ visible: mode === "candles" });
    volume.current?.applyOptions({ visible: mode === "candles" });
    area.current?.applyOptions({ visible: mode === "line" });
    // Line view is clean like Jupiter's; candles get the price axis.
    chart.current?.applyOptions({ rightPriceScale: { visible: mode === "candles" }, grid: { horzLines: { visible: mode === "candles" } } });
    chart.current?.timeScale().fitContent();
  }, [mode]);

  // Line colour follows the range: green if up over it, red if down.
  const tint = (data: Candle[]) => {
    if (!area.current || data.length < 2) return;
    const up = data[data.length - 1].close >= data[0].open;
    area.current.applyOptions({ lineColor: up ? UP : DOWN, topColor: up ? "rgba(61,214,160,0.28)" : "rgba(248,113,113,0.28)", bottomColor: "rgba(0,0,0,0)" });
  };

  // History.
  useEffect(() => {
    const data = q.data;
    if (!data || !candles.current || !volume.current) return;
    candles.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, open: d.open, high: d.high, low: d.low, close: d.close })));
    volume.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, value: d.volume, color: d.close >= d.open ? "rgba(61,214,160,0.35)" : "rgba(248,113,113,0.35)" })));
    area.current?.setData(data.map((d) => ({ time: d.time as UTCTimestamp, value: d.close })));
    tint(data);
    first.current = data[0] ?? null;
    last.current = data.length ? data[data.length - 1] : null;
    chart.current?.timeScale().fitContent();
  }, [q.data]);

  const push = (bar: Candle) => {
    const l = last.current;
    if (!candles.current || (l && bar.time < l.time)) return;
    last.current = bar;
    candles.current.update({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close });
    area.current?.update({ time: bar.time as UTCTimestamp, value: bar.close });
    if (first.current) tint([first.current, bar]);
    if (bar.volume > 0) volume.current?.update({ time: bar.time as UTCTimestamp, value: bar.volume, color: bar.close >= bar.open ? "rgba(61,214,160,0.35)" : "rgba(248,113,113,0.35)" });
  };

  // Every trade: Aftermath pushes the latest candle.
  useEffect(() => {
    if (live.candle) push(live.candle);
  }, [live.candle]);

  // Every oracle tick: move the last candle too, unless trades are already streaming.
  const tick = live.price ?? (live.status === "live" ? null : price);
  useEffect(() => {
    onLivePrice?.(live.price);
  }, [live.price]);
  useEffect(() => {
    const l = last.current;
    if (!l || !tick || !(tick > 0) || live.candleFresh()) return;
    const step = intervalMs(interval) / 1000;
    const now = Math.floor(Date.now() / 1000);
    const bucket = now - (now % step);
    push(bucket > l.time ? { time: bucket, open: l.close, high: Math.max(l.close, tick), low: Math.min(l.close, tick), close: tick, volume: 0 } : { ...l, high: Math.max(l.high, tick), low: Math.min(l.low, tick), close: tick });
  }, [tick, interval]);

  return (
    <div id="perps-chart">
      <div className="mb-2 flex items-center gap-1 border-b border-white/5 pb-2">
        <span className="mr-1 text-sm font-semibold">Time</span>
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <button key={r} onClick={() => setRange(r)} className={`rounded-lg px-2.5 py-1 text-sm font-semibold transition ${range === r ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {r}
          </button>
        ))}
        <span className="ml-auto" />
        <LiveDot status={live.status} />
        <button onClick={toggleMode} aria-label={mode === "line" ? "Show candles" : "Show line"} title={mode === "line" ? "Candles" : "Line"} className="rounded-lg p-1.5 text-muted-foreground hover:bg-white/5 hover:text-foreground">
          {mode === "line" ? <CandlestickChart className="h-5 w-5" /> : <LineChart className="h-5 w-5" />}
        </button>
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

function LiveDot({ status }: { status: "connecting" | "live" | "offline" }) {
  const label = status === "live" ? "Live" : status === "connecting" ? "Connecting" : "Delayed";
  const color = status === "live" ? "bg-success" : status === "connecting" ? "bg-amber-300" : "bg-muted-foreground";
  return (
    <span className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground" title={status === "live" ? "Streaming every trade from Aftermath" : undefined}>
      <span className="relative flex h-2 w-2">
        {status === "live" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${color}`} />
      </span>
      {label}
    </span>
  );
}
