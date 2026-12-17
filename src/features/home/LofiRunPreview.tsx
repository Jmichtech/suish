import { YetiMark } from "../../components/YetiMark";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Snowflake, Trophy } from "lucide-react";
import { api } from "../../lib/api";
import { useWallet } from "../../wallet/WalletProvider";
import { loadStats, STATS_EVENT } from "../game/stats";
import { SectionHead } from "./HomePreviews";

type Board = { week: string; top: { address: string; score: number }[]; mine: { score: number; rank: number } | null; prize: string | null };

/** Time until the next Monday 00:00 UTC, when a new course starts. */
function untilReset(now = Date.now()) {
  const d = new Date(now);
  const daysToMon = (8 - d.getUTCDay()) % 7 || 7;
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysToMon);
  const s = Math.max(0, Math.floor((next - now) / 1000));
  const dd = Math.floor(s / 86400);
  const hh = Math.floor((s % 86400) / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return dd > 0 ? `${dd}d ${hh}h` : `${hh}h ${mm}m`;
}

const FLAKES = Array.from({ length: 14 }, (_, i) => ({ left: (i * 37) % 100, delay: (i * 0.53) % 4, dur: 3.5 + ((i * 7) % 5) * 0.5, size: 2 + (i % 3) }));

export function LofiRunPreview({ onOpen }: { onOpen: () => void }) {
  const { active } = useWallet();
  const me = active?.address;
  const [best, setBest] = useState(() => (me ? loadStats(me).best : 0));
  const [reset, setReset] = useState(untilReset);

  useEffect(() => {
    const on = () => me && setBest(loadStats(me).best);
    on();
    window.addEventListener(STATS_EVENT, on);
    const t = setInterval(() => setReset(untilReset()), 30_000);
    return () => {
      window.removeEventListener(STATS_EVENT, on);
      clearInterval(t);
    };
  }, [me]);

  // Same cache key as the game's own leaderboard, so opening the game is instant.
  const board = useQuery({
    queryKey: ["lofi-board", me],
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await fetch(api(`/api/game${me ? `?address=${me}` : ""}`));
      if (!res.ok) throw new Error("unavailable");
      return (await res.json()) as Board;
    },
  });
  const top = board.data?.top[0]?.score ?? null;
  const mine = board.data?.mine;

  return (
    <section>
      <SectionHead title="Lofi Run" onOpen={onOpen} icon={<YetiMark size={28} badge="game" />} right={<span className="text-xs text-muted-foreground">New course in {reset}</span>} />
      <button onClick={onOpen} className="relative block w-full overflow-hidden rounded-3xl text-left ring-1 ring-white/10">
        {/* Scene */}
        <div className="relative h-36 bg-gradient-to-b from-[oklch(0.3_0.1_265)] via-[oklch(0.36_0.09_240)] to-[oklch(0.55_0.08_220)]">
          <div className="absolute top-4 right-6 h-8 w-8 rounded-full bg-white/80 shadow-[0_0_30px_8px] shadow-white/30" />
          {FLAKES.map((f, i) => (
            <span
              key={i}
              className="lofi-flake absolute top-0 rounded-full bg-white/80"
              style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s` }}
            />
          ))}
          <svg viewBox="0 0 400 144" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-24 w-full" aria-hidden>
            <path d="M0 80 L60 40 L110 78 L170 22 L240 84 L300 46 L360 76 L400 60 V144 H0Z" fill="oklch(0.42 0.06 245)" />
            <path d="M170 22 L150 40 L162 38 L172 46 L184 36 L190 41Z M60 40 L48 48 L58 47 L66 52 L72 46Z M300 46 L288 55 L298 53 L306 58 L314 52Z" fill="#eef6ff" opacity=".85" />
            <path d="M0 112 C80 92 150 120 230 104 C300 92 350 108 400 98 V144 H0Z" fill="#e8f3ff" />
          </svg>
          {/* Sled rider gliding over the slope */}
          <div className="lofi-sled absolute bottom-7 left-0 flex items-end">
            <span className="block h-5 w-5 rounded-full bg-white shadow ring-2 ring-sky-200" />
            <span className="-ml-3 block h-1.5 w-7 translate-y-1 rounded-full bg-amber-400" />
          </div>
          <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
            <Snowflake className="h-3 w-3" /> Weekly sled race{board.data?.week ? ` · ${board.data.week}` : ""}
          </span>
        </div>

        {/* Stats + play */}
        <div className="flex items-center gap-3 bg-card/80 p-3.5">
          <div className="grid flex-1 grid-cols-3 gap-2 text-center">
            {[
              ["Your best", best ? best.toLocaleString() : "—"],
              ["Your rank", mine ? `#${mine.rank}` : "—"],
              ["Top score", top != null ? top.toLocaleString() : "—"],
            ].map(([k, v]) => (
              <div key={k}>
                <p className="text-[10.5px] text-muted-foreground">{k}</p>
                <p className="font-bold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_8px_24px_-6px] shadow-primary/70">
            <Play className="h-5 w-5 translate-x-0.5 fill-current" />
          </span>
        </div>
        {board.data?.prize && (
          <p className="flex items-center gap-1.5 border-t border-white/5 bg-amber-300/10 px-3.5 py-2 text-xs text-amber-200">
            <Trophy className="h-3.5 w-3.5" /> {board.data.prize}
          </p>
        )}
      </button>
    </section>
  );
}
