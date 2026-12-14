import { useEffect, useRef, useState } from "react";
import type { ChartInterval } from "./aftermathPerps";

/**
 * Aftermath's live perps stream (wss://aftermath.finance/api/perpetuals/ws/updates).
 * Pushes the market's latest candle on every trade and every oracle price tick.
 * Connected straight to Aftermath: Vercel rewrites can't proxy websockets.
 */
const WS_URL = "wss://aftermath.finance/api/perpetuals/ws/updates";

export interface LiveCandle {
  time: number; // unix seconds, candle start
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type LiveStatus = "connecting" | "live" | "offline";

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(String(v).replace(/n$/, "")) : NaN);

export function usePerpsLive(marketId: string | undefined, interval: ChartInterval) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [price, setPrice] = useState<number | null>(null);
  const [candle, setCandle] = useState<LiveCandle | null>(null);
  const lastCandleAt = useRef(0);

  useEffect(() => {
    if (!marketId || typeof WebSocket === "undefined") return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setPrice(null);
    setCandle(null);

    const connect = () => {
      setStatus("connecting");
      try {
        ws = new WebSocket(WS_URL);
      } catch {
        setStatus("offline");
        return;
      }
      ws.onopen = () => {
        retry = 0;
        setStatus("live");
        const sub = (subscriptionType: object) => ws?.send(JSON.stringify({ action: "subscribe", subscriptionType }));
        sub({ marketCandles: { marketId, interval } });
        sub({ oracle: { marketId } });
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
        } catch {
          return;
        }
        if (msg?.oracle && msg.oracle.marketId === marketId) {
          const p = num(msg.oracle.basePrice);
          if (p > 0) setPrice(p);
        }
        const mc = msg?.marketCandles;
        if (mc && mc.marketId === marketId && mc.lastCandle && (!mc.interval || mc.interval === interval)) {
          const c = mc.lastCandle;
          const ts = num(c.timestamp);
          const close = num(c.close);
          if (Number.isFinite(ts) && close > 0) {
            lastCandleAt.current = Date.now();
            setCandle({ time: Math.floor((ts > 1e12 ? ts : ts * 1000) / 1000), open: num(c.open), high: num(c.high), low: num(c.low), close, volume: num(c.volume) || 0 });
          }
        }
      };
      ws.onerror = () => ws?.close();
      ws.onclose = () => {
        if (stopped) return;
        setStatus("offline");
        retry = Math.min(retry + 1, 6);
        timer = setTimeout(connect, 500 * 2 ** retry); // 1s, 2s, 4s … 32s
      };
    };

    // Reconnect quickly when the phone wakes the tab.
    const onVisible = () => {
      if (document.visibilityState === "visible" && ws && ws.readyState > 1) {
        clearTimeout(timer);
        retry = 0;
        connect();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      ws?.close();
    };
  }, [marketId, interval]);

  return { status, price, candle, candleFresh: () => Date.now() - lastCandleAt.current < 15_000 };
}
