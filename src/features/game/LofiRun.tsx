import { useEffect, useRef, useState } from "react";
import { Gamepad2, Play, RotateCcw, Snowflake, Trophy } from "lucide-react";
import { useWallet } from "../../wallet/WalletProvider";
import { SUI_TYPE } from "../../hooks/usePortfolio";
import { LOFI_TYPE } from "../../lib/tokens";
import { swapLink } from "../HomeView";
import { LofiRun as Engine, type GameState } from "./engine";

const BEST_KEY = "suish.lofirun.best.v1";

function loadBest(addr: string): number {
  try {
    return Number(JSON.parse(localStorage.getItem(BEST_KEY) || "{}")[addr]) || 0;
  } catch {
    return 0;
  }
}
function saveBest(addr: string, score: number) {
  try {
    const all = JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
    all[addr] = score;
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

export function LofiRun({ goTo }: { goTo: (t: string) => void }) {
  const { active } = useWallet();
  const addr = active?.address ?? "guest";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [state, setState] = useState<GameState>("ready");
  const [score, setScore] = useState(0);
  const [flakes, setFlakes] = useState(0);
  const [best, setBest] = useState(() => loadBest(addr));
  const [newBest, setNewBest] = useState(false);
  const scoreRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const engine = new Engine(canvas, {
      onScore: (s, f) => {
        scoreRef.current = s;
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

  useEffect(() => {
    if (state === "playing") setNewBest(false);
    if (state !== "over") return;
    const s = scoreRef.current;
    if (s > best) {
      setBest(s);
      saveBest(addr, s);
      setNewBest(true);
    }
  }, [state, best, addr]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="rounded-2xl bg-primary/15 p-2.5 text-primary">
          <Gamepad2 className="h-6 w-6" />
        </div>
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Lofi Run</h1>
          <p className="text-xs text-muted-foreground">Tap to jump, tap again to double-jump. Grab snowflakes.</p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p className="flex items-center justify-end gap-1">
            <Trophy className="h-3.5 w-3.5 text-amber-300" /> Best
          </p>
          <p className="text-base font-semibold text-foreground">{best.toLocaleString()}</p>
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
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 p-4 text-center text-white backdrop-blur-[2px]">
            <p className="text-sm uppercase tracking-widest opacity-80">{newBest ? "New best!" : "Wipeout"}</p>
            <p className="text-4xl font-bold">{score.toLocaleString()}</p>
            <p className="flex items-center gap-1 text-sm opacity-90">
              <Snowflake className="h-4 w-4 text-sky-300" /> {flakes} snowflake{flakes === 1 ? "" : "s"}
            </p>
            <div className="mt-3 flex gap-2">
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

      <p className="text-center text-[11px] text-muted-foreground">Distance + 10 per snowflake. It speeds up the longer you survive.</p>
    </div>
  );
}
