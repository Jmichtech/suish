import { useQuery } from "@tanstack/react-query";
import { Medal } from "lucide-react";
import { shortAddress } from "../../lib/format";
import { api } from "../../lib/api";
import { hex as hexColor, type MapDef } from "./maps";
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
export function WorldArt({ m }: { m: MapDef }) {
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
