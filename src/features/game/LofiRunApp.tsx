/**
 * Lofi Run as a full-screen app inside the wallet: its own home screen, worlds, leaderboard,
 * shop and settings, then the run itself with pause and a results screen. Exit returns to the wallet.
 */
import { isDemo } from "../../demo/demo";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Box, Crown, Ghost, Globe2, Home, Palette, Pause, Play, RotateCcw, Settings2, Share2, Snowflake, Square, Trophy, X } from "lucide-react";
import { YetiMark } from "../../components/YetiMark";
import { useWallet } from "../../wallet/WalletProvider";
import { SUI_TYPE } from "../../hooks/usePortfolio";
import { LOFI_TYPE } from "../../lib/tokens";
import { api } from "../../lib/api";
import { WalrusWriter } from "../../components/WalrusWriter";
import { ShareSheet } from "../../components/ShareSheet";
import { swapLink } from "../HomeView";
import { LofiRun as Engine, type GameState } from "./engine";
import { validReplay, type Replay } from "./sim";
import { MAPS, ZONE_METERS, hex as hexColor, mapById } from "./maps";
import { flakeBalance, loadStats, saveStats, type GameStats } from "./stats";
import { HowRow, Leaderboard, SnowShop, WorldArt, hasWebGL, useBoard } from "./LofiRunParts";

export type AppScreen = "home" | "worlds" | "board" | "shop" | "settings";

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
/** Must match server/game.ts. */
async function replayHash(r: Replay) {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.week}|${r.steps}|${r.presses.join(",")}`))).slice(0, 32);
}
const scoreMessage = (score: number, flakes: number, steps: number, hash: string, token: string) => `Lofi Run score ${score} flakes ${flakes} steps ${steps} replay ${hash} session ${token}`;
const walrusMessage = (blobId: string, week: string) => `Lofi Run record replay on Walrus ${blobId} week ${week}`;

interface GhostInfo {
  week: string;
  address?: string;
  score?: number;
  replay: Replay | null;
  walrusBlob?: string | null;
  fromWalrus?: boolean;
}

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

export function LofiRunApp({ goTo, onExit, initialScreen = "home" }: { goTo: (t: string) => void; onExit: () => void; initialScreen?: AppScreen }) {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const addr = wallet.active?.address ?? "guest";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [screen, setScreen] = useState<AppScreen>(initialScreen);
  const [state, setState] = useState<GameState>("ready");
  const [paused, setPaused] = useState(false);
  const [score, setScore] = useState(0);
  const [flakes, setFlakes] = useState(0);
  const [ghostLive, setGhostLive] = useState<{ score: number; dead: boolean } | null>(null);
  const [useGhost, setUseGhost] = useState(() => store.get("suish.gameGhost") !== "0");
  const [stats, setStats] = useState<GameStats>(() => loadStats(addr));
  const [newBest, setNewBest] = useState(false);
  const [rank, setRank] = useState<{ text: string; ok: boolean; rank?: number } | null>(null);
  const [lastRun, setLastRun] = useState<Replay | null>(null);
  const [sharing, setSharing] = useState(false);
  const live = useRef({ score: 0, flakes: 0 });
  const session = useRef<Promise<string | null> | null>(null);
  const [mode, setMode] = useState<"3d" | "2d">(() => (store.get("suish.game3d") === "2d" || !hasWebGL() ? "2d" : "3d"));
  const [loading3d, setLoading3d] = useState(false);
  const [mapId, setMapId] = useState<string>(() => mapById(store.get("suish.gameMap")).id);
  const map = mapById(mapId);
  const [zone, setZone] = useState<{ name: string; meters: number; key: number } | null>(null);
  const [zoneName, setZoneName] = useState(map.zones[0].name);
  const ghostPick = useRef<Replay | null>(null);
  const ui = useRef({ screen, state, paused });
  ui.current = { screen, state, paused };

  const pickMap = (id: string) => {
    setMapId(id);
    store.set("suish.gameMap", id);
  };
  const pickMode = (m: "3d" | "2d") => {
    setMode(m);
    store.set("suish.game3d", m);
  };

  useEffect(() => setStats(loadStats(addr)), [addr]);

  // No page scrolling behind the app.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // This week's #1 run for the ghost race. Prefer the copy stored on Walrus when there is one.
  const ghost = useQuery({
    queryKey: ["lofi-ghost"],
    staleTime: 60_000,
    queryFn: async (): Promise<GhostInfo> => {
      const res = await fetch(api("/api/game?ghost=1"));
      if (!res.ok) throw new Error("ghost unavailable");
      const g = (await res.json()) as GhostInfo;
      if (g.walrusBlob) {
        try {
          const { blobUrl } = await import("../../lib/walrusSync");
          const w = await (await fetch(blobUrl(g.walrusBlob))).json();
          if (validReplay(w?.replay)) return { ...g, replay: w.replay, fromWalrus: true };
        } catch {
          /* fall back to the server copy */
        }
      }
      return g;
    },
  });
  const ghostRun = ghost.data?.replay && validReplay(ghost.data.replay) ? ghost.data.replay : null;
  const ghostIsMe = !!ghost.data?.address && ghost.data.address === wallet.active?.address;
  const ghostAvailable = !!ghostRun && !ghostIsMe;

  useEffect(() => {
    ghostPick.current = useGhost && ghostAvailable ? ghostRun : null;
    engineRef.current?.setGhost(ghostPick.current);
  }, [useGhost, ghostRun, ghostAvailable]);

  const board = useBoard(wallet.active?.address);
  const myRank = board.data?.mine?.rank;

  const startSession = useCallback(() => {
    if (!wallet.active || isDemo()) return;
    session.current = fetch(api("/api/game"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", address: wallet.active.address }) })
      .then((r) => r.json())
      .then((d) => d.token ?? null)
      .catch(() => null);
  }, [wallet.active]);

  const submitScore = useCallback(
    async (s: number, f: number, run: Replay) => {
      if (isDemo()) return setRank({ text: "Demo run: not ranked. Create a wallet to join the weekly race.", ok: true });
      const token = await session.current;
      session.current = null;
      if (!token || s <= 0 || !wallet.active) return;
      try {
        const msg = scoreMessage(s, f, run.steps, await replayHash(run), token);
        const { signature } = await wallet.getActiveKeypair().signPersonalMessage(new TextEncoder().encode(msg));
        const res = await fetch(api("/api/game"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "submit", address: wallet.active.address, score: s, flakes: f, token, signature, replay: run }),
        });
        const d = await res.json().catch(() => ({}));
        setRank(res.ok ? { text: `Verified ✓ #${d.rank} this week`, ok: true, rank: d.rank } : { text: d.error ?? "Score not saved", ok: false });
        queryClient.invalidateQueries({ queryKey: ["lofi-board"] });
        if (res.ok && d.rank === 1) queryClient.invalidateQueries({ queryKey: ["lofi-ghost"] });
      } catch {
        setRank({ text: "Couldn't reach the leaderboard", ok: false });
      }
    },
    [wallet, queryClient],
  );

  // The engine. 3D (three.js) loads only when picked; the 2D engine is the fallback.
  // Both run the same Sim, so scores and replays are identical either way.
  useEffect(() => {
    let engine: Engine | null = null;
    let cancelled = false;
    const cb = {
      onScore: (sc: number, f: number) => {
        live.current = { score: sc, flakes: f };
        setScore(sc);
        setFlakes(f);
      },
      onState: (st: GameState) => {
        setState(st);
        if (st !== "playing") setPaused(false);
      },
      onGhost: (g: { score: number; dead: boolean } | null) => setGhostLive(g),
      onZone: (z: { name: string; index: number; meters: number }) => {
        setZoneName(z.name);
        setZone({ name: z.name, meters: z.meters, key: Date.now() });
      },
    };
    const attach = (e: Engine) => {
      engine = e;
      engineRef.current = e;
      e.setGhost(ghostPick.current);
      setState("ready");
      if (import.meta.env.DEV) (window as unknown as { __lofi?: Engine }).__lofi = e;
    };
    if (mode === "3d") {
      setLoading3d(true);
      import("./engine3d")
        .then(({ LofiRun3D }) => {
          if (cancelled || !canvasRef.current) return;
          attach(new LofiRun3D(canvasRef.current, cb, map));
        })
        .catch(() => !cancelled && pickMode("2d"))
        .finally(() => !cancelled && setLoading3d(false));
    } else {
      attach(new Engine(canvasRef.current!, cb, { map }));
    }
    const ro = new ResizeObserver(() => engine?.resize());
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => {
      cancelled = true;
      ro.disconnect();
      engine?.destroy();
      if (engineRef.current === engine) engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, mapId]);

  // Keyboard: Space / ↑ jump (or start from home), Esc / P pause, Esc on a panel goes back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { screen: sc, state: st, paused: pa } = ui.current;
      const e2 = engineRef.current;
      if (!e2) return;
      if (e.code === "Space" || e.code === "ArrowUp") {
        if (sc !== "home" || (st === "over" && sharing)) return;
        e.preventDefault();
        if (st === "playing" && pa) return;
        e2.press();
      } else if (e.code === "Escape" || e.code === "KeyP") {
        if (st === "playing") {
          e.preventDefault();
          if (pa) {
            e2.resume();
            setPaused(false);
          } else {
            e2.pause();
            setPaused(true);
          }
        } else if (e.code === "Escape" && sc !== "home") setScreen("home");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sharing]);

  // Pause automatically if the tab is hidden mid-run.
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && ui.current.state === "playing" && !ui.current.paused) {
        engineRef.current?.pause();
        setPaused(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (!zone) return;
    const id = setTimeout(() => setZone(null), 2800);
    return () => clearTimeout(id);
  }, [zone]);

  // Run lifecycle: open a leaderboard session at start; save stats + submit the replay at the end.
  useEffect(() => {
    if (state === "playing") {
      setNewBest(false);
      setRank(null);
      setLastRun(null);
      startSession();
      return;
    }
    if (state !== "over") return;
    const { score: s, flakes: f } = live.current;
    const run = engineRef.current!.replay();
    setLastRun(run);
    const cur = loadStats(addr);
    const next: GameStats = { ...cur, games: cur.games + 1, totalFlakes: cur.totalFlakes + f, best: Math.max(cur.best, s) };
    setNewBest(s > cur.best);
    saveStats(addr, next);
    setStats(next);
    submitScore(s, f, run);
  }, [state, addr, startSession, submitScore]);

  const week = engineRef.current?.week ?? "";
  const isRecord = rank?.ok && rank.rank === 1 && !!lastRun;
  const z0 = { ...map.base, ...map.zones[0] };
  const meters = Math.max(0, score - flakes * 10);
  const zoneIdx = Math.floor(meters / ZONE_METERS) % map.zones.length;
  const nextZone = map.zones[(zoneIdx + 1) % map.zones.length].name;
  const toNext = (meters % ZONE_METERS) / ZONE_METERS;
  const inRun = state === "playing";
  const onHome = screen === "home";

  const play = () => {
    setScreen("home");
    engineRef.current?.start();
  };
  const togglePause = () => {
    const e = engineRef.current;
    if (!e) return;
    if (paused) e.resume();
    else e.pause();
    setPaused(!paused);
  };
  const toMenu = () => {
    engineRef.current?.quit();
    setScreen("home");
  };

  return (
    <div
      className="fixed inset-0 z-[120] select-none overflow-hidden text-white"
      style={{ background: `linear-gradient(180deg, ${hexColor(z0.skyTop)} 0%, ${hexColor(z0.skyMid)} 38%, ${hexColor(z0.skyLow)} 50%, ${hexColor(z0.ground)} 50%, ${hexColor(z0.track)} 100%)` }}
      onPointerDown={(e) => {
        // During a run the whole screen is the jump button.
        if (!inRun || paused) return;
        if ((e.target as HTMLElement).closest("button,a,input,label")) return;
        e.preventDefault();
        engineRef.current?.press();
      }}
    >
      {/* The game canvas: full screen on wide screens, a square band on tall phones */}
      <div className="absolute inset-x-0 portrait:top-[16%] portrait:aspect-square landscape:inset-y-0 portrait:[mask-image:linear-gradient(transparent,#000_7%,#000_93%,transparent)]">
        <canvas key={`${mode}-${mapId}`} ref={canvasRef} className={`block h-full w-full touch-none transition-[filter] duration-300 ${!onHome || paused ? "blur-[3px] brightness-75" : ""}`} />
      </div>
      {loading3d && <div className="absolute inset-0 grid place-items-center bg-[#050b1c] text-sm text-primary">Loading 3D slopes…</div>}

      {/* ── Home (title) screen ── */}
      {onHome && state === "ready" && (
        <div className="suish-page absolute inset-0 flex flex-col bg-gradient-to-t from-black/75 via-black/20 to-transparent landscape:bg-gradient-to-l landscape:from-black/70 landscape:via-black/25">
          <div className="flex items-center gap-2 p-3 sm:p-5">
            <button onClick={onExit} aria-label="Exit Lofi Run" className="grid h-10 w-10 place-items-center rounded-full bg-black/35 backdrop-blur hover:bg-black/50">
              <X className="h-5 w-5" />
            </button>
            <div className="flex-1" />
            <Chip icon={<Trophy className="h-4 w-4 text-amber-300" />} text={stats.best.toLocaleString()} />
            <Chip icon={<Crown className="h-4 w-4 text-amber-300" />} text={myRank ? `#${myRank}` : "—"} />
            <Chip icon={<Snowflake className="h-4 w-4 text-primary" />} text={flakeBalance(stats).toLocaleString()} />
          </div>

          <div className="flex flex-1 flex-col justify-end p-5 pb-8 sm:p-10 landscape:items-end landscape:justify-center">
            <div className="max-w-md space-y-5">
              <div className="flex items-center gap-3">
                <YetiMark size={56} badge="game" />
                <div>
                  <h1 className="text-4xl font-black italic leading-none tracking-tight drop-shadow-lg sm:text-6xl">LOFI RUN</h1>
                  <p className="mt-1 text-xs text-white/75">{week ? `${week} course · ` : ""}top 3 each week win LOFI</p>
                </div>
              </div>

              <button onClick={() => setScreen("worlds")} className="flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-black/30 p-2 pr-4 text-left backdrop-blur hover:bg-black/45">
                <span className="w-14 shrink-0 overflow-hidden rounded-xl">
                  <WorldArt m={map} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.25em] text-white/60">World</span>
                  <span className="block truncate text-lg font-bold">
                    {map.icon} {map.name}
                  </span>
                  <span className="block truncate text-[11px] text-white/60">{map.zones.map((z) => z.name).join(" › ")}</span>
                </span>
                <span className="text-xs font-semibold text-primary">Change</span>
              </button>

              <button
                onClick={play}
                className="suish-shine flex w-full items-center justify-center gap-3 rounded-2xl bg-primary py-4 text-xl font-black text-primary-foreground shadow-xl shadow-primary/30 transition hover:scale-[1.02] active:scale-[0.98]"
              >
                <Play className="h-6 w-6 fill-current" /> PLAY
              </button>

              <div className="grid grid-cols-4 gap-2">
                <MenuTile icon={<Globe2 className="h-5 w-5" />} label="Worlds" onClick={() => setScreen("worlds")} />
                <MenuTile icon={<Crown className="h-5 w-5" />} label="Ranks" onClick={() => setScreen("board")} />
                <MenuTile icon={<Palette className="h-5 w-5" />} label="Shop" onClick={() => setScreen("shop")} />
                <MenuTile icon={<Settings2 className="h-5 w-5" />} label="Settings" onClick={() => setScreen("settings")} />
              </div>

              {ghostAvailable && (
                <button onClick={() => setScreen("settings")} className="flex items-center gap-2 text-xs text-primary">
                  <Ghost className="h-4 w-4" /> {useGhost ? `Racing the ghost of this week's #1 (${(ghost.data?.score ?? 0).toLocaleString()})` : "Ghost race off"}
                </button>
              )}
              <p className="hidden text-[11px] text-white/50 sm:block">Space / ↑ to jump · Esc to pause</p>
            </div>
          </div>
        </div>
      )}

      {/* ── In-run HUD ── */}
      {inRun && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-black/30">
            <div className="h-full bg-gradient-to-r from-sky-300 to-white transition-[width] duration-300" style={{ width: `${toNext * 100}%` }} />
          </div>
          <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-5">
            <div className="flex items-start gap-2">
              <button onClick={togglePause} aria-label="Pause" className="grid h-11 w-11 place-items-center rounded-2xl bg-black/35 backdrop-blur">
                <Pause className="h-5 w-5 fill-current" />
              </button>
              <div className="pointer-events-none rounded-2xl bg-black/35 px-3 py-1.5 backdrop-blur">
                <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/70">Score</p>
                <p className="text-xl font-black tabular-nums leading-tight">{score.toLocaleString()}</p>
              </div>
            </div>
            <div className="pointer-events-none hidden flex-col items-center gap-1 sm:flex">
              <span className="rounded-full bg-black/35 px-3 py-1 text-xs font-semibold backdrop-blur">
                {map.icon} {zoneName} · {meters.toLocaleString()} m
              </span>
              <span className="text-[11px] text-white/80 drop-shadow">
                next: {nextZone} in {(ZONE_METERS - (meters % ZONE_METERS)).toLocaleString()} m
              </span>
            </div>
            <div className="pointer-events-none flex flex-col items-end gap-1">
              <span className="flex items-center gap-1.5 rounded-2xl bg-black/35 px-3 py-2 text-lg font-black tabular-nums backdrop-blur">
                <img src="/logos/SUI.svg" alt="" className="h-5 w-5 rounded-full" /> {flakes}
              </span>
              {ghostLive && (
                <span className="flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary backdrop-blur">
                  <Ghost className="h-3.5 w-3.5" /> {ghostLive.dead ? "crashed" : ghostLive.score.toLocaleString()}
                </span>
              )}
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-4 sm:hidden">
            <div className="rounded-2xl bg-black/40 px-4 py-2 text-center backdrop-blur">
              <p className="text-xs font-semibold">
                {map.icon} {zoneName} · {meters.toLocaleString()} m
              </p>
              <p className="mt-0.5 text-[11px] text-white/75">Tap anywhere to jump · tap again to double-jump</p>
            </div>
          </div>
          {zone && (
            <div key={zone.key} className="suish-zone pointer-events-none absolute inset-x-0 top-[26%] flex flex-col items-center text-center">
              <span className="text-[11px] font-semibold uppercase tracking-[0.35em] opacity-90 drop-shadow">{zone.meters > 0 ? `${zone.meters.toLocaleString()} m reached` : map.name}</span>
              <span className="text-3xl font-black italic tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)] sm:text-5xl">{zone.name}</span>
            </div>
          )}
        </>
      )}

      {/* ── Paused ── */}
      {inRun && paused && (
        <Overlay>
          <p className="text-xs font-bold uppercase tracking-[0.35em] text-white/70">Paused</p>
          <p className="mt-1 text-4xl font-black tabular-nums">{score.toLocaleString()}</p>
          <p className="text-xs text-white/60">
            {meters.toLocaleString()} m · {zoneName}
          </p>
          <div className="mt-5 grid gap-2">
            <BigButton primary icon={<Play className="h-5 w-5 fill-current" />} label="Resume" onClick={togglePause} />
            <BigButton icon={<RotateCcw className="h-5 w-5" />} label="Restart" onClick={play} />
            <BigButton icon={<Home className="h-5 w-5" />} label="Main menu" onClick={toMenu} />
          </div>
          <p className="mt-3 text-[11px] text-white/50">Quitting ends this run without saving it.</p>
        </Overlay>
      )}

      {/* ── Results ── */}
      {state === "over" && onHome && (
        <Overlay>
          <p className={`text-xs font-bold uppercase tracking-[0.3em] ${newBest ? "text-amber-300" : "text-white/70"}`}>{newBest ? "🏆 New best!" : "Wipeout"}</p>
          <p className="mt-1 text-6xl font-black tabular-nums">{score.toLocaleString()}</p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
            <Result label="Distance" value={`${meters.toLocaleString()} m`} />
            <Result
              label="Coins"
              value={
                <span className="flex items-center justify-center gap-1">
                  <img src="/logos/SUI.svg" alt="" className="h-3.5 w-3.5 rounded-full" /> {flakes}
                </span>
              }
            />
            <Result label="Zone" value={zoneName} />
          </div>
          {ghostLive && <p className="mt-3 text-xs text-primary">{score > (ghostLive.score ?? 0) ? "You beat the ghost! 👻" : "The ghost wins this time 👻"}</p>}
          <p className={`mt-2 min-h-4 text-xs ${rank?.ok === false ? "text-destructive-foreground" : "text-primary"}`}>{rank ? rank.text : wallet.active && score > 0 ? "Verifying your run…" : ""}</p>
          {isRecord && lastRun && wallet.active && (
            <div className="mt-3 rounded-2xl border border-border bg-accent p-3 text-left">
              <p className="mb-1 text-sm font-semibold text-amber-300">👑 You're #1 this week</p>
              <p className="mb-2 text-xs text-white/70">Store your record run on Walrus so anyone can replay it and race your ghost.</p>
              <WalrusWriter
                label="record run"
                goTo={goTo}
                makeBlob={async () => new TextEncoder().encode(JSON.stringify({ app: "suish-lofi-replay", v: 1, address: wallet.active!.address, score, replay: lastRun }))}
                attributes={(blobId) => ({ app: "suish-lofi-replay", v: "1", week: lastRun.week, score: String(score), blobId })}
                onDone={async (blobId) => {
                  const { signature } = await wallet.getActiveKeypair().signPersonalMessage(new TextEncoder().encode(walrusMessage(blobId, lastRun.week)));
                  const res = await fetch(api("/api/game"), {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ action: "walrus", address: wallet.active!.address, blobId, signature }),
                  });
                  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't link the Walrus copy");
                  queryClient.invalidateQueries({ queryKey: ["lofi-board"] });
                  queryClient.invalidateQueries({ queryKey: ["lofi-ghost"] });
                }}
              />
            </div>
          )}
          <div className="mt-5 grid gap-2">
            <BigButton primary icon={<RotateCcw className="h-5 w-5" />} label="Play again" onClick={play} />
            <div className="grid grid-cols-3 gap-2">
              <SmallButton icon={<Home className="h-4 w-4" />} label="Menu" onClick={toMenu} />
              <SmallButton icon={<Share2 className="h-4 w-4" />} label="Share" onClick={() => setSharing(true)} />
              <SmallButton
                icon={<img src="/brand/suish-coin-192.png" alt="" className="h-4 w-4 rounded-full" />}
                label="Buy LOFI"
                onClick={() => {
                  onExit();
                  goTo(swapLink(SUI_TYPE, LOFI_TYPE));
                }}
              />
            </div>
          </div>
        </Overlay>
      )}

      {/* ── Panels ── */}
      {!onHome && !inRun && (
        <Panel title={{ worlds: "Choose your world", board: "Leaderboard", shop: "Snow Shop", settings: "Settings" }[screen as Exclude<AppScreen, "home">]} onBack={() => setScreen("home")}>
          {screen === "worlds" && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {MAPS.map((m) => {
                const on = m.id === mapId;
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      pickMap(m.id);
                      setScreen("home");
                    }}
                    className={`group overflow-hidden rounded-2xl border text-left transition ${on ? "border-primary ring-2 ring-primary" : "border-white/10 hover:-translate-y-0.5 hover:border-white/30"}`}
                  >
                    <div className="relative">
                      <WorldArt m={m} />
                      {on && <span className="absolute right-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">Selected</span>}
                    </div>
                    <div className="bg-black/40 p-2.5">
                      <p className="text-sm font-bold">
                        {m.icon} {m.name}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-white/60">{m.blurb}</p>
                      <p className="mt-1.5 text-[10px] text-white/50">{m.zones.map((z) => z.name).join(" › ")}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {screen === "board" && <Leaderboard me={wallet.active?.address} />}
          {screen === "shop" && (
            <SnowShop
              stats={stats}
              onChange={(st) => {
                saveStats(addr, st);
                setStats(st);
              }}
            />
          )}
          {screen === "settings" && (
            <div className="space-y-4">
              <Setting title="Graphics" sub={hasWebGL() ? "3D looks best. 2D is lighter on older phones." : "This device can only run 2D."}>
                <div className="flex rounded-full bg-black/40 p-0.5 text-xs font-semibold">
                  {(["3d", "2d"] as const).map((m) => (
                    <button
                      key={m}
                      disabled={m === "3d" && !hasWebGL()}
                      onClick={() => pickMode(m)}
                      className={`flex items-center gap-1 rounded-full px-3 py-1.5 ${mode === m ? "bg-white text-black" : "text-white/70"} disabled:opacity-40`}
                    >
                      {m === "3d" ? <Box className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />} {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              </Setting>
              <Setting
                title="Ghost race"
                sub={
                  ghostAvailable ? `Race this week's #1 (${(ghost.data?.score ?? 0).toLocaleString()})${ghost.data?.fromWalrus ? " · loaded from Walrus 🦭" : ""}` : "No ghost to race yet this week."
                }
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-sky-400"
                  disabled={!ghostAvailable}
                  checked={useGhost && ghostAvailable}
                  onChange={(e) => {
                    setUseGhost(e.target.checked);
                    store.set("suish.gameGhost", e.target.checked ? "1" : "0");
                  }}
                />
              </Setting>
              <section className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-white/60">How to play</h3>
                <ul className="space-y-3 text-xs [&_.bg-accent]:bg-white/10 [&_.text-muted-foreground]:text-white/60">
                  <HowRow icon="👆" title="Tap or Space to jump" sub="Tap again mid-air for a double jump" />
                  <HowRow icon={<img src="/logos/SUI.svg" alt="" className="h-4 w-4 rounded-full" />} title="Grab SUI coins" sub="+10 score each · golden $LOFI coins are rare" />
                  <HowRow icon="🗺️" title="Run through the zones" sub={`The world changes every ${ZONE_METERS.toLocaleString()} m`} />
                  <HowRow icon="⏸️" title="Pause any time" sub="Pause button or Esc. Switching tabs pauses too" />
                  <HowRow icon="🏆" title="Weekly leaderboard" sub="Same course for everyone; runs are replayed and verified" />
                </ul>
              </section>
            </div>
          )}
        </Panel>
      )}

      <ShareSheet
        open={sharing}
        onClose={() => setSharing(false)}
        goTo={goTo}
        card={{ kicker: `Lofi Run · ${week}`, headline: score.toLocaleString(), sub: rank?.rank ? `#${rank.rank} this week. Can you beat me?` : "Can you beat me?" }}
        tweet={`I just scored ${score.toLocaleString()} in Lofi Run on @SuiNetwork, inside Suish ❄️ Can you beat me? @lofitheyeti`}
      />
    </div>
  );
}

function Chip({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-black/35 px-3 py-1.5 text-sm font-bold tabular-nums backdrop-blur">
      {icon} {text}
    </span>
  );
}

function MenuTile({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center gap-1 rounded-2xl border border-white/10 bg-black/30 py-3 text-[11px] font-semibold backdrop-blur transition hover:bg-black/45 active:scale-95"
    >
      {icon}
      {label}
    </button>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="suish-page w-full max-w-sm rounded-3xl border border-white/15 bg-[#0b1630]/80 p-6 text-center shadow-2xl backdrop-blur-md">{children}</div>
    </div>
  );
}

function BigButton({ icon, label, onClick, primary }: { icon: React.ReactNode; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-bold transition active:scale-[0.98] ${primary ? "bg-primary text-primary-foreground shadow-lg shadow-primary/30" : "bg-white/10 hover:bg-white/15"}`}
    >
      {icon} {label}
    </button>
  );
}

function SmallButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-semibold hover:bg-white/15">
      {icon} {label}
    </button>
  );
}

function Result({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-black/30 p-2">
      <p className="text-white/60">{label}</p>
      <p className="truncate font-bold">{value}</p>
    </div>
  );
}

function Panel({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="suish-page absolute inset-0 flex flex-col bg-black/55 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 p-3 sm:p-5">
        <button onClick={onBack} aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-xl font-bold">{title}</h2>
      </div>
      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-3 pb-8 sm:px-5 [&_.bg-card\/60]:bg-white/5 [&_.border]:border-white/10 [&_.text-muted-foreground]:text-white/60">
        {children}
      </div>
    </div>
  );
}

function Setting({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-4">
      <span className="flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="text-xs text-white/60">{sub}</span>
      </span>
      {children}
    </label>
  );
}
