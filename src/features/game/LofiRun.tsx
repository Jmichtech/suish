import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, Check, Crown, Gamepad2, Loader2, Lock, Medal, Palette, Play, RotateCcw, Snowflake, Trophy } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { useNetwork } from "../../wallet/network";
import { SUI_TYPE } from "../../hooks/usePortfolio";
import { LOFI_TYPE } from "../../lib/tokens";
import { shortAddress } from "../../lib/format";
import { badgesConfig, claimTx, fetchBadges } from "../../lib/badges";
import { swapLink } from "../HomeView";
import { LofiRun as Engine, type GameState } from "./engine";
import { BADGE_DEFS, THEMES, applyTheme, flakeBalance, loadStats, saveStats, type GameStats } from "./stats";

type Panel = "leaderboard" | "badges" | "shop";

const scoreMessage = (score: number, flakes: number, token: string) => `Lofi Run score ${score} flakes ${flakes} session ${token}`;

export function LofiRun({ goTo }: { goTo: (t: string) => void }) {
  const wallet = useWallet();
  const { network } = useNetwork();
  const queryClient = useQueryClient();
  const addr = wallet.active?.address ?? "guest";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [state, setState] = useState<GameState>("ready");
  const [score, setScore] = useState(0);
  const [flakes, setFlakes] = useState(0);
  const [stats, setStats] = useState<GameStats>(() => loadStats(addr));
  const [newBest, setNewBest] = useState(false);
  const [rank, setRank] = useState<{ text: string; ok: boolean } | null>(null);
  const [panel, setPanel] = useState<Panel>("leaderboard");
  const live = useRef({ score: 0, flakes: 0 });
  const session = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    setStats(loadStats(addr));
  }, [addr]);

  const startSession = useCallback(() => {
    if (!wallet.active) return;
    session.current = fetch("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", address: wallet.active.address }) })
      .then((r) => r.json())
      .then((d) => d.token ?? null)
      .catch(() => null);
  }, [wallet.active]);

  const submitScore = useCallback(
    async (s: number, f: number) => {
      const token = await session.current;
      session.current = null;
      if (!token || s <= 0 || !wallet.active) return;
      try {
        const { signature } = await wallet.getActiveKeypair().signPersonalMessage(new TextEncoder().encode(scoreMessage(s, f, token)));
        const res = await fetch("/api/game", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "submit", address: wallet.active.address, score: s, flakes: f, token, signature }),
        });
        const d = await res.json().catch(() => ({}));
        setRank(res.ok ? { text: `#${d.rank} this week`, ok: true } : { text: d.error ?? "Score not saved", ok: false });
        queryClient.invalidateQueries({ queryKey: ["lofi-board"] });
      } catch {
        setRank({ text: "Couldn't reach the leaderboard", ok: false });
      }
    },
    [wallet, queryClient],
  );

  useEffect(() => {
    const engine = new Engine(canvasRef.current!, {
      onScore: (s, f) => {
        live.current = { score: s, flakes: f };
        setScore(s);
        setFlakes(f);
      },
      onState: (s) => setState(s),
    });
    engineRef.current = engine;
    const onResize = () => engine.resize();
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp") {
        e.preventDefault();
        engine.press();
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      engine.destroy();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Run lifecycle: open a leaderboard session at start; save stats + submit at the end.
  useEffect(() => {
    if (state === "playing") {
      setNewBest(false);
      setRank(null);
      startSession();
      return;
    }
    if (state !== "over") return;
    const { score: s, flakes: f } = live.current;
    const cur = loadStats(addr);
    const next: GameStats = { ...cur, games: cur.games + 1, totalFlakes: cur.totalFlakes + f, best: Math.max(cur.best, s) };
    setNewBest(s > cur.best);
    saveStats(addr, next);
    setStats(next);
    submitScore(s, f);
  }, [state, addr, startSession, submitScore]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="rounded-2xl bg-primary/15 p-2.5 text-primary">
          <Gamepad2 className="h-6 w-6" />
        </div>
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Lofi Run</h1>
          <p className="text-xs text-muted-foreground">Tap to jump, tap again to double-jump.</p>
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

      <div className="relative overflow-hidden rounded-2xl border shadow-xl">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            e.preventDefault();
            engineRef.current?.press();
          }}
          className="block aspect-[4/3] max-h-[60vh] w-full touch-none select-none"
        />

        {state === "playing" && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3 text-sm font-semibold text-white drop-shadow">
            <span>{score.toLocaleString()}</span>
            <span className="flex items-center gap-1">
              <Snowflake className="h-4 w-4 text-sky-300" /> {flakes}
            </span>
          </div>
        )}

        {state === "ready" && (
          <button onClick={() => engineRef.current?.start()} className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/25 text-white">
            <span className="text-2xl font-bold drop-shadow">Lofi Run</span>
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
              <Snowflake className="h-4 w-4 text-sky-300" /> +{flakes} snowflake{flakes === 1 ? "" : "s"}
            </p>
            <p className={`min-h-5 text-xs ${rank?.ok === false ? "text-red-300" : "text-sky-200"}`}>{rank ? rank.text : wallet.active && score > 0 ? "Saving to leaderboard…" : ""}</p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => engineRef.current?.start()} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 font-semibold text-primary-foreground">
                <RotateCcw className="h-4 w-4" /> Again
              </button>
              <button onClick={() => goTo(swapLink(SUI_TYPE, LOFI_TYPE))} className="rounded-full bg-white/15 px-5 py-2.5 font-semibold">
                Buy $LOFI
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-card/60 p-1">
        {(
          [
            ["leaderboard", "Leaderboard", Crown],
            ["badges", "Badges", Award],
            ["shop", "Snow Shop", Palette],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setPanel(id)} className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${panel === id ? "bg-primary/20 text-primary" : "text-muted-foreground"}`}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {panel === "leaderboard" && <Leaderboard me={wallet.active?.address} />}
      {panel === "badges" && <Badges stats={stats} owner={wallet.active?.address} mainnet={network === "mainnet"} signAndExecute={wallet.signAndExecute} goTo={goTo} />}
      {panel === "shop" && (
        <SnowShop
          stats={stats}
          onChange={(s) => {
            saveStats(addr, s);
            setStats(s);
          }}
        />
      )}
    </div>
  );
}

function Leaderboard({ me }: { me?: string }) {
  const board = useQuery({
    queryKey: ["lofi-board", me],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await fetch(`/api/game${me ? `?address=${me}` : ""}`);
      if (!res.ok) throw new Error("Leaderboard unavailable");
      return (await res.json()) as { week: string; top: { address: string; score: number }[]; mine: { score: number; rank: number } | null; prize: string | null };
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
              <span className="font-semibold">{r.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="text-center text-[11px] text-muted-foreground">Scores are signed by your Suish wallet. Resets every Monday (UTC).</p>
    </section>
  );
}

function Badges({
  stats,
  owner,
  mainnet,
  signAndExecute,
  goTo,
}: {
  stats: GameStats;
  owner?: string;
  mainnet: boolean;
  signAndExecute: ReturnType<typeof useWallet>["signAndExecute"];
  goTo: (t: string) => void;
}) {
  const cfg = badgesConfig();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const owned = useQuery({
    queryKey: ["lofi-badges", cfg?.packageId, owner],
    enabled: !!cfg && !!owner && mainnet,
    queryFn: () => fetchBadges(cfg!, owner!),
  });

  if (!cfg)
    return (
      <p className="rounded-xl border bg-card/60 p-4 text-center text-sm text-muted-foreground">
        On-chain badges are coming soon.{" "}
        <button onClick={() => goTo("settings")} className="text-primary">
          Developer setup
        </button>
      </p>
    );

  const claim = async (kind: number) => {
    setErr(null);
    setBusy(kind);
    try {
      await signAndExecute(claimTx(cfg, kind, stats.best));
      queryClient.invalidateQueries({ queryKey: ["lofi-badges"] });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(/Insufficient|gas/i.test(m) ? "You need a little SUI for gas." : /EAlreadyClaimed|abort.*, 2\)/i.test(m) ? "Already claimed." : m.slice(0, 140));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-2">
      {!mainnet && <p className="text-xs text-amber-300">Badges live on mainnet. Switch network in Settings.</p>}
      <ul className="grid grid-cols-2 gap-2">
        {BADGE_DEFS.map((b) => {
          const have = owned.data?.find((o) => o.kind === b.kind);
          const ok = b.eligible(stats);
          return (
            <li key={b.kind} className={`rounded-xl border p-3 text-center ${have ? "border-primary/50 bg-primary/10" : "bg-card/60"}`}>
              <img src={`/badges/${b.slug}.svg`} alt="" className={`mx-auto h-16 w-16 ${have || ok ? "" : "opacity-30 grayscale"}`} />
              <p className="mt-1 text-sm font-semibold">{b.name}</p>
              <p className="text-[11px] text-muted-foreground">{b.goal}</p>
              {have ? (
                <p className="mt-2 flex items-center justify-center gap-1 text-xs text-success">
                  <Check className="h-3.5 w-3.5" /> On-chain
                </p>
              ) : ok ? (
                <button onClick={() => claim(b.kind)} disabled={busy !== null || !mainnet || owned.isPending} className="mt-2 w-full rounded-lg bg-primary py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                  {busy === b.kind ? <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" /> : "Claim"}
                </button>
              ) : (
                <p className="mt-2 flex items-center justify-center gap-1 text-xs text-muted-foreground">
                  <Lock className="h-3 w-3" /> Locked
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p className="text-center text-xs text-destructive">{err}</p>}
      <p className="text-center text-[11px] text-muted-foreground">Badges are non-transferable NFTs on Sui — yours forever. Claiming costs a tiny bit of SUI gas.</p>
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
