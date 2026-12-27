import { YetiMark } from "../../components/YetiMark";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Crown, Play, Snowflake, Trophy } from "lucide-react";
import { mapById } from "../game/maps";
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

export function LofiRunPreview({ onOpen }: { onOpen: () => void }) {
  const { active } = useWallet();
  const me = active?.address;
  const [best, setBest] = useState(() => (me ? loadStats(me).best : 0));
  const [reset, setReset] = useState(untilReset);
  // The world picked in the game; the card shows a real frame from that world.
  const [world] = useState(() => {
    try {
      return mapById(localStorage.getItem("suish.gameMap"));
    } catch {
      return mapById(null);
    }
  });
  const openGame = (screen: "home" | "worlds" = "home") => {
    window.location.hash = `game?play=${screen}`;
  };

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
      <div className="overflow-hidden rounded-3xl bg-[#060d1f] ring-1 ring-white/10">
        {/* A real frame from the 3D game, in the world you picked */}
        <div role="button" tabIndex={0} onClick={() => openGame()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openGame())} className="group cursor-pointer text-white">
          <div className="relative aspect-[5/2] w-full overflow-hidden">
            <img src={`/game/worlds/${world.id}.webp`} alt={`Lofi Run in ${world.name}`} className="lofi-kenburns absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#060d1f] to-transparent" />
            <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/40 px-2.5 py-1 text-[11px] font-semibold backdrop-blur">
              <Snowflake className="h-3 w-3" /> Weekly race{board.data?.week ? ` · ${board.data.week}` : ""}
            </span>
          </div>
          <div className="-mt-3 flex items-center justify-between gap-3 px-3.5 pb-1">
            <div className="relative min-w-0">
              <p className="text-2xl leading-none font-black tracking-tight italic">LOFI RUN</p>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openGame("worlds");
                }}
                className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full bg-white/[0.07] py-1 pr-2 pl-2.5 text-xs font-semibold ring-1 ring-white/10 hover:bg-white/[0.12]"
              >
                <span className="truncate">
                  {world.icon} {world.name}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </button>
            </div>
            <span className="relative flex shrink-0 items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-base font-black text-primary-foreground shadow-lg shadow-primary/30 transition group-hover:scale-105">
              <Play className="h-4 w-4 fill-current" /> PLAY
            </span>
          </div>
        </div>

        {/* Stats, styled like the game's own home screen */}
        <button onClick={onOpen} className="flex w-full items-center gap-2 px-3 pt-2 pb-3 text-left text-white">
          <Chip icon={<Trophy className="h-3.5 w-3.5 text-amber-300" />} label="Best" value={best ? best.toLocaleString() : "—"} />
          <Chip icon={<Crown className="h-3.5 w-3.5 text-amber-200" />} label="Rank" value={mine ? `#${mine.rank}` : "—"} />
          <Chip icon={<Trophy className="h-3.5 w-3.5 text-sky-300" />} label="Top" value={top != null ? top.toLocaleString() : "—"} />
          <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
        {board.data?.prize && (
          <p className="flex items-center gap-1.5 border-t border-white/10 bg-amber-300/10 px-3.5 py-2 text-xs text-amber-200">
            <Trophy className="h-3.5 w-3.5" /> {board.data.prize}
          </p>
        )}
      </div>
    </section>
  );
}

function Chip({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-sm ring-1 ring-white/10">
      {icon}
      <span className="text-[11px] text-white/55">{label}</span>
      <span className="truncate font-bold tabular-nums">{value}</span>
    </span>
  );
}
