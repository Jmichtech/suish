import { YetiMark } from "../../components/YetiMark";
import { TradeTabs } from "../../components/TradeTabs";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNetwork } from "../../wallet/network";
import { AftermathPerps } from "./AftermathPerps";
import { DeepBookMargin } from "./DeepBookMargin";

const AskYeti = lazy(() => import("../yeti/AskYeti").then((m) => ({ default: m.AskYeti })));

function useWide() {
  const q = "(min-width: 1280px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/** Trade tab: perpetuals on Aftermath, margin trading on DeepBook. */
export function PerpsView({ goTo }: { goTo: (t: string) => void }) {
  const { network } = useNetwork();
  const [mode, setMode] = useState<"perps" | "margin">("perps");
  const wide = useWide();
  // Closed by default; on desktop it slides out over the order panel when you ask for it.
  const [yetiOpen, setYetiOpen] = useState(() => localStorage.getItem("suish.tradeYetiPanel") === "1");
  const [drawer, setDrawer] = useState(false);
  const screen = useRef("");
  const toggleSide = (v: boolean) => {
    localStorage.setItem("suish.tradeYetiPanel", v ? "1" : "0");
    setYetiOpen(v);
  };
  // Phone: open the drawer and lift the chart into the space above it.
  const openDrawer = () => {
    setDrawer(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById("perps-chart");
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 72, behavior: "smooth" });
      }),
    );
  };
  const context = () => (mode === "perps" ? screen.current : "Trade screen, DeepBook margin tab.");

  if (network !== "mainnet") {
    return (
      <>
        <TradeTabs active="perps" goTo={goTo} />
        <p className="rounded-3xl bg-card/60 p-6 text-center text-sm text-muted-foreground border border-white/10">Trading runs on Sui mainnet. Switch networks in Settings.</p>
      </>
    );
  }

  return (
    <div className="space-y-4">
      <TradeTabs active="perps" goTo={goTo} />
      <div className="!mt-0 flex items-center justify-between">
        <div className="flex gap-1 rounded-full bg-card/80 p-1 border border-white/10">
          {(["perps", "margin"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${mode === m ? "bg-accent text-foreground" : "text-muted-foreground"}`}>
              {m === "perps" ? "Perps" : "Margin"}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">{mode === "perps" ? "Powered by Aftermath" : "Powered by DeepBook"}</span>
      </div>

      {mode === "perps" ? (
        <AftermathPerps screenRef={screen} desk={wide} />
      ) : (
        <div className="mx-auto max-w-xl">
          <DeepBookMargin />
        </div>
      )}

      <p className="text-center text-xs text-muted-foreground">Leverage is risky — you can lose your whole margin. Trade small.</p>
      {/* Room for the sticky Long / Short bar */}
      {mode === "perps" && <div className="h-20 xl:hidden" />}

      {/* Room so the chart can scroll up above the phone drawer */}
      {!wide && drawer && <div className="h-[44dvh]" />}

      {/* Ask Yeti beside the chart: a side panel on wide screens, a drawer on phones.
          Portalled to <body> so no ancestor stacking context can bury it under the nav. */}
      {createPortal(
        <>
          {wide && yetiOpen ? (
            <aside className="fixed top-20 right-6 bottom-6 z-40 flex w-[400px] flex-col rounded-3xl border border-white/10 bg-card/95 p-4 shadow-2xl backdrop-blur-md">
              <Suspense fallback={null}>
                <AskYeti variant="panel" goTo={goTo} extraContext={context} onClose={() => toggleSide(false)} />
              </Suspense>
            </aside>
          ) : (
            !drawer && (
              <button
                onClick={() => (wide ? toggleSide(true) : openDrawer())}
                className="fixed right-4 bottom-[calc(10.5rem+env(safe-area-inset-bottom))] z-30 lg:bottom-28 xl:bottom-6 flex items-center gap-2 rounded-full bg-primary py-2.5 pr-4 pl-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/30 xl:right-6"
                aria-label="Ask Yeti about this market"
              >
                <YetiMark size={24} /> Ask Yeti
              </button>
            )
          )}
          {!wide && drawer && (
            <div className="fixed inset-x-0 bottom-0 z-[60] mx-auto flex h-[44dvh] max-w-xl flex-col rounded-t-3xl border-t border-white/10 bg-card/95 px-4 pt-2 pb-[calc(0.6rem+env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,0.45)] backdrop-blur-md">
              <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40" />
              <Suspense fallback={null}>
                <AskYeti variant="panel" goTo={goTo} extraContext={context} onClose={() => setDrawer(false)} />
              </Suspense>
            </div>
          )}
        </>,
        document.body,
      )}
    </div>
  );
}
