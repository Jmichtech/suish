import { ReceiptHost } from "./features/receipt/Receipt";
import { YetiMark, type YetiBadge } from "./components/YetiMark";
import { Suspense, lazy, useEffect, useState } from "react";
import { ArrowLeftRight, CandlestickChart, ChevronRight, Compass, Home, Lock, Settings, Sprout } from "lucide-react";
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

export type Tab = "home" | "swap" | "trade" | "earn" | "more" | "settings" | "yeti" | "predict" | "game" | "tokens";

const NAV: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home /> },
  { id: "swap", label: "Swap", icon: <ArrowLeftRight /> },
  { id: "trade", label: "Trade", icon: <CandlestickChart /> },
  { id: "earn", label: "Earn", icon: <Sprout /> },
  { id: "more", label: "Explore", icon: <Compass /> },
];

function readTab(): Tab {
  const t = window.location.hash.replace("#", "").split("?")[0] as Tab;
  return [...NAV.map((n) => n.id), "settings", "yeti", "predict", "game", "tokens"].includes(t) ? t : "home";
}

const MORE: { id: Tab; title: string; text: string; badge: YetiBadge }[] = [
  { id: "yeti", title: "Ask Yeti", text: "AI assistant for your wallet: balances, prices, swaps and sends you sign.", badge: "chat" },
  { id: "predict", title: "Yeti Predictions", text: "Call BTC up or down for the next few minutes. Settled by DeepBook.", badge: "predict" },
  { id: "game", title: "Lofi Run", text: "Weekly sled race. Verified scores, ghost races, prizes.", badge: "game" },
];

function MoreView({ goTo }: { goTo: (t: Tab) => void }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Explore</h1>
      <div className="overflow-hidden rounded-3xl bg-card/70">
        {MORE.map((m) => (
          <button key={m.id} onClick={() => goTo(m.id)} className="flex w-full items-center gap-4 px-4 py-4 text-left hover:bg-accent/40">
            <YetiMark size={52} badge={m.badge} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{m.title}</span>
              <span className="block text-sm text-muted-foreground">{m.text}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    </div>
  );
}

function HeaderIcon({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-10 w-10 items-center justify-center rounded-full [&_svg]:h-5 [&_svg]:w-5 ${active ? "bg-primary/15 text-primary" : "bg-card/80 text-muted-foreground hover:text-foreground"}`}
    >
      {children}
    </button>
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
    window.scrollTo(0, 0);
  };

  const unlocked = wallet.status === "unlocked";

  return (
    <div className="min-h-screen pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <Snowfall />
      <header className="sticky top-0 z-40 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-2 px-4">
          {unlocked ? (
            <AccountSwitcher onOpenSettings={() => goTo("settings")} />
          ) : (
            <button onClick={() => goTo("home")}>
              <Logo />
            </button>
          )}
          {unlocked && (
            <div className="flex items-center gap-1">
              {network !== "mainnet" && <span className="mr-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300 uppercase">{network}</span>}
              <button
                onClick={() => goTo("yeti")}
                aria-label="Ask Yeti"
                title="Ask Yeti"
                className={`flex h-10 w-10 items-center justify-center rounded-full ${tab === "yeti" ? "bg-primary/15" : "bg-card/80"}`}
              >
                <YetiMark size={30} badge="chat" />
              </button>
              <HeaderIcon label="Settings" active={tab === "settings"} onClick={() => goTo("settings")}>
                <Settings />
              </HeaderIcon>
              <HeaderIcon label="Lock" onClick={wallet.lock}>
                <Lock />
              </HeaderIcon>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl overflow-x-clip px-4 pt-2 pb-6">
        {wallet.status === "empty" ? (
          <Onboarding />
        ) : wallet.status === "locked" ? (
          <UnlockScreen />
        ) : tab === "home" ? (
          <HomeView key="home" goTo={goTo} />
        ) : tab === "tokens" ? (
          <HomeView key="tokens" goTo={goTo} page="tokens" />
        ) : tab === "swap" ? (
          <SwapView goTo={goTo} />
        ) : tab === "trade" ? (
          <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-card/60" />}>
            <PerpsView goTo={goTo} />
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
        <nav className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.6rem+env(safe-area-inset-bottom))]">
          {/* Floating pill bar, like Jupiter's */}
          <div className="mx-auto grid h-[4.25rem] max-w-md grid-cols-5 items-center gap-1 rounded-full bg-[oklch(0.2_0.03_255/0.88)] px-1.5 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.7)] ring-1 ring-white/10 backdrop-blur-xl">
            {NAV.map((t) => {
              const on = tab === t.id || (t.id === "more" && ["predict", "game"].includes(tab)) || (t.id === "home" && tab === "tokens");
              return (
                <button
                  key={t.id}
                  onClick={() => goTo(t.id)}
                  aria-label={t.label}
                  aria-current={on ? "page" : undefined}
                  className={`flex h-[3.4rem] flex-col items-center justify-center gap-0.5 rounded-full transition-all duration-200 [&_svg]:h-[22px] [&_svg]:w-[22px] ${
                    on ? "bg-white/[0.12] text-foreground shadow-inner ring-1 ring-white/10" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className={on ? "text-primary" : ""}>{t.icon}</span>
                  <span className="text-[11px] leading-none font-semibold">{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
      {unlocked && <ReceiptHost />}
    </div>
  );
}

export default App;
