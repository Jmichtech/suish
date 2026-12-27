/**
 * Lofi Run's page in the wallet: an app listing (like an app store page). Play opens the game
 * as a full-screen app (LofiRunApp). The open state lives in the URL (#game?play=home) so the
 * phone's back button closes the game and returns to the wallet.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Crown, Ghost, Globe2, Medal, Palette, Play, ShieldCheck, Snowflake, Trophy, Waves } from "lucide-react";
import { YetiMark } from "../../components/YetiMark";
import { useWallet } from "../../wallet/WalletProvider";
import { shortAddress } from "../../lib/format";
import { MAPS, ZONE_METERS } from "./maps";
import { flakeBalance, loadStats } from "./stats";
import { WorldArt, useBoard } from "./LofiRunParts";
import { LofiRunApp, type AppScreen } from "./LofiRunApp";

const SCREENS: AppScreen[] = ["home", "worlds", "board", "shop", "settings"];

function readPlay(): AppScreen | null {
  const q = window.location.hash.split("?")[1] ?? "";
  const v = new URLSearchParams(q).get("play");
  if (v === null) return null;
  return SCREENS.includes(v as AppScreen) ? (v as AppScreen) : "home";
}

export function LofiRun({ goTo }: { goTo: (t: string) => void }) {
  const wallet = useWallet();
  const addr = wallet.active?.address ?? "guest";
  const [playing, setPlaying] = useState<AppScreen | null>(readPlay);
  const openedHere = useRef(false);
  const [stats, setStats] = useState(() => loadStats(addr));
  const board = useBoard(wallet.active?.address);

  useEffect(() => {
    const onHash = () => setPlaying(readPlay());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Refresh stats when coming back from the game
  useEffect(() => {
    if (!playing) setStats(loadStats(addr));
  }, [playing, addr]);

  const open = (screen: AppScreen = "home") => {
    openedHere.current = true;
    window.location.hash = `game?play=${screen}`;
  };
  const exit = () => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else window.location.hash = "game";
  };
  const openWorld = (id: string) => {
    try {
      localStorage.setItem("suish.gameMap", id);
    } catch {
      /* ignore */
    }
    open("home");
  };

  const heroWorld = (() => {
    try {
      const id = localStorage.getItem("suish.gameMap");
      return MAPS.some((m) => m.id === id) ? id! : MAPS[0].id;
    } catch {
      return MAPS[0].id;
    }
  })();
  const top = board.data?.top.slice(0, 5) ?? [];
  const myRank = board.data?.mine?.rank;

  return (
    <div className="space-y-5">
      {/* Hero: a real frame from the selected world */}
      <section className="overflow-hidden rounded-3xl border bg-card shadow-xl">
        <div className="relative aspect-[5/2] overflow-hidden">
          <img src={`/game/worlds/${heroWorld}.webp`} alt="" draggable={false} className="lofi-kenburns h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-card to-transparent" />
        </div>
        <div className="relative z-10 flex flex-wrap items-end gap-4 p-4 pt-0 sm:p-6 sm:pt-0">
          <div className="relative -mt-9 rounded-[22px] bg-card p-1 shadow-2xl">
            <YetiMark size={68} badge="game" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">Game · in Suish</p>
            <h1 className="text-3xl font-black italic leading-none tracking-tight sm:text-4xl">LOFI RUN</h1>
            <p className="mt-1 text-sm text-muted-foreground">Sled through 7 worlds. Same course for everyone each week.</p>
          </div>
          <button
            onClick={() => open()}
            className="suish-shine flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-8 py-3.5 text-lg font-black text-primary-foreground shadow-lg transition hover:scale-[1.02] active:scale-[0.98] sm:w-auto"
          >
            <Play className="h-5 w-5 fill-current" /> PLAY
          </button>
        </div>
      </section>

      {/* Your stats */}
      <section className="grid grid-cols-4 divide-x rounded-2xl border bg-card/60 py-3 text-center">
        <Fact label="Your best" value={stats.best.toLocaleString()} icon={<Trophy className="h-3.5 w-3.5 text-amber-300" />} />
        <Fact label="This week" value={myRank ? `#${myRank}` : "—"} icon={<Crown className="h-3.5 w-3.5 text-amber-300" />} />
        <Fact label="Runs" value={stats.games.toLocaleString()} icon={<Play className="h-3.5 w-3.5 text-emerald-300" />} />
        <Fact label="Flakes" value={flakeBalance(stats).toLocaleString()} icon={<Snowflake className="h-3.5 w-3.5 text-sky-300" />} />
      </section>

      {board.data?.prize && (
        <p className="flex items-center gap-2 rounded-2xl border border-border bg-accent px-4 py-3 text-sm text-amber-300">
          <Trophy className="h-4 w-4 shrink-0 text-amber-300" /> {board.data.prize}
        </p>
      )}

      {/* Worlds, like app screenshots */}
      <section>
        <div className="mb-2 flex items-end justify-between">
          <h2 className="text-base font-bold">7 worlds · 21 zones</h2>
          <button onClick={() => open("worlds")} className="flex items-center text-xs font-semibold text-primary">
            All worlds <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:none]">
          {MAPS.map((m) => (
            <button key={m.id} onClick={() => openWorld(m.id)} className="group w-36 shrink-0 snap-start text-left sm:w-40">
              <div className="overflow-hidden rounded-2xl border shadow-md transition group-hover:-translate-y-1 group-hover:shadow-xl">
                <WorldArt m={m} />
              </div>
              <p className="mt-1.5 text-sm font-semibold">
                {m.icon} {m.name}
              </p>
              <p className="line-clamp-1 text-[11px] text-muted-foreground">{m.zones.map((z) => z.name).join(" › ")}</p>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* About */}
        <section className="space-y-3">
          <h2 className="text-base font-bold">About</h2>
          <p className="text-sm text-muted-foreground">
            Lofi the Yeti sleds through snowy peaks, glaciers, crystal caves, neon streets and the moon. Jump the rocks, grab SUI coins and chase the rare golden $LOFI coin. The world changes every{" "}
            {ZONE_METERS.toLocaleString()} m.
          </p>
          <ul className="grid grid-cols-2 gap-2">
            <Feature icon={<Globe2 className="h-4 w-4" />} title="7 worlds" sub="3 zones each, in 3D" />
            <Feature icon={<ShieldCheck className="h-4 w-4" />} title="Verified scores" sub="Replayed on the server" />
            <Feature icon={<Ghost className="h-4 w-4" />} title="Ghost races" sub="Race this week's #1" />
            <Feature icon={<Waves className="h-4 w-4" />} title="Walrus records" sub="#1 runs stored on Walrus" />
            <Feature icon={<Palette className="h-4 w-4" />} title="Snow Shop" sub="Wallet themes for flakes" />
            <Feature icon={<Trophy className="h-4 w-4" />} title="Weekly prizes" sub="Top 3 win LOFI" />
          </ul>
        </section>

        {/* Leaderboard preview */}
        <section className="space-y-3">
          <div className="flex items-end justify-between">
            <h2 className="text-base font-bold">Top this week</h2>
            <button onClick={() => open("board")} className="flex items-center text-xs font-semibold text-primary">
              Full leaderboard <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {board.isPending ? (
            <div className="h-48 animate-pulse rounded-2xl bg-card/60" />
          ) : !top.length ? (
            <p className="rounded-2xl border bg-card/60 p-6 text-center text-sm text-muted-foreground">No scores yet this week. Be the first!</p>
          ) : (
            <ol className="divide-y overflow-hidden rounded-2xl border bg-card/60">
              {top.map((r, i) => {
                const me = r.address === wallet.active?.address;
                return (
                  <li key={r.address} className={`flex items-center gap-3 px-4 py-3 text-sm ${me ? "bg-accent" : ""}`}>
                    <span className={`w-6 text-center font-semibold ${i === 0 ? "text-amber-300" : i === 1 ? "text-slate-300" : i === 2 ? "text-orange-300" : "text-muted-foreground"}`}>
                      {i < 3 ? <Medal className="mx-auto h-4 w-4" /> : i + 1}
                    </span>
                    <span className="flex-1 font-mono text-xs">{me ? "You" : shortAddress(r.address)}</span>
                    {r.onWalrus && <span title="Record run stored on Walrus">🦭</span>}
                    <span className="font-semibold tabular-nums">{r.score.toLocaleString()}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      <p className="pb-2 text-center text-[11px] text-muted-foreground">Scores are signed by your wallet and replayed by the server. Snowflakes are just for fun and have no money value.</p>

      {/* Portal to <body>: the page's enter animation would otherwise trap a fixed overlay inside it */}
      {playing && createPortal(<LofiRunApp key={addr} goTo={goTo} onExit={exit} initialScreen={playing} />, document.body)}
    </div>
  );
}

function Fact({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="px-1">
      <p className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {icon} <span className="truncate">{label}</span>
      </p>
      <p className="mt-0.5 text-lg font-black tabular-nums">{value}</p>
    </div>
  );
}

function Feature({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <li className="flex items-start gap-2.5 rounded-2xl border bg-card/60 p-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent text-primary">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-[11px] text-muted-foreground">{sub}</span>
      </span>
    </li>
  );
}
