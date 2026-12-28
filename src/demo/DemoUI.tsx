import { useEffect, useState } from "react";
import { FlaskConical, X } from "lucide-react";
import { exitDemo, onDemoNotice } from "./demo";

/** Always-visible label in the header. Tap to leave the demo. */
export function DemoBadge() {
  const [ask, setAsk] = useState(false);
  return (
    <span className="relative">
      <button
        onClick={() => setAsk((v) => !v)}
        className="mr-1 flex items-center gap-1 rounded-full bg-amber-300 px-2.5 py-1 text-[11px] font-bold tracking-wide text-black uppercase"
        aria-label="Demo mode"
      >
        <FlaskConical className="h-3.5 w-3.5" /> Demo
      </button>
      {ask && (
        <span className="absolute top-full right-0 z-50 mt-2 block w-64 rounded-2xl border bg-card p-3 text-left text-xs shadow-xl">
          <span className="block font-semibold">You're in demo mode</span>
          <span className="mt-1 block text-muted-foreground">Sample wallet, sample money. Prices and markets are live. Nothing is ever signed or sent.</span>
          <button onClick={exitDemo} className="mt-3 w-full rounded-full bg-primary py-2 text-sm font-semibold text-primary-foreground">
            Exit demo
          </button>
        </span>
      )}
    </span>
  );
}

/** Shows "Demo: nothing was signed" after the user signs in demo mode. */
export function DemoNoticeHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => onDemoNotice((m) => setMsg(m)), []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 5000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[140] flex justify-center px-4 lg:bottom-8">
      <div role="status" className="flex max-w-md items-start gap-3 rounded-2xl bg-amber-300 px-4 py-3 text-sm font-medium text-black shadow-2xl">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="flex-1">{msg}</span>
        <button onClick={() => setMsg(null)} aria-label="Dismiss">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
