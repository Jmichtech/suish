import { Aurora, YetiLoader } from "./components/Personality";
import { AgentRequestsBell } from "./features/agent/RequestsBell";
import { usesConnect } from "./features/agent/api";
import { ReceiptHost } from "./features/receipt/Receipt";
import { TxReviewHost } from "./features/review/TxReview";
import { DemoBadge, DemoNoticeHost } from "./demo/DemoUI";
import { isDemo } from "./demo/demo";
import { YetiFeatureIcon, YetiMark, type YetiBadge } from "./components/YetiMark";
import { Suspense, lazy, useEffect, useState } from "react";
import { ArrowLeftRight, CandlestickChart, ChevronRight, Compass, Home, Lock, Settings, Sprout } from "lucide-react";
import { Logo } from "./components/Logo";
import { Snowfall } from "./components/Snowfall";
import { HomeView } from "./features/HomeView";
import { SwapView } from "./features/swap/SwapView";
import { EarnView } from "./features/earn/EarnView";

// Heavy views load only when opened.
const LofiRunGame = lazy(() => import("./features/game/LofiRun").then((m) => ({ default: m.LofiRun })));
const YetiConnect = lazy(() => import("./features/agent/YetiConnect").then((m) => ({ default: m.YetiConnect })));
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

export type Tab = "home" | "swap" | "trade" | "earn" | "more" | "settings" | "yeti" | "predict" | "game" | "tokens" | "connect";

const NAV: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home /> },
  { id: "swap", label: "Swap", icon: <ArrowLeftRight /> },
  { id: "trade", label: "Trade", icon: <CandlestickChart /> },
  { id: "earn", label: "Earn", icon: <Sprout /> },
  { id: "more", label: "Explore", icon: <Compass /> },
];

/** Page width: phones stay a single column; laptops get room (Home becomes a two-column dashboard). */
function widthFor(tab: Tab, unlocked: boolean) {
  if (!unlocked) return "max-w-xl";
  if (tab === "home") return "max-w-xl lg:max-w-3xl xl:max-w-6xl";
  if (tab === "trade") return "max-w-xl xl:max-w-6xl";
  if (tab === "yeti") return "max-w-xl lg:max-w-none";
  if (tab === "game") return "max-w-xl lg:max-w-5xl xl:max-w-6xl";
  if (tab === "predict") return "max-w-xl lg:max-w-5xl";
  return "max-w-xl lg:max-w-2xl";
}

const SIDE_EXTRA: { id: Tab; label: string; badge: YetiBadge }[] = [
  { id: "yeti", label: "Ask Yeti", badge: "chat" },
  { id: "predict", label: "Yeti Predictions", badge: "predict" },
  { id: "game", label: "Lofi Run", badge: "game" },
  { id: "connect", label: "Yeti Connect", badge: "connect" },
];

/** Laptop navigation: a fixed sidebar with labels, replacing the phone's bottom bar. */
function Sidebar({ tab, goTo }: { tab: Tab; goTo: (t: Tab) => void }) {
  const item = (on: boolean) =>
    `flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] font-semibold transition ${on ? "bg-white/[0.08] text-foreground ring-1 ring-white/10" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"}`;
  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-64 flex-col border-r border-white/5 bg-[oklch(0.16_0.03_258/0.92)] px-4 py-5 backdrop-blur-xl lg:flex">
      <button onClick={() => goTo("home")} className="mb-7 flex items-center gap-2.5 px-2">
        <img src="/brand/suish-coin.svg" width={38} height={38} alt="" className="drop-shadow-[0_6px_18px_rgba(56,189,248,0.35)]" />
        <span className="text-left">
          <span className="block text-xl leading-none font-extrabold">Suish</span>
          <span className="text-[11px] text-muted-foreground">Swish your Sui</span>
        </span>
      </button>
      <nav className="space-y-1">
        {NAV.filter((n) => n.id !== "more").map((t) => {
          const on = tab === t.id || (t.id === "home" && tab === "tokens");
          return (
            <button key={t.id} onClick={() => goTo(t.id)} className={item(on)}>
              <span className={`[&_svg]:h-5 [&_svg]:w-5 ${on ? "text-primary" : ""}`}>{t.icon}</span>
              {t.label}
            </button>
          );
        })}
      </nav>
      <p className="mt-6 mb-2 px-3 text-[11px] font-bold tracking-wider text-muted-foreground/70 uppercase">Yeti</p>
      <nav className="space-y-1">
        {SIDE_EXTRA.map((t) => (
          <button key={t.id} onClick={() => goTo(t.id)} className={item(tab === t.id)}>
            {t.badge === "chat" ? <YetiMark size={24} badge="chat" /> : <YetiFeatureIcon badge={t.badge} />}
            {t.label}
          </button>
        ))}
      </nav>
      <div className="mt-auto space-y-1">
        <button onClick={() => goTo("settings")} className={item(tab === "settings")}>
          <Settings className="h-5 w-5" /> Settings
        </button>
        <div className="mt-3 rounded-2xl bg-gradient-to-br from-sky-500/15 to-indigo-500/10 p-3 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">Built for CLAY Hackathon III</p>
          <p className="mt-0.5">Self-custody · Sui mainnet</p>
        </div>
      </div>
    </aside>
  );
}

function readTab(): Tab {
  const t = window.location.hash.replace("#", "").split("?")[0] as Tab;
  return [...NAV.map((n) => n.id), "settings", "yeti", "predict", "game", "tokens", "connect"].includes(t) ? t : "home";
}

const MORE: { id: Tab; title: string; text: string; badge: YetiBadge }[] = [
  { id: "yeti", title: "Ask Yeti", text: "AI assistant for your wallet: balances, prices, swaps and sends you sign.", badge: "chat" },
  { id: "predict", title: "Yeti Predictions", text: "Call BTC up or down for the next few minutes. Settled by DeepBook.", badge: "predict" },
  { id: "connect", title: "Yeti Connect", text: "Let any AI agent ask your wallet to trade, within your limits. You sign everything.", badge: "connect" },
  { id: "game", title: "Lofi Run", text: "Weekly sled race. Verified scores, ghost races, prizes.", badge: "game" },
];

function MoreView({ goTo }: { goTo: (t: Tab) => void }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Explore</h1>
      <div className="overflow-hidden rounded-3xl bg-card/70">
        {MORE.map((m) => (
          <button key={m.id} onClick={() => goTo(m.id)} className="flex w-full items-center gap-4 px-4 py-4 text-left hover:bg-accent/40">
            {m.badge === "chat" ? (
              <YetiMark size={52} badge="chat" />
            ) : (
              <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full bg-accent">
                <YetiFeatureIcon badge={m.badge} className="h-6 w-6" />
              </span>
            )}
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
      className={`flex h-10 w-10 items-center justify-center rounded-full [&_svg]:h-5 [&_svg]:w-5 ${active ? "bg-accent text-primary" : "bg-card/80 text-muted-foreground hover:text-foreground"}`}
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
    <div className={`min-h-screen pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-10 ${unlocked ? "lg:pl-64" : ""}`}>
      <Aurora />
      <Snowfall />
      {unlocked && <Sidebar tab={tab} goTo={goTo} />}
      <header className="sticky top-0 z-40 bg-background/85 backdrop-blur-md lg:bg-background/70">
        <div className={`mx-auto flex h-16 items-center justify-between gap-2 px-4 ${widthFor(tab, unlocked)}`}>
          {unlocked ? (
            <AccountSwitcher onOpenSettings={() => goTo("settings")} />
          ) : (
            <button onClick={() => goTo("home")}>
              <Logo />
            </button>
          )}
          {unlocked && (
            <div className="flex items-center gap-1">
              {isDemo() && <DemoBadge />}
              {network !== "mainnet" && <span className="mr-1 rounded-full bg-accent px-2 py-0.5 text-[10px] text-amber-300 uppercase">{network}</span>}
              <button
                onClick={() => goTo("yeti")}
                aria-label="Ask Yeti"
                title="Ask Yeti"
                className={`flex h-10 w-10 items-center justify-center rounded-full ${tab === "yeti" ? "bg-accent" : "bg-card/80"}`}
              >
                <YetiMark size={30} badge="chat" />
              </button>
              {wallet.active && network === "mainnet" && <AgentRequestsBell enabled={usesConnect(wallet.active.address)} onOpen={() => goTo("connect")} />}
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

      <main key={tab} className={`suish-page mx-auto overflow-x-clip px-4 pt-2 pb-6 ${widthFor(tab, unlocked)}`}>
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
          <Suspense fallback={<YetiLoader />}>
            <PerpsView goTo={goTo} />
          </Suspense>
        ) : tab === "earn" ? (
          <EarnView />
        ) : tab === "settings" ? (
          <SettingsView goTo={goTo} />
        ) : tab === "game" ? (
          <Suspense fallback={<YetiLoader />}>
            <LofiRunGame goTo={goTo} />
          </Suspense>
        ) : tab === "predict" ? (
          <Suspense fallback={<YetiLoader />}>
            <YetiPredicts goTo={goTo} />
          </Suspense>
        ) : tab === "connect" ? (
          <Suspense fallback={<YetiLoader />}>
            <YetiConnect />
          </Suspense>
        ) : tab === "yeti" ? (
          <Suspense fallback={<YetiLoader />}>
            <AskYeti goTo={goTo} />
          </Suspense>
        ) : (
          <MoreView goTo={goTo} />
        )}
      </main>

      {unlocked && (
        <nav className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.6rem+env(safe-area-inset-bottom))] lg:hidden">
          {/* Floating pill bar, like Jupiter's */}
          <div className="mx-auto grid h-[4.25rem] max-w-md grid-cols-5 items-center gap-1 rounded-full bg-[oklch(0.2_0.03_255/0.88)] px-1.5 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.7)] ring-1 ring-white/10 backdrop-blur-xl">
            {NAV.map((t) => {
              const on = tab === t.id || (t.id === "more" && ["predict", "game", "connect"].includes(tab)) || (t.id === "home" && tab === "tokens");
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
      {unlocked && <TxReviewHost />}
      {isDemo() && <DemoNoticeHost />}
    </div>
  );
}

export default App;
