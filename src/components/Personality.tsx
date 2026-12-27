import { useEffect, useRef, useState, type ReactNode } from "react";
import { YetiMark } from "./YetiMark";

const LINES = ["Waking the Yeti…", "Brushing off the snow…", "Warming up the sled…", "Counting snowflakes…"];

/** Loading state with character: the Yeti bobbing on a snow pile, plus a rotating line. */
export function YetiLoader({ label, compact }: { label?: string; compact?: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (label) return;
    const t = setInterval(() => setI((n) => (n + 1) % LINES.length), 1400);
    return () => clearInterval(t);
  }, [label]);
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-8" : "py-20"}`} role="status" aria-live="polite">
      <div className="relative">
        <span className="absolute inset-0 -z-10 scale-150 rounded-full bg-primary/25 blur-2xl" />
        <span className="suish-bob block">
          <YetiMark size={compact ? 52 : 72} />
        </span>
        <span className="mx-auto mt-1 block h-3 w-20 rounded-[50%] bg-white/15 blur-[1px]" />
      </div>
      <p className="mt-4 text-sm font-medium text-muted-foreground">{label ?? LINES[i]}</p>
      <div className="mt-3 h-1 w-32 overflow-hidden rounded-full bg-white/10">
        <span className="suish-progress block h-full w-1/3 rounded-full bg-gradient-to-r from-sky-300 to-primary" />
      </div>
    </div>
  );
}

/** Empty state with a little snowy scene instead of a grey box. */
export function SnowyEmpty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="relative mt-2 overflow-hidden rounded-3xl bg-gradient-to-b from-card/80 to-card/40 px-5 pt-7 pb-5 text-center ring-1 ring-white/10">
      <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full text-white/[0.06]" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden>
        <path d="M0 26 C60 12 120 30 200 20 C280 10 340 28 400 18 V40 H0Z" fill="currentColor" />
      </svg>
      <span className="relative mx-auto mb-3 block w-fit">
        <YetiMark size={48} />
      </span>
      <p className="relative font-semibold">{title}</p>
      {children && <div className="relative mt-1 text-sm text-muted-foreground">{children}</div>}
      {action && <div className="relative mt-4">{action}</div>}
    </div>
  );
}

/** Number that glides to its new value (balances, totals). Respects reduced motion. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !Number.isFinite(value)) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    const d = value - a;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + d * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value]);
  return <>{format(shown)}</>;
}

/** Soft aurora band across the top of every page. */
export function Aurora() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-72 overflow-hidden">
      <div className="suish-aurora absolute -top-24 -left-1/4 h-64 w-[150%] opacity-50 blur-3xl" />
    </div>
  );
}
