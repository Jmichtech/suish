import { useQuery } from "@tanstack/react-query";
import { Medal } from "lucide-react";
import { shortAddress } from "../../lib/format";
import { api } from "../../lib/api";
import type { MapDef } from "./maps";
import { THEMES, applyTheme, flakeBalance, type GameStats } from "./stats";

export function HowRow({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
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

/** A tiny drawn scene for each world, in its first zone's colours. */
/** A real frame from the 3D game for this world (portrait, Lofi in shot). */
export function WorldArt({ m, className = "aspect-[4/5] w-full" }: { m: MapDef; className?: string }) {
  return <img src={`/game/worlds/${m.id}-p.webp`} alt={m.name} loading="lazy" draggable={false} className={`block object-cover ${className}`} />;
}

export function useBoard(me?: string) {
  return useQuery({
    queryKey: ["lofi-board", me],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await fetch(api(`/api/game${me ? `?address=${me}` : ""}`));
      if (!res.ok) throw new Error("Leaderboard unavailable");
      return (await res.json()) as { week: string; top: { address: string; score: number; onWalrus?: boolean }[]; mine: { score: number; rank: number } | null; prize: string | null };
    },
  });
}

export function Leaderboard({ me }: { me?: string }) {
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
      {d.prize && <p className="rounded-xl border border-border bg-accent p-3 text-xs text-amber-300">🏆 {d.prize}</p>}
      {!d.top.length ? (
        <p className="rounded-xl border bg-card/60 p-4 text-center text-sm text-muted-foreground">No scores yet this week. Be the first!</p>
      ) : (
        <ol className="divide-y overflow-hidden rounded-xl border bg-card/60">
          {d.top.map((r, i) => (
            <li key={r.address} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${me && r.address === me ? "bg-accent" : ""}`}>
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

export function SnowShop({ stats, onChange }: { stats: GameStats; onChange: (s: GameStats) => void }) {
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
export function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement("canvas");
    webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    webgl = false;
  }
  return webgl;
}
