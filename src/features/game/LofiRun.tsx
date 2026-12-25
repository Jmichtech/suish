import { YetiMark } from "../../components/YetiMark";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Crown, Ghost, Medal, Palette, Play, RotateCcw, Share2, Snowflake, Square, Trophy } from "lucide-react";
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
import { MAPS, ZONE_METERS, hex as hexColor, mapById } from "./maps";
import { THEMES, applyTheme, flakeBalance, loadStats, saveStats, type GameStats } from "./stats";

type Panel = "leaderboard" | "shop";

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
/** Must match server/game.ts. */
async function replayHash(r: Replay) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.week}|${r.steps}|${r.presses.join(",")}`))).slice(0, 32);
}
const scoreMessage = (score: number, flakes: number, steps: number, hash: string, token: string) =>
  `Lofi Run score ${score} flakes ${flakes} steps ${steps} replay ${hash} session ${token}`;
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
  const [ghostLive, setGhostLive] = useState<{ score: number; dead: boolean } | null>(null);
  const [useGhost, setUseGhost] = useState(true);
  const [stats, setStats] = useState<GameStats>(() => loadStats(addr));
  const [newBest, setNewBest] = useState(false);
  const [rank, setRank] = useState<{ text: string; ok: boolean; rank?: number } | null>(null);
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
  const [zone, setZone] = useState<{ name: string; meters: number; key: number } | null>(null);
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
    session.current = fetch(api("/api/game"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", address: wallet.active.address }) })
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
    const next: GameStats = { ...cur, games: cur.games + 1, totalFlakes: cur.totalFlakes + f, best: Math.max(cur.best, s) };
    setNewBest(s > cur.best);
    saveStats(addr, next);
    setStats(next);
    submitScore(s, f, run);
  }, [state, addr, startSession, submitScore]);

  const week = engineRef.current?.week ?? "";
  const isRecord = rank?.ok && rank.rank === 1 && !!lastRun;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <YetiMark size={46} badge="game" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Lofi Run</h1>
          <p className="text-xs text-muted-foreground">Tap to jump, tap again to double-jump. Same course for everyone this week.</p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p className="flex items-center justify-end gap-1">
            <Trophy className="h-3.5 w-3.5 text-amber-300" /> Best {stats.best.toLocaleString()}
          </p>
          <p className="flex items-center justify-end gap-1 text-sm font-semibold text-foreground">
            <Snowflake className="h-3.5 w-3.5 text-sky-300" /> {flakeBalance(stats).toLocaleString()}
          </p>
        </div>
      </div>

      {ghostRun && !ghostIsMe && (
        <label className="flex items-center justify-between gap-3 rounded-xl border bg-card/60 px-3 py-2 text-xs">
          <span className="flex items-center gap-2">
            <Ghost className="h-4 w-4 text-sky-300" />
            Race the ghost of this week's #1 ({(ghost.data?.score ?? 0).toLocaleString()}){ghost.data?.fromWalrus ? " · loaded from Walrus 🦭" : ""}
          </span>
          <input type="checkbox" checked={useGhost} onChange={(e) => setUseGhost(e.target.checked)} disabled={state === "playing"} />
        </label>
      )}

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {MAPS.map((m) => {
          const z = { ...m.base, ...m.zones[0] };
          const on = m.id === mapId;
          return (
            <button
              key={m.id}
              disabled={state === "playing"}
              onClick={() => pickMap(m.id)}
              className={`relative flex w-[92px] shrink-0 flex-col items-start overflow-hidden rounded-xl p-2 text-left text-white transition disabled:opacity-50 ${on ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "opacity-80 hover:opacity-100"}`}
              style={{ background: `linear-gradient(160deg, ${hexColor(z.skyTop)}, ${hexColor(z.skyMid)} 55%, ${hexColor(z.skyLow)})` }}
            >
              <span className="text-xl leading-none drop-shadow">{m.icon}</span>
              <span className="mt-3 text-[11px] font-semibold leading-tight drop-shadow">{m.name}</span>
              <span className="absolute inset-x-0 bottom-0 h-1.5" style={{ background: hexColor(z.ground) }} />
            </button>
          );
        })}
      </div>
      <p className="-mt-2 text-[11px] text-muted-foreground">
        {map.icon} {map.blurb} · {map.zones.map((z) => z.name).join(" → ")} · new zone every {ZONE_METERS.toLocaleString()} m
      </p>

      <div className="relative overflow-hidden rounded-2xl border shadow-xl">
        <canvas
          key={`${mode}-${mapId}`}
          ref={canvasRef}
          onPointerDown={(e) => {
            e.preventDefault();
            engineRef.current?.press();
          }}
          className="block aspect-[4/3] max-h-[60vh] w-full touch-none select-none"
        />

        {state === "playing" && zone && (
          <div key={zone.key} className="suish-zone pointer-events-none absolute inset-x-0 top-[22%] flex flex-col items-center text-white">
            <span className="text-[11px] font-semibold uppercase tracking-[0.3em] opacity-90 drop-shadow">{zone.meters > 0 ? `${zone.meters.toLocaleString()} m` : map.name}</span>
            <span className="text-2xl font-extrabold tracking-tight drop-shadow-[0_4px_14px_rgba(0,0,0,0.55)]">{zone.name}</span>
          </div>
        )}
        {state === "playing" && !zone && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-[10px] font-semibold text-white/90 backdrop-blur">
              {map.icon} {zoneName}
            </span>
          </div>
        )}

        {state === "playing" && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3 text-sm font-semibold text-white drop-shadow">
            <span>{score.toLocaleString()}</span>
            {ghostLive && (
              <span className="flex items-center gap-1 text-sky-200">
                <Ghost className="h-4 w-4" /> {ghostLive.dead ? "crashed" : ghostLive.score.toLocaleString()}
              </span>
            )}
            <span className="flex items-center gap-1">
              <img src="/logos/SUI.svg" alt="" className="h-4 w-4 rounded-full" /> {flakes}
            </span>
          </div>
        )}

        {state !== "playing" && hasWebGL() && (
          <div className="absolute right-2 top-2 z-10 flex rounded-full bg-black/40 p-0.5 text-[11px] font-semibold text-white backdrop-blur">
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
        )}

        {loading3d && <div className="absolute inset-0 grid place-items-center bg-[#0b1630] text-xs text-sky-200">Loading 3D slopes…</div>}

        {state === "ready" && (
          <button onClick={() => engineRef.current?.start()} className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/25 text-white">
            <span className="text-3xl font-extrabold tracking-tight drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]">Lofi Run</span>
            <span className="-mt-2 text-sm font-semibold opacity-95 drop-shadow">
              {map.icon} {map.name}
            </span>
            <span className="-mt-1 text-xs font-medium opacity-90">Grab SUI coins · golden $LOFI coins are rare</span>
            <span className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 font-semibold text-primary-foreground">
              <Play className="h-4 w-4" /> Tap to start
            </span>
            <span className="text-xs opacity-80">Space / ↑ on a keyboard</span>
          </button>
        )}

        {state === "over" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/45 p-4 text-center text-white backdrop-blur-[2px]">
            <p className="text-sm uppercase tracking-widest opacity-80">{newBest ? "New best!" : "Wipeout"}</p>
            <p className="text-4xl font-bold">{score.toLocaleString()}</p>
            <p className="flex items-center gap-1 text-sm opacity-90">
              <img src="/logos/SUI.svg" alt="" className="h-4 w-4 rounded-full" /> {flakes} coin{flakes === 1 ? "" : "s"} · +{flakes} <Snowflake className="h-3.5 w-3.5 text-sky-300" />
              {ghostLive && <span className="ml-2 text-sky-200">· {score > (ghostLive.score ?? 0) ? "you beat the ghost! 👻" : "the ghost wins this time"}</span>}
            </p>
            <p className={`min-h-5 text-xs ${rank?.ok === false ? "text-red-300" : "text-sky-200"}`}>{rank ? rank.text : wallet.active && score > 0 ? "Verifying your run…" : ""}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button onClick={() => engineRef.current?.start()} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 font-semibold text-primary-foreground">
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
        )}
      </div>

      {state === "over" && isRecord && lastRun && wallet.active && (
        <div className="rounded-xl border border-amber-300/40 bg-amber-300/10 p-3">
          <p className="mb-2 text-sm font-semibold text-amber-200">👑 You're #1 this week. Store your record run on Walrus?</p>
          <p className="mb-2 text-xs text-muted-foreground">Anyone can replay it, verify it, and race your ghost. It's saved on decentralized storage, not our server.</p>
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

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-card/60 p-1">
        {(
          [
            ["leaderboard", "Leaderboard", Crown],
            ["shop", "Snow Shop", Palette],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setPanel(id)} className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${panel === id ? "bg-primary/20 text-primary" : "text-muted-foreground"}`}>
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

function Leaderboard({ me }: { me?: string }) {
  const board = useQuery({
    queryKey: ["lofi-board", me],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await fetch(api(`/api/game${me ? `?address=${me}` : ""}`));
      if (!res.ok) throw new Error("Leaderboard unavailable");
      return (await res.json()) as { week: string; top: { address: string; score: number; onWalrus?: boolean }[]; mine: { score: number; rank: number } | null; prize: string | null };
    },
  });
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
              <span className={`w-6 text-center font-semibold ${i === 0 ? "text-amber-300" : i === 1 ? "text-slate-300" : i === 2 ? "text-orange-300" : "text-muted-foreground"}`}>{i < 3 ? <Medal className="mx-auto h-4 w-4" /> : i + 1}</span>
              <span className="flex-1 font-mono text-xs">{me && r.address === me ? "You" : shortAddress(r.address)}</span>
              {r.onWalrus && <span title="Record run stored on Walrus">🦭</span>}
              <span className="font-semibold">{r.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="text-center text-[11px] text-muted-foreground">Every score is replayed and verified by the server, and signed by your wallet. 🦭 = record run stored on Walrus. New course every Monday (UTC).</p>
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
              <div className="h-10 rounded-lg" style={{ background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]})` }} />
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
                    onChange({ ...stats, spentFlakes: stats.spentFlakes + t.cost, themes: [...stats.themes, t.id], activeTheme: t.id });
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
