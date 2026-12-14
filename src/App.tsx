import { Suspense, lazy, useEffect, useState } from "react";
import { ArrowLeftRight, CandlestickChart, Gamepad2, Home, LayoutGrid, Lock, MessageCircle, Settings, Sprout, Target } from "lucide-react";
import { Logo } from "./components/Logo";
import { Snowfall } from "./components/Snowfall";
import { HomeView } from "./features/HomeView";
import { SwapView } from "./features/swap/SwapView";
import { EarnView } from "./features/earn/EarnView";

// Heavy views load only when opened.
const LofiRunGame = lazy(() => import("./features/game/LofiRun").then((m) => ({ default: m.LofiRun })));
const YetiPredicts = lazy(() => import("./features/predict/YetiPredicts").then((m) => ({ default: m.YetiPredicts })));
const AskYeti = lazy(() => import("./features/yeti/AskYeti").then((m) => ({ default: m.AskYeti })));
const PerpsView = lazy(() => import("./features/perps/PerpsView").then((m) => ({ default: m.PerpsView })));
import { useWallet } from "./wallet/WalletProvider";
import { useNetwork } from "./wallet/network";
import { Onboarding } from "./wallet/ui/Onboarding";
import { UnlockScreen } from "./wallet/ui/UnlockScreen";
import { AccountSwitcher } from "./wallet/ui/AccountSwitcher";
import { SettingsView } from "./wallet/ui/SettingsView";
import { STATS_EVENT, applyTheme, loadStats } from "./features/game/stats";

export type Tab = "home" | "swap" | "trade" | "earn" | "more" | "settings" | "yeti" | "predict" | "game";

const NAV: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home /> },
  { id: "swap", label: "Swap", icon: <ArrowLeftRight /> },
  { id: "trade", label: "Trade", icon: <CandlestickChart /> },
  { id: "earn", label: "Earn", icon: <Sprout /> },
  { id: "more", label: "More", icon: <LayoutGrid /> },
];

function readTab(): Tab {
  const t = window.location.hash.replace("#", "").split("?")[0] as Tab;
  return [...NAV.map((n) => n.id), "settings", "yeti", "predict", "game"].includes(t) ? t : "home";
}

function MoreView({ goTo }: { goTo: (t: Tab) => void }) {
  return (
    <div className="space-y-3">
      <button onClick={() => goTo("yeti")} className="flex w-full items-center gap-4 rounded-2xl border border-primary/40 bg-gradient-to-r from-sky-500/15 to-indigo-500/10 p-5 text-left hover:border-primary">
        <div className="rounded-2xl bg-primary/15 p-3 text-primary">
          <MessageCircle className="h-7 w-7" />
        </div>
        <div className="flex-1">
          <h2 className="font-semibold">Ask Yeti</h2>
          <p className="text-sm text-muted-foreground">Your AI wallet assistant: balances, DeepBook prices, and swaps or sends set up for you to sign.</p>
        </div>
      </button>
      <button onClick={() => goTo("predict")} className="flex w-full items-center gap-4 rounded-2xl border border-primary/40 bg-gradient-to-r from-emerald-500/10 to-sky-500/10 p-5 text-left hover:border-primary">
        <div className="rounded-2xl bg-primary/15 p-3 text-primary">
          <Target className="h-7 w-7" />
        </div>
        <div className="flex-1">
          <h2 className="font-semibold">Yeti Predicts</h2>
          <p className="text-sm text-muted-foreground">Up or down on BTC in the next few minutes. Settled on-chain by DeepBook Predict.</p>
        </div>
      </button>
      <button onClick={() => goTo("game")} className="flex w-full items-center gap-4 rounded-2xl border border-primary/40 bg-gradient-to-r from-indigo-500/15 to-sky-500/10 p-5 text-left hover:border-primary">
        <div className="rounded-2xl bg-primary/15 p-3 text-primary">
          <Gamepad2 className="h-7 w-7" />
        </div>
        <div className="flex-1">
          <h2 className="font-semibold">Lofi Run</h2>
          <p className="text-sm text-muted-foreground">Sled down the slope, dodge rocks and trees, grab snowflakes. Beat your best.</p>
        </div>
      </button>
    </div>
  );
}

function App() {
  const wallet = useWallet();
  const { network } = useNetwork();
  const [tab, setTab] = useState<Tab>(readTab);

  // Snow Shop theme of the active account.
  const activeAddr = wallet.active?.address;
  useEffect(() => {
    const apply = () => applyTheme(loadStats(activeAddr ?? "guest").activeTheme);
    apply();
    window.addEventListener(STATS_EVENT, apply);
    return () => window.removeEventListener(STATS_EVENT, apply);
  }, [activeAddr]);

  useEffect(() => {
    const onHash = () => setTab(readTab());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Accepts a tab, optionally with params, e.g. "swap?from=…&to=…".
  const goTo = (t: Tab | string) => {
    window.location.hash = t;
    setTab(t.split("?")[0] as Tab);
  };

  const unlocked = wallet.status === "unlocked";

  return (
    <div className="min-h-screen pb-[calc(7rem+env(safe-area-inset-bottom))]">
      <Snowfall />
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-2 px-4">
          <button onClick={() => goTo("home")}>
            <Logo />
          </button>
          {unlocked && (
            <div className="flex items-center gap-1.5">
              {network !== "mainnet" && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300 uppercase">{network}</span>}
              <AccountSwitcher onOpenSettings={() => goTo("settings")} />
              <button onClick={() => goTo("settings")} className="rounded-full p-2 text-muted-foreground hover:bg-accent" aria-label="Settings">
                <Settings className="h-5 w-5" />
              </button>
              <button onClick={wallet.lock} className="rounded-full p-2 text-muted-foreground hover:bg-accent" aria-label="Lock">
                <Lock className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-6">
        {wallet.status === "empty" ? (
          <Onboarding />
        ) : wallet.status === "locked" ? (
          <UnlockScreen />
        ) : tab === "home" ? (
          <HomeView goTo={goTo} />
        ) : tab === "swap" ? (
          <SwapView />
        ) : tab === "trade" ? (
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-card/60" />}>
            <PerpsView />
          </Suspense>
        ) : tab === "earn" ? (
          <EarnView />
        ) : tab === "settings" ? (
          <SettingsView goTo={goTo} />
        ) : tab === "game" ? (
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-card/60" />}>
            <LofiRunGame goTo={goTo} />
          </Suspense>
        ) : tab === "predict" ? (
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-card/60" />}>
            <YetiPredicts goTo={goTo} />
          </Suspense>
        ) : tab === "yeti" ? (
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-card/60" />}>
            <AskYeti goTo={goTo} />
          </Suspense>
        ) : (
          <MoreView goTo={goTo} />
        )}
      </main>

      {unlocked && (
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 backdrop-blur">
          <div className="mx-auto grid max-w-xl grid-cols-5 pb-[env(safe-area-inset-bottom)]">
            {NAV.map((t) => (
              <button
                key={t.id}
                onClick={() => goTo(t.id)}
                className={`flex flex-col items-center gap-1 py-2.5 text-[11px] [&_svg]:h-5 [&_svg]:w-5 ${tab === t.id ? "text-primary" : "text-muted-foreground"}`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

export default App;
