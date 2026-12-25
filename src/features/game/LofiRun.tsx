import { YetiMark } from "../../components/YetiMark";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Crown, Music, Volume2, VolumeX, Ghost, Medal, Palette, Play, RotateCcw, Share2, Snowflake, Square, Trophy } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { SUI_TYPE } from "../../hooks/usePortfolio";
import { LOFI_TYPE } from "../../lib/tokens";
import { shortAddress } from "../../lib/format";
import { api } from "../../lib/api";
import { WalrusWriter } from "../../components/WalrusWriter";
import { ShareSheet } from "../../components/ShareSheet";
import { swapLink } from "../HomeView";
import { LofiRun as Engine, type GameState } from "./engine";
import { validReplay, type Replay } from "./sim";
import { gameAudio, loadAudioPrefs, type AudioPrefs, type Sfx } from "./audio";
import { MAPS, ZONE_METERS, hex as hexColor, mapById, type MapDef } from "./maps";
import { THEMES, applyTheme, flakeBalance, loadStats, saveStats, type GameStats } from "./stats";

type Panel = "leaderboard" | "shop";

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
/** Must match server/game.ts. */
async function replayHash(r: Replay) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.week}|${r.steps}|${r.presses.join(",")}`))).slice(0, 32);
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

export function LofiRun({ goTo }: { goTo: (t: string) => void }) {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const addr = wallet.active?.address ?? "guest";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [state, setState] = useState<GameState>("ready");
  const [score, setScore] = useState(0);
  const [flakes, setFlakes] = useState(0);
  const [ghostLive, setGhostLive] = useState<{
    score: number;
    dead: boolean;
  } | null>(null);
  const [useGhost, setUseGhost] = useState(true);
  const [stats, setStats] = useState<GameStats>(() => loadStats(addr));
  const [newBest, setNewBest] = useState(false);
  const [rank, setRank] = useState<{
    text: string;
    ok: boolean;
    rank?: number;
  } | null>(null);
  const [lastRun, setLastRun] = useState<Replay | null>(null);
  const [sharing, setSharing] = useState(false);
  const [panel, setPanel] = useState<Panel>("leaderboard");
  const live = useRef({ score: 0, flakes: 0 });
  const session = useRef<Promise<string | null> | null>(null);
  const [mode, setMode] = useState<"3d" | "2d">(() => {
    try {
      const saved = localStorage.getItem("suish.game3d");
      if (saved === "2d" || !hasWebGL()) return "2d";
    } catch {
      /* storage blocked */
    }
    return "3d";
  });
  const [loading3d, setLoading3d] = useState(false);
  const [mapId, setMapId] = useState<string>(() => {
    try {
      return mapById(localStorage.getItem("suish.gameMap")).id;
    } catch {
      return MAPS[0].id;
    }
  });
  const map = mapById(mapId);
  const pickMap = (id: string) => {
    setMapId(id);
    try {
      localStorage.setItem("suish.gameMap", id);
    } catch {
      /* ignore */
    }
  };
  const [audio, setAudio] = useState<AudioPrefs>(loadAudioPrefs);
  const toggleAudio = (key: keyof AudioPrefs) => {
    const next = { ...audio, [key]: !audio[key] };
    setAudio(next);
    gameAudio.unlock();
    gameAudio.setPrefs(next);
    if (key === "music" && next.music) gameAudio.startMusic();
  };
  useEffect(() => {
    gameAudio.setMap(mapId);
  }, [mapId]);
  useEffect(() => () => gameAudio.stopMusic(), []);
  const [zone, setZone] = useState<{
    name: string;
    meters: number;
    key: number;
  } | null>(null);
  const [zoneName, setZoneName] = useState(map.zones[0].name);
  const ghostPick = useRef<Replay | null>(null);
  const pickMode = (m: "3d" | "2d") => {
    setMode(m);
    try {
      localStorage.setItem("suish.game3d", m);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    setStats(loadStats(addr));
  }, [addr]);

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

  useEffect(() => {
    ghostPick.current = useGhost && ghostRun && !ghostIsMe ? ghostRun : null;
    engineRef.current?.setGhost(ghostPick.current);
  }, [useGhost, ghostRun, ghostIsMe]);

  const startSession = useCallback(() => {
    if (!wallet.active) return;
    session.current = fetch(api("/api/game"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "start", address: wallet.active.address }),
    })
      .then((r) => r.json())
      .then((d) => d.token ?? null)
      .catch(() => null);
  }, [wallet.active]);

  const submitScore = useCallback(
    async (s: number, f: number, run: Replay) => {
      const token = await session.current;
      session.current = null;
      if (!token || s <= 0 || !wallet.active) return;
      try {
        const msg = scoreMessage(s, f, run.steps, await replayHash(run), token);
        const { signature } = await wallet.getActiveKeypair().signPersonalMessage(new TextEncoder().encode(msg));
        const res = await fetch(api("/api/game"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "submit",
            address: wallet.active.address,
            score: s,
            flakes: f,
            token,
            signature,
            replay: run,
          }),
        });
        const d = await res.json().catch(() => ({}));
        setRank(
          res.ok
            ? {
                text: `Verified ✓ #${d.rank} this week`,
                ok: true,
                rank: d.rank,
              }
            : { text: d.error ?? "Score not saved", ok: false },
        );
        queryClient.invalidateQueries({ queryKey: ["lofi-board"] });
        if (res.ok && d.rank === 1) queryClient.invalidateQueries({ queryKey: ["lofi-ghost"] });
      } catch {
        setRank({ text: "Couldn't reach the leaderboard", ok: false });
      }
    },
    [wallet, queryClient],
  );

  // The game engine. 3D (three.js) loads only when picked; the 2D engine is the fallback.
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
      onState: (st: GameState) => setState(st),
      onGhost: (g: { score: number; dead: boolean } | null) => setGhostLive(g),
      onSfx: (sfx: Sfx) => {
        if (sfx === "start") {
          // Runs inside the tap/keypress that started the run, so the browser lets audio start.
          gameAudio.unlock();
          gameAudio.startMusic();
          gameAudio.muffle(false);
        }
        gameAudio.sfx(sfx);
      },
      onZone: (z: { name: string; index: number; meters: number }) => {
        gameAudio.setZone(z.index);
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
    const onResize = () => engine?.resize();
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp") {
        e.preventDefault();
        engine?.press();
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      engine?.destroy();
      if (engineRef.current === engine) engineRef.current = null;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, mapId]);

  // Zone banner: shows for a few seconds when a new zone starts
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
    const next: GameStats = {
      ...cur,
      games: cur.games + 1,
      totalFlakes: cur.totalFlakes + f,
      best: Math.max(cur.best, s),
    };
    setNewBest(s > cur.best);
    gameAudio.muffle(true);
    if (s > cur.best && cur.best > 0) setTimeout(() => gameAudio.sfx("best"), 450);
    saveStats(addr, next);
    setStats(next);
    submitScore(s, f, run);
  }, [state, addr, startSession, submitScore]);

  const week = engineRef.current?.week ?? "";
  const isRecord = rank?.ok && rank.rank === 1 && !!lastRun;

  const audioButtons = (
    <div className="flex gap-1.5">
      {(
        [
          ["music", audio.music, <Music key="m" className="h-4 w-4" />, "Music"],
          ["sfx", audio.sfx, audio.sfx ? <Volume2 key="s" className="h-4 w-4" /> : <VolumeX key="s" className="h-4 w-4" />, "Sound effects"],
        ] as const
      ).map(([key, on, icon, label]) => (
        <button
          key={key}
          title={`${label} ${on ? "on" : "off"}`}
          aria-label={`${label} ${on ? "on" : "off"}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLButtonElement).blur();
            toggleAudio(key);
          }}
          className={`relative grid h-9 w-9 place-items-center rounded-full backdrop-blur transition ${on ? "bg-white/20 text-white" : "bg-black/40 text-white/50"}`}
        >
          {icon}
          {!on && <span className="absolute h-0.5 w-5 rotate-45 rounded bg-white/70" />}
        </button>
      ))}
    </div>
  );
  const z0 = { ...map.base, ...map.zones[0] };
  const meters = Math.max(0, score - flakes * 10);
  const zoneIdx = Math.floor(meters / ZONE_METERS) % map.zones.length;
  const nextZone = map.zones[(zoneIdx + 1) % map.zones.length].name;
  const toNext = (meters % ZONE_METERS) / ZONE_METERS;
  const board = useBoard(wallet.active?.address);
  const myRank = board.data?.mine?.rank;

  return (
    <div className="space-y-4">
      {/* Header, tinted by the selected world */}
      <header
        className="relative overflow-hidden rounded-3xl border p-4 text-white shadow-xl transition-[background] duration-700 sm:p-5"
        style={{
          background: `linear-gradient(120deg, ${hexColor(z0.skyTop)} 0%, ${hexColor(z0.skyMid)} 60%, ${hexColor(z0.skyLow)} 130%)`,
        }}
      >
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full opacity-40 blur-3xl" style={{ background: hexColor(z0.glow) }} />
        <div className="relative flex flex-wrap items-center gap-4">
          <YetiMark size={52} badge="game" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-black italic tracking-tight drop-shadow sm:text-3xl">LOFI RUN</h1>
            <p className="text-xs text-white/80">{week ? `${week} course` : "Weekly course"} · same obstacles for everyone · top 3 win LOFI</p>
          </div>
          <div className="grid w-full grid-cols-4 gap-2 sm:w-auto">
            <Stat icon={<Trophy className="h-3.5 w-3.5 text-amber-300" />} label="Best" value={stats.best.toLocaleString()} />
            <Stat icon={<Crown className="h-3.5 w-3.5 text-amber-200" />} label="Rank" value={myRank ? `#${myRank}` : "—"} />
            <Stat icon={<Snowflake className="h-3.5 w-3.5 text-sky-200" />} label="Flakes" value={flakeBalance(stats).toLocaleString()} />
            <Stat icon={<Play className="h-3.5 w-3.5 text-emerald-200" />} label="Runs" value={stats.games.toLocaleString()} />
          </div>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* Stage */}
          <div
            className="relative overflow-hidden rounded-3xl border-2 shadow-2xl transition-[box-shadow,border-color] duration-700"
            style={{
              borderColor: hexColor(z0.glow) + "55",
              boxShadow: `0 20px 60px -20px ${hexColor(z0.glow)}66`,
            }}
          >
            <canvas
              key={`${mode}-${mapId}`}
              ref={canvasRef}
              onPointerDown={(e) => {
                e.preventDefault();
                engineRef.current?.press();
              }}
              className="block aspect-[4/3] max-h-[72vh] w-full touch-none select-none lg:aspect-[16/9]"
            />

            {state === "playing" && (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-black/30">
                  <div className="h-full bg-gradient-to-r from-sky-300 to-white transition-[width] duration-300" style={{ width: `${toNext * 100}%` }} />
                </div>
                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 text-white">
                  <div className="rounded-2xl bg-black/35 px-3 py-1.5 backdrop-blur">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/70">Score</p>
                    <p className="text-xl font-black tabular-nums leading-tight">{score.toLocaleString()}</p>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className="rounded-full bg-black/35 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur">
                      {map.icon} {zoneName} · {meters.toLocaleString()} m
                    </span>
                    <span className="text-[10px] font-medium text-white/80 drop-shadow">
                      next: {nextZone} in {(ZONE_METERS - (meters % ZONE_METERS)).toLocaleString()} m
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="flex items-center gap-1.5 rounded-2xl bg-black/35 px-3 py-1.5 text-lg font-black tabular-nums backdrop-blur">
                      <img src="/logos/SUI.svg" alt="" className="h-5 w-5 rounded-full" /> {flakes}
                    </span>
                    {ghostLive && (
                      <span className="flex items-center gap-1 rounded-full bg-sky-400/25 px-2 py-0.5 text-[11px] font-semibold text-sky-100 backdrop-blur">
                        <Ghost className="h-3.5 w-3.5" /> {ghostLive.dead ? "crashed" : ghostLive.score.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}

            {state === "playing" && zone && (
              <div key={zone.key} className="suish-zone pointer-events-none absolute inset-x-0 top-[28%] flex flex-col items-center text-white">
                <span className="text-[11px] font-semibold uppercase tracking-[0.35em] opacity-90 drop-shadow">{zone.meters > 0 ? `${zone.meters.toLocaleString()} m reached` : map.name}</span>
                <span className="text-3xl font-black italic tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)] sm:text-4xl">{zone.name}</span>
              </div>
            )}

            {state !== "playing" && !hasWebGL() && <div className="absolute right-3 top-3 z-10">{audioButtons}</div>}
            {state !== "playing" && hasWebGL() && (
              <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
                {audioButtons}
                <div className="flex rounded-full bg-black/40 p-0.5 text-[11px] font-semibold text-white backdrop-blur">
                  {(["3d", "2d"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={(e) => {
                        e.stopPropagation();
                        pickMode(m);
                      }}
                      className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${mode === m ? "bg-white text-black" : "opacity-80"}`}
                    >
                      {m === "3d" ? <Box className="h-3 w-3" /> : <Square className="h-3 w-3" />} {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {state === "playing" && <div className="absolute bottom-3 right-3 z-10">{audioButtons}</div>}

            {loading3d && <div className="absolute inset-0 grid place-items-center bg-[#0b1630] text-xs text-sky-200">Loading 3D slopes…</div>}

            {state === "ready" && (
              <button
                onClick={() => engineRef.current?.start()}
                className="group absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/70 via-black/10 to-transparent p-4 text-left text-white sm:p-6"
              >
                <span className="absolute left-4 top-4 hidden rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-semibold backdrop-blur sm:block">
                  {map.icon} {map.name}
                </span>
                <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
                  <div className="min-w-0">
                    <p className="hidden text-[11px] font-semibold uppercase tracking-[0.3em] text-white/70 sm:block">World</p>
                    <p className="text-3xl font-black italic tracking-tight drop-shadow-lg sm:text-5xl">{map.name}</p>
                    <p className="mt-1 hidden max-w-md text-sm text-white/80 sm:block">{map.blurb}</p>
                    <div className="mt-3 hidden flex-wrap items-center gap-1.5 sm:flex">
                      {map.zones.map((zz, i) => (
                        <span key={zz.name} className="flex items-center gap-1.5">
                          <span className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] font-semibold backdrop-blur">
                            {(i * ZONE_METERS).toLocaleString()} m · {zz.name}
                          </span>
                          {i < map.zones.length - 1 && <span className="text-white/50">›</span>}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="suish-pulse flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-bold sm:px-6 sm:py-3 sm:text-base text-primary-foreground shadow-lg shadow-primary/40 transition group-hover:scale-105">
                      <Play className="h-5 w-5 fill-current" /> Tap to start
                    </span>
                    <span className="hidden text-[11px] text-white/70 sm:block">Space / ↑ to jump · tap twice to double-jump</span>
                  </div>
                </div>
              </button>
            )}

            {state === "over" && (
              <div className="absolute inset-0 grid place-items-center bg-black/50 p-4 text-white backdrop-blur-[3px]">
                <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-white/10 p-5 text-center shadow-2xl backdrop-blur-md">
                  <p className={`text-xs font-bold uppercase tracking-[0.3em] ${newBest ? "text-amber-300" : "text-white/70"}`}>{newBest ? "🏆 New best!" : "Wipeout"}</p>
                  <p className="mt-1 text-5xl font-black tabular-nums">{score.toLocaleString()}</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl bg-black/25 p-2">
                      <p className="text-white/60">Distance</p>
                      <p className="font-bold">{meters.toLocaleString()} m</p>
                    </div>
                    <div className="rounded-xl bg-black/25 p-2">
                      <p className="text-white/60">Coins</p>
                      <p className="flex items-center justify-center gap-1 font-bold">
                        <img src="/logos/SUI.svg" alt="" className="h-3.5 w-3.5 rounded-full" /> {flakes}
                      </p>
                    </div>
                    <div className="rounded-xl bg-black/25 p-2">
                      <p className="text-white/60">Zone</p>
                      <p className="truncate font-bold">{zoneName}</p>
                    </div>
                  </div>
                  {ghostLive && <p className="mt-2 text-xs text-sky-200">{score > (ghostLive.score ?? 0) ? "You beat the ghost! 👻" : "The ghost wins this time 👻"}</p>}
                  <p className={`mt-2 min-h-4 text-xs ${rank?.ok === false ? "text-red-300" : "text-sky-200"}`}>{rank ? rank.text : wallet.active && score > 0 ? "Verifying your run…" : ""}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button onClick={() => engineRef.current?.start()} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 font-bold text-primary-foreground">
                      <RotateCcw className="h-4 w-4" /> Again
                    </button>
                    <button onClick={() => setSharing(true)} className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-2.5 font-semibold">
                      <Share2 className="h-4 w-4" /> Share
                    </button>
                    <button onClick={() => goTo(swapLink(SUI_TYPE, LOFI_TYPE))} className="rounded-full bg-white/15 px-4 py-2.5 font-semibold">
                      Buy $LOFI
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {state === "over" && isRecord && lastRun && wallet.active && (
            <div className="rounded-xl border border-amber-300/40 bg-amber-300/10 p-3">
              <p className="mb-2 text-sm font-semibold text-amber-200">👑 You're #1 this week. Store your record run on Walrus?</p>
              <p className="mb-2 text-xs text-muted-foreground">Anyone can replay it, verify it, and race your ghost. It's saved on decentralized storage, not our server.</p>
              <WalrusWriter
                label="record run"
                goTo={goTo}
                makeBlob={async () =>
                  new TextEncoder().encode(
                    JSON.stringify({
                      app: "suish-lofi-replay",
                      v: 1,
                      address: wallet.active!.address,
                      score,
                      replay: lastRun,
                    }),
                  )
                }
                attributes={(blobId) => ({
                  app: "suish-lofi-replay",
                  v: "1",
                  week: lastRun.week,
                  score: String(score),
                  blobId,
                })}
                onDone={async (blobId) => {
                  const { signature } = await wallet.getActiveKeypair().signPersonalMessage(new TextEncoder().encode(walrusMessage(blobId, lastRun.week)));
                  const res = await fetch(api("/api/game"), {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      action: "walrus",
                      address: wallet.active!.address,
                      blobId,
                      signature,
                    }),
                  });
                  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't link the Walrus copy");
                  queryClient.invalidateQueries({ queryKey: ["lofi-board"] });
                  queryClient.invalidateQueries({ queryKey: ["lofi-ghost"] });
                }}
              />
            </div>
          )}

          {/* World select */}
          <section>
            <div className="mb-2 flex items-end justify-between">
              <h2 className="text-sm font-bold">Choose your world</h2>
              <span className="text-[11px] text-muted-foreground">new zone every {ZONE_METERS.toLocaleString()} m</span>
            </div>
            <div className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-2 [scrollbar-width:none] lg:grid lg:grid-cols-7 lg:overflow-visible">
              {MAPS.map((m) => (
                <WorldCard key={m.id} m={m} on={m.id === mapId} disabled={state === "playing"} onPick={() => pickMap(m.id)} />
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          {ghostRun && !ghostIsMe && (
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border bg-gradient-to-br from-sky-400/15 to-transparent p-3 text-xs">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-400/20">
                <Ghost className="h-5 w-5 text-sky-300" />
              </span>
              <span className="flex-1">
                <span className="block text-sm font-semibold">Race the ghost</span>
                <span className="text-muted-foreground">
                  This week's #1 · {(ghost.data?.score ?? 0).toLocaleString()}
                  {ghost.data?.fromWalrus ? " · from Walrus 🦭" : ""}
                </span>
              </span>
              <input type="checkbox" className="h-4 w-4 accent-sky-400" checked={useGhost} onChange={(e) => setUseGhost(e.target.checked)} disabled={state === "playing"} />
            </label>
          )}

          <section className="rounded-2xl border bg-card/60 p-3">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">How to play</h2>
            <ul className="space-y-2 text-xs">
              <HowRow icon="👆" title="Tap or Space to jump" sub="Tap again mid-air for a double jump" />
              <HowRow icon={<img src="/logos/SUI.svg" alt="" className="h-4 w-4 rounded-full" />} title="Grab SUI coins" sub="+10 score each · golden $LOFI coins are rare" />
              <HowRow icon="🗺️" title="Run through the zones" sub={`The world changes every ${ZONE_METERS.toLocaleString()} m`} />
              <HowRow icon="🏆" title="Weekly leaderboard" sub="Runs are replayed and verified on the server" />
            </ul>
          </section>

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-card/60 p-1">
            {(
              [
                ["leaderboard", "Leaderboard", Crown],
                ["shop", "Snow Shop", Palette],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setPanel(id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${panel === id ? "bg-primary/20 text-primary" : "text-muted-foreground"}`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {panel === "leaderboard" && <Leaderboard me={wallet.active?.address} />}
          {panel === "shop" && (
            <SnowShop
              stats={stats}
              onChange={(st) => {
                saveStats(addr, st);
                setStats(st);
              }}
            />
          )}
        </aside>
      </div>

      <ShareSheet
        open={sharing}
        onClose={() => setSharing(false)}
        goTo={goTo}
        card={{
          kicker: `Lofi Run · ${week}`,
          headline: score.toLocaleString(),
          sub: rank?.rank ? `#${rank.rank} this week. Can you beat me?` : "Can you beat me?",
        }}
        tweet={`I just scored ${score.toLocaleString()} in Lofi Run on @SuiNetwork, inside Suish ❄️ Can you beat me? @lofitheyeti`}
      />
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-[68px] rounded-2xl bg-black/25 px-3 py-2 backdrop-blur">
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-white/70">
        {icon} {label}
      </p>
      <p className="text-base font-black tabular-nums">{value}</p>
    </div>
  );
}

function HowRow({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent text-sm">{icon}</span>
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground">{sub}</span>
      </span>
    </li>
  );
}

function WorldCard({ m, on, disabled, onPick }: { m: MapDef; on: boolean; disabled: boolean; onPick: () => void }) {
  return (
    <button
      disabled={disabled}
      onClick={onPick}
      className={`group relative w-[112px] shrink-0 snap-start overflow-hidden rounded-2xl border text-left text-white transition lg:w-auto disabled:cursor-not-allowed ${on ? "border-transparent ring-2 ring-primary ring-offset-2 ring-offset-background" : "border-white/10 opacity-85 hover:-translate-y-0.5 hover:opacity-100"} ${disabled && !on ? "opacity-40" : ""}`}
    >
      <WorldArt m={m} />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-2 pt-6">
        <p className="text-[11px] font-bold leading-tight">
          {m.icon} {m.name}
        </p>
        <p className="mt-0.5 flex gap-0.5">
          {m.zones.map((zz) => (
            <span key={zz.name} className="h-1 flex-1 rounded-full" style={{ background: hexColor({ ...m.base, ...zz }.skyLow) }} />
          ))}
        </p>
      </div>
      {on && <span className="absolute right-1.5 top-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground">✓</span>}
    </button>
  );
}

/** A tiny drawn scene for each world, in its first zone's colours. */
function WorldArt({ m }: { m: MapDef }) {
  const z = { ...m.base, ...m.zones[0] };
  const c = (n: number) => hexColor(n);
  const id = `wa-${m.id}`;
  return (
    <svg viewBox="0 0 120 150" className="block aspect-[4/5] w-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c(z.skyTop)} />
          <stop offset="0.55" stopColor={c(z.skyMid)} />
          <stop offset="1" stopColor={c(z.skyLow)} />
        </linearGradient>
      </defs>
      <rect width="120" height="150" fill={`url(#${id})`} />
      {z.stars > 0.1 && [12, 30, 52, 70, 88, 104, 22, 96].map((x, i) => <circle key={i} cx={x} cy={8 + ((i * 17) % 40)} r={0.9} fill="#fff" opacity={0.8 * z.stars} />)}
      {z.aurora > 0.1 && <path d="M0 34 Q30 18 60 30 T120 24 L120 40 Q90 46 60 40 T0 48 Z" fill={c(z.auroraA)} opacity={0.35 * z.aurora + 0.1} />}
      {z.celestialAmt > 0.1 &&
        (m.celestialKind === "planet" ? (
          <g opacity={z.celestialAmt}>
            <circle cx="36" cy="38" r="15" fill={c(z.celestial)} />
            <ellipse cx="36" cy="38" rx="25" ry="5" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.5" transform="rotate(-18 36 38)" />
          </g>
        ) : (
          <circle cx="92" cy="30" r="7" fill={c(z.celestial)} opacity={z.celestialAmt} />
        ))}
      {m.backdrop === "city" ? (
        <g fill={c(z.far)}>
          {[0, 14, 26, 42, 56, 70, 86, 100, 112].map((x, i) => (
            <rect key={i} x={x} y={60 + ((i * 23) % 35)} width={12} height={90} />
          ))}
          {[4, 18, 30, 46, 60, 74, 90, 104].map((x, i) =>
            [0, 1, 2, 3, 4].map((r) => <rect key={`${i}-${r}`} x={x} y={72 + ((i * 23) % 35) + r * 8} width={2.5} height={3} fill={c(z.accent)} opacity={(i + r) % 3 ? 0.9 : 0.2} />),
          )}
        </g>
      ) : m.backdrop === "cave" ? (
        <g fill={c(z.far)}>
          <path d="M0 0 H120 V20 L110 40 L102 22 L92 48 L84 20 L72 36 L62 18 L50 44 L40 20 L28 38 L18 18 L8 34 L0 20 Z" />
          {[18, 40, 64, 88, 106].map((x, i) => (
            <path key={i} d={`M${x} 118 L${x - 5} 96 L${x} ${78 - (i % 2) * 12} L${x + 5} 96 Z`} fill={c(z.prop)} opacity="0.9" />
          ))}
        </g>
      ) : m.backdrop === "hills" ? (
        <g>
          <path d="M40 92 L70 40 L100 92 Z" fill={c(z.far)} />
          <path d="M62 54 L70 40 L78 54 L74 52 L70 56 L66 52 Z" fill={c(z.cap)} />
          <ellipse cx="20" cy="104" rx="50" ry="20" fill={c(z.ground)} opacity="0.75" />
          <ellipse cx="100" cy="106" rx="50" ry="18" fill={c(z.ground)} opacity="0.85" />
          {[16, 50, 88].map((x, i) => (
            <g key={i}>
              <rect x={x - 1.5} y={96} width={3} height={14} fill={c(z.prop)} />
              <circle cx={x} cy={92} r={9} fill={c(z.accent)} />
            </g>
          ))}
        </g>
      ) : m.backdrop === "moon" ? (
        <g>
          <ellipse cx="30" cy="112" rx="60" ry="18" fill={c(z.far)} />
          <ellipse cx="100" cy="114" rx="50" ry="16" fill={c(z.far)} opacity="0.9" />
        </g>
      ) : (
        <g>
          {[
            [-10, 50, 30],
            [40, 64, 26],
            [80, 46, 34],
          ].map(([x, h, w], i) => (
            <g key={i}>
              {m.backdrop === "volcano" ? (
                <>
                  <path d={`M${x} 112 L${x + w - 6} ${h} L${x + w + 6} ${h} L${x + 2 * w} 112 Z`} fill={c(z.far)} />
                  <ellipse cx={x + w} cy={h} rx={7} ry={2.5} fill={c(z.cap)} />
                  <circle cx={x + w} cy={h - 4} r={10} fill={c(z.glow)} opacity="0.35" />
                </>
              ) : (
                <>
                  <path d={`M${x} 112 L${x + w} ${h} L${x + 2 * w} 112 Z`} fill={c(z.far)} />
                  <path d={`M${x + w * 0.7} ${h + 14} L${x + w} ${h} L${x + w * 1.3} ${h + 14} L${x + w * 1.1} ${h + 11} L${x + w} ${h + 16} L${x + w * 0.9} ${h + 11} Z`} fill={c(z.cap)} />
                </>
              )}
            </g>
          ))}
          {m.backdrop === "bergs" && <rect x="0" y="100" width="120" height="14" fill={c(z.water)} />}
          {m.props === "pine" && [10, 26, 44, 78, 96, 112].map((x, i) => <path key={i} d={`M${x} ${92 - (i % 3) * 6} L${x - 6} 114 L${x + 6} 114 Z`} fill={c(z.prop)} />)}
          {m.props === "icespire" && [14, 34, 86, 106].map((x, i) => <path key={i} d={`M${x} ${88 - (i % 2) * 8} L${x - 3.5} 112 L${x + 3.5} 112 Z`} fill={c(z.prop)} />)}
          {m.props === "basalt" && [12, 30, 84, 104].map((x, i) => <rect key={i} x={x} y={96 - (i % 2) * 8} width={7} height={20} fill={c(z.prop)} />)}
        </g>
      )}
      <rect y="112" width="120" height="38" fill={c(z.ground)} />
      <rect y="122" width="120" height="3" fill={c(z.track)} />
    </svg>
  );
}

function useBoard(me?: string) {
  return useQuery({
    queryKey: ["lofi-board", me],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await fetch(api(`/api/game${me ? `?address=${me}` : ""}`));
      if (!res.ok) throw new Error("Leaderboard unavailable");
      return (await res.json()) as {
        week: string;
        top: { address: string; score: number; onWalrus?: boolean }[];
        mine: { score: number; rank: number } | null;
        prize: string | null;
      };
    },
  });
}

function Leaderboard({ me }: { me?: string }) {
  const board = useBoard(me);
  if (board.isPending) return <div className="h-32 animate-pulse rounded-xl bg-card/60" />;
  if (board.isError) return <p className="rounded-xl border bg-card/60 p-4 text-center text-sm text-muted-foreground">Leaderboard unavailable right now.</p>;
  const d = board.data;
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>This week · {d.week}</span>
        {d.mine && (
          <span className="text-primary">
            You: #{d.mine.rank} · {d.mine.score.toLocaleString()}
          </span>
        )}
      </div>
      {d.prize && <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-xs text-amber-200">🏆 {d.prize}</p>}
      {!d.top.length ? (
        <p className="rounded-xl border bg-card/60 p-4 text-center text-sm text-muted-foreground">No scores yet this week. Be the first!</p>
      ) : (
        <ol className="divide-y overflow-hidden rounded-xl border bg-card/60">
          {d.top.map((r, i) => (
            <li key={r.address} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${me && r.address === me ? "bg-primary/10" : ""}`}>
              <span className={`w-6 text-center font-semibold ${i === 0 ? "text-amber-300" : i === 1 ? "text-slate-300" : i === 2 ? "text-orange-300" : "text-muted-foreground"}`}>
                {i < 3 ? <Medal className="mx-auto h-4 w-4" /> : i + 1}
              </span>
              <span className="flex-1 font-mono text-xs">{me && r.address === me ? "You" : shortAddress(r.address)}</span>
              {r.onWalrus && <span title="Record run stored on Walrus">🦭</span>}
              <span className="font-semibold">{r.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="text-center text-[11px] text-muted-foreground">
        Every score is replayed and verified by the server, and signed by your wallet. 🦭 = record run stored on Walrus. New course every Monday (UTC).
      </p>
    </section>
  );
}

function SnowShop({ stats, onChange }: { stats: GameStats; onChange: (s: GameStats) => void }) {
  const balance = flakeBalance(stats);
  return (
    <section className="space-y-2">
      <p className="text-center text-xs text-muted-foreground">
        Spend snowflakes on themes for the whole wallet. You have <span className="font-semibold text-foreground">{balance.toLocaleString()}</span> ❄️
      </p>
      <ul className="grid grid-cols-2 gap-2">
        {THEMES.map((t) => {
          const owned = stats.themes.includes(t.id);
          const active = stats.activeTheme === t.id;
          const afford = balance >= t.cost;
          return (
            <li key={t.id} className={`rounded-xl border p-3 ${active ? "border-primary" : "bg-card/60"}`}>
              <div
                className="h-10 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]})`,
                }}
              />
              <p className="mt-2 text-sm font-semibold">{t.name}</p>
              {active ? (
                <p className="mt-1 text-xs text-primary">In use</p>
              ) : owned ? (
                <button
                  onClick={() => {
                    applyTheme(t.id);
                    onChange({ ...stats, activeTheme: t.id });
                  }}
                  className="mt-1 w-full rounded-lg bg-accent py-1.5 text-xs font-semibold"
                >
                  Use
                </button>
              ) : (
                <button
                  disabled={!afford}
                  onClick={() => {
                    applyTheme(t.id);
                    onChange({
                      ...stats,
                      spentFlakes: stats.spentFlakes + t.cost,
                      themes: [...stats.themes, t.id],
                      activeTheme: t.id,
                    });
                  }}
                  className="mt-1 w-full rounded-lg bg-primary py-1.5 text-xs font-semibold text-primary-foreground disabled:bg-accent disabled:text-muted-foreground"
                >
                  {t.cost} ❄️
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-center text-[11px] text-muted-foreground">Snowflakes are just for fun — they have no money value and stay on this device.</p>
    </section>
  );
}

let webgl: boolean | null = null;
/** Can this device draw WebGL? (checked once, without loading three.js) */
function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement("canvas");
    webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    webgl = false;
  }
  return webgl;
}
