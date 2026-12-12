/** Per-account Lofi Run progress: best score, runs, snowflakes earned/spent, themes. Stored on this device. */
export interface GameStats {
  best: number;
  games: number;
  /** Lifetime snowflakes collected (badges use this). */
  totalFlakes: number;
  /** Snowflakes spent in the Snow Shop. Balance = totalFlakes − spentFlakes. */
  spentFlakes: number;
  themes: string[];
  activeTheme: string;
}

const KEY = "suish.lofirun.stats.v1";
const OLD_BEST_KEY = "suish.lofirun.best.v1";
export const STATS_EVENT = "suish:game-stats";

const empty = (): GameStats => ({ best: 0, games: 0, totalFlakes: 0, spentFlakes: 0, themes: ["glacier"], activeTheme: "glacier" });

function readAll(): Record<string, GameStats> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

export function loadStats(addr: string): GameStats {
  const s = readAll()[addr];
  if (s) return { ...empty(), ...s };
  // Carry over the best score saved by the first version of the game.
  try {
    const oldBest = Number(JSON.parse(localStorage.getItem(OLD_BEST_KEY) || "{}")[addr]) || 0;
    return { ...empty(), best: oldBest };
  } catch {
    return empty();
  }
}

export function saveStats(addr: string, s: GameStats) {
  try {
    const all = readAll();
    all[addr] = s;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent(STATS_EVENT, { detail: addr }));
}

export const flakeBalance = (s: GameStats) => Math.max(0, s.totalFlakes - s.spentFlakes);

// ── Themes (Snow Shop) ─────────────────────────────────────────────────────

export interface Theme {
  id: string;
  name: string;
  cost: number;
  /** Primary accent and the glow behind the page. */
  primary: string;
  primaryFg: string;
  glow: string;
  swatch: [string, string];
}

export const THEMES: Theme[] = [
  { id: "glacier", name: "Glacier", cost: 0, primary: "oklch(0.82 0.11 220)", primaryFg: "oklch(0.18 0.04 255)", glow: "oklch(0.32 0.08 230 / 0.45)", swatch: ["#7dd3fc", "#1e3a5f"] },
  { id: "aurora", name: "Aurora", cost: 50, primary: "oklch(0.84 0.15 165)", primaryFg: "oklch(0.2 0.05 180)", glow: "oklch(0.35 0.1 170 / 0.45)", swatch: ["#5eead4", "#134e4a"] },
  { id: "sunset", name: "Sunset Slope", cost: 120, primary: "oklch(0.8 0.14 50)", primaryFg: "oklch(0.22 0.06 40)", glow: "oklch(0.35 0.1 30 / 0.45)", swatch: ["#fdba74", "#7c2d12"] },
  { id: "violet", name: "Midnight Violet", cost: 200, primary: "oklch(0.78 0.14 300)", primaryFg: "oklch(0.2 0.06 300)", glow: "oklch(0.32 0.12 300 / 0.45)", swatch: ["#d8b4fe", "#3b0764"] },
  { id: "gold", name: "Golden Yeti", cost: 400, primary: "oklch(0.86 0.15 90)", primaryFg: "oklch(0.22 0.05 80)", glow: "oklch(0.35 0.09 85 / 0.45)", swatch: ["#fde047", "#713f12"] },
];

export function applyTheme(id: string) {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0];
  const root = document.documentElement.style;
  root.setProperty("--color-primary", t.primary);
  root.setProperty("--color-ring", t.primary);
  root.setProperty("--color-primary-foreground", t.primaryFg);
  document.body.style.backgroundImage = `radial-gradient(60rem 30rem at 50% -10%, ${t.glow}, transparent), radial-gradient(40rem 20rem at 100% 100%, oklch(0.3 0.07 260 / 0.25), transparent)`;
}

// ── Badge milestones (checked on this device; minted on Sui) ──────────────

export interface BadgeDef {
  kind: number;
  slug: string;
  name: string;
  goal: string;
  eligible: (s: GameStats) => boolean;
}

export const BADGE_DEFS: BadgeDef[] = [
  { kind: 0, slug: "first-run", name: "First Run", goal: "Finish one run", eligible: (s) => s.games >= 1 },
  { kind: 1, slug: "score-500", name: "Slope Rider", goal: "Score 500", eligible: (s) => s.best >= 500 },
  { kind: 2, slug: "score-1500", name: "Avalanche", goal: "Score 1,500", eligible: (s) => s.best >= 1500 },
  { kind: 3, slug: "score-3000", name: "Yeti Legend", goal: "Score 3,000", eligible: (s) => s.best >= 3000 },
  { kind: 4, slug: "snow-collector", name: "Snow Collector", goal: "Collect 100 snowflakes total", eligible: (s) => s.totalFlakes >= 100 },
];
