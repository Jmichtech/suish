import { useEffect, useState } from "react";
import { ConnectButton } from "@mysten/dapp-kit-react/ui";
import { useCurrentAccount, useCurrentNetwork, useDAppKit } from "@mysten/dapp-kit-react";
import { ArrowLeftRight, CandlestickChart, Gamepad2, Home, LayoutGrid, MessageCircle, Sprout, Target, Zap, ShieldCheck, Snowflake } from "lucide-react";
import { Logo } from "./components/Logo";
import { HomeView } from "./features/HomeView";
import { ComingSoon } from "./features/ComingSoon";

export type Tab = "home" | "swap" | "trade" | "earn" | "more";

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home /> },
  { id: "swap", label: "Swap", icon: <ArrowLeftRight /> },
  { id: "trade", label: "Trade", icon: <CandlestickChart /> },
  { id: "earn", label: "Earn", icon: <Sprout /> },
  { id: "more", label: "More", icon: <LayoutGrid /> },
];

function readTab(): Tab {
  const t = window.location.hash.replace("#", "") as Tab;
  return TABS.some((x) => x.id === t) ? t : "home";
}

function NetworkPill() {
  const network = useCurrentNetwork();
  const dAppKit = useDAppKit();
  return (
    <select
      value={network}
      onChange={(e) => dAppKit.switchNetwork(e.target.value as typeof network)}
      className="rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground outline-none"
      aria-label="Network"
    >
      <option value="mainnet">Mainnet</option>
      <option value="testnet">Testnet</option>
    </select>
  );
}

function Landing() {
  return (
    <div className="flex flex-col items-center py-12 text-center">
      <Snowflake className="mb-6 h-14 w-14 text-primary" />
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        Swish your <span className="text-primary">Sui</span>.
      </h1>
      <p className="mt-4 max-w-sm text-muted-foreground">
        One app for everything on Sui: hold, send, swap, trade perps, earn and play — built for the Lofi Flurry.
      </p>
      <div className="mt-8">
        <ConnectButton />
      </div>
      <div className="mt-12 grid w-full max-w-md grid-cols-3 gap-3 text-xs text-muted-foreground">
        <Feature icon={<Zap />} label="Best-price swaps" />
        <Feature icon={<CandlestickChart />} label="Perps trading" />
        <Feature icon={<ShieldCheck />} label="Self-custody" />
      </div>
      <p className="mt-10 text-xs text-muted-foreground">No wallet yet? Get Slush and sign in with Google — then connect it here.</p>
    </div>
  );
}

function Feature({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border bg-card/50 p-3 [&_svg]:h-5 [&_svg]:w-5 [&_svg]:text-primary">
      {icon}
      {label}
    </div>
  );
}

function MoreView() {
  return (
    <div className="space-y-3">
      <ComingSoon icon={<MessageCircle />} title="Ask Yeti" blurb="Tell Suish what you want in plain words — it builds the transaction and explains it before you sign." />
      <ComingSoon icon={<Target />} title="Yeti Predicts" blurb="Call where SUI goes next with DeepBook Predict markets." />
      <ComingSoon icon={<Gamepad2 />} title="Lofi Run" blurb="A quick Lofi mini-game with on-chain high scores." />
    </div>
  );
}

function App() {
  const account = useCurrentAccount();
  const [tab, setTab] = useState<Tab>(readTab);

  useEffect(() => {
    const onHash = () => setTab(readTab());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const goTo = (t: Tab) => {
    window.location.hash = t;
    setTab(t);
  };

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-2 px-4">
          <Logo />
          <div className="flex items-center gap-2">
            <NetworkPill />
            {account && <ConnectButton />}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-6">
        {!account ? (
          <Landing />
        ) : tab === "home" ? (
          <HomeView goTo={goTo} />
        ) : tab === "swap" ? (
          <ComingSoon icon={<ArrowLeftRight />} title="Swap" blurb="Best-price swaps across every Sui DEX, plus limit orders and DCA." />
        ) : tab === "trade" ? (
          <ComingSoon icon={<CandlestickChart />} title="Perps" blurb="Long or short SUI, BTC, ETH and more with leverage, powered by Bluefin." />
        ) : tab === "earn" ? (
          <ComingSoon icon={<Sprout />} title="Earn" blurb="Stake SUI or go liquid with afSUI and haSUI — earn while you hold." />
        ) : (
          <MoreView />
        )}
      </main>

      {account && (
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 backdrop-blur">
          <div className="mx-auto grid max-w-xl grid-cols-5">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => goTo(t.id)}
                className={`flex flex-col items-center gap-1 py-2.5 text-[11px] [&_svg]:h-5 [&_svg]:w-5 ${
                  tab === t.id ? "text-primary" : "text-muted-foreground"
                }`}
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
