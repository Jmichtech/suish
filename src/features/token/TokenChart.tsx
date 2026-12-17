import { useEffect, useRef } from "react";
import { AreaSeries, ColorType, LastPriceAnimationMode, createChart, CrosshairMode, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";

/** Area price chart for a token (green when up over the range, red when down). */
export function TokenChart({ points, height = 220 }: { points: { t: number; c: number }[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8ea0bd", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { visible: false },
      leftPriceScale: { visible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, fixLeftEdge: true, rightOffset: 3 },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: "rgba(125,211,252,0.4)", labelBackgroundColor: "#1b2a44" }, horzLine: { visible: false, labelVisible: false } },
      handleScroll: { vertTouchDrag: false, mouseWheel: false, pressedMouseMove: false, horzTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: false, axisPressedMouseMove: false },
    });
    series.current = c.addSeries(AreaSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 4, lastPriceAnimation: LastPriceAnimationMode.Continuous });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = series.current = null;
    };
  }, []);

  useEffect(() => {
    const s = series.current;
    if (!s || !points.length) return;
    const up = points[points.length - 1].c >= points[0].c;
    const line = up ? "#3dd6a0" : "#f87171";
    const p = points[points.length - 1].c;
    const precision = p >= 1 ? 4 : p >= 0.01 ? 6 : 8;
    s.applyOptions({
      lineColor: line,
      topColor: up ? "rgba(61,214,160,0.28)" : "rgba(248,113,113,0.28)",
      bottomColor: "rgba(0,0,0,0)",
      priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision },
    });
    s.setData(points.map((x) => ({ time: x.t as UTCTimestamp, value: x.c })));
    chart.current?.timeScale().fitContent();
  }, [points]);

  return <div ref={box} style={{ height }} className="w-full" />;
}
