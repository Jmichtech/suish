/**
 * Lofi Run simulation — pure and deterministic, shared by the browser and the server.
 *
 * Same seed + same inputs ⇒ same run on every device, so the server can replay a run from its
 * input log and confirm the score. Rules that keep it deterministic:
 *  - fixed time step (STEP), never the frame's real dt
 *  - a seeded integer PRNG (mulberry32), never Math.random
 *  - only + − × ÷ on doubles in game logic (no Math.sin/cos/pow, which can differ between JS engines)
 *  - the world spawns at a fixed x, independent of screen size
 */

export const STEP = 1 / 120;
export const GROUND = 238;
export const PLAYER_X = 70;
export const R = 15;
const GRAVITY = 1900;
const JUMP_V = -640;
const SPAWN_X = 760;
/** Longest run we accept (60 minutes of game time). */
export const MAX_STEPS = 120 * 60 * 60;

export type ObstacleKind = "rock" | "tree" | "ice";
export interface Obstacle {
  x: number;
  w: number;
  h: number;
  kind: ObstacleKind;
}
export interface Flake {
  x: number;
  y: number;
  taken: boolean;
}
export type SimEvent = { kind: "jump" } | { kind: "land" } | { kind: "flake"; x: number; y: number } | { kind: "dead" };

/** FNV-1a: a stable 32-bit seed from any string (e.g. the ISO week "2026-W51"). */
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** ISO week like "2026-W51" (UTC). Everyone races the same course within a week. */
export function isoWeek(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

// Flake arc heights for 1, 2 or 3 flakes (precomputed so no Math.sin is needed).
const ARC: Record<number, number[]> = { 1: [0], 2: [0, 0], 3: [0, 14, 0] };

export class Sim {
  private s: number;
  step = 0;
  dist = 0;
  speed = 230;
  flakes = 0;
  y = GROUND - R;
  vy = 0;
  jumps = 0;
  dead = false;
  obstacles: Obstacle[] = [];
  items: Flake[] = [];
  /** Things that happened since the renderer last drained them (for particles/sounds). */
  events: SimEvent[] = [];
  private nextGap = 320;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** mulberry32 → [0, 1) */
  private rand(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  get score(): number {
    return Math.floor(this.dist / 10) + this.flakes * 10;
  }

  get time(): number {
    return this.step * STEP;
  }

  /** Jump (double-jump allowed). Returns whether the jump happened. */
  press(): boolean {
    if (this.dead || this.jumps >= 2) return false;
    this.vy = JUMP_V * (this.jumps === 0 ? 1 : 0.85);
    this.jumps++;
    this.events.push({ kind: "jump" });
    return true;
  }

  tick(): void {
    if (this.dead) return;
    this.step++;
    const t = this.step * STEP;
    this.speed = Math.min(620, 230 + t * 9);
    const dx = this.speed * STEP;
    this.dist += dx;

    this.vy += GRAVITY * STEP;
    this.y += this.vy * STEP;
    if (this.y >= GROUND - R) {
      if (this.vy > 300) this.events.push({ kind: "land" });
      this.y = GROUND - R;
      this.vy = 0;
      this.jumps = 0;
    }

    this.nextGap -= dx;
    if (this.nextGap <= 0) this.spawn(t);

    for (const o of this.obstacles) o.x -= dx;
    for (const f of this.items) f.x -= dx;
    this.obstacles = this.obstacles.filter((o) => o.x + o.w > -40);
    this.items = this.items.filter((f) => f.x > -20 && !f.taken);

    const px = PLAYER_X;
    const py = this.y;
    for (const o of this.obstacles) {
      const top = GROUND - o.h;
      const pad = o.kind === "tree" ? 6 : 4;
      const cx = Math.max(o.x + pad, Math.min(px, o.x + o.w - pad));
      const cy = Math.max(top + pad, Math.min(py, GROUND));
      const ddx = px - cx;
      const ddy = py - cy;
      if (ddx * ddx + ddy * ddy < (R - 3) * (R - 3)) {
        this.dead = true;
        this.events.push({ kind: "dead" });
        return;
      }
    }
    for (const f of this.items) {
      const ddx = px - f.x;
      const ddy = py - f.y;
      if (ddx * ddx + ddy * ddy < (R + 9) * (R + 9)) {
        f.taken = true;
        this.flakes++;
        this.events.push({ kind: "flake", x: f.x, y: f.y });
      }
    }
  }

  private spawn(t: number) {
    const roll = this.rand();
    const kind: ObstacleKind = roll < 0.45 ? "rock" : roll < 0.85 ? "tree" : "ice";
    const o: Obstacle =
      kind === "rock"
        ? { x: SPAWN_X, w: 26 + this.rand() * 14, h: 18 + this.rand() * 10, kind }
        : kind === "tree"
          ? { x: SPAWN_X, w: 26, h: 44 + this.rand() * 18, kind }
          : { x: SPAWN_X, w: 54 + this.rand() * 20, h: 8, kind };
    this.obstacles.push(o);
    // Pairs later in the run (the rand() call happens either way so the sequence stays aligned).
    const pair = this.rand();
    if (t > 20 && pair < 0.25) this.obstacles.push({ x: o.x + o.w + 34, w: 24, h: 20, kind: "rock" });
    if (this.rand() < 0.7) {
      const n = 1 + Math.floor(this.rand() * 3);
      const fy = GROUND - 70 - this.rand() * 60;
      for (let i = 0; i < n; i++) this.items.push({ x: o.x + o.w / 2 - 22 + i * 22, y: fy - ARC[n][i], taken: false });
    }
    this.nextGap = 210 + this.speed * 0.35 + this.rand() * 260;
  }
}

/** A recorded run: the step indices at which the player pressed jump, and the step it ended on. */
export interface Replay {
  v: 1;
  week: string;
  presses: number[];
  steps: number;
}

/** Re-run a replay. Returns the outcome the server compares against the claimed score. */
export function replay(r: Replay): { score: number; flakes: number; dead: boolean; steps: number } {
  const sim = new Sim(seedFrom(r.week));
  let p = 0;
  const limit = Math.min(r.steps, MAX_STEPS);
  while (!sim.dead && sim.step < limit) {
    while (p < r.presses.length && r.presses[p] === sim.step) {
      sim.press();
      p++;
    }
    sim.tick();
  }
  return { score: sim.score, flakes: sim.flakes, dead: sim.dead, steps: sim.step };
}

/** Basic shape checks before replaying untrusted input. */
export function validReplay(r: unknown): r is Replay {
  const x = r as Replay;
  if (!x || x.v !== 1 || typeof x.week !== "string" || !Number.isInteger(x.steps) || x.steps < 1 || x.steps > MAX_STEPS) return false;
  if (!Array.isArray(x.presses) || x.presses.length > x.steps) return false;
  let prev = -1;
  for (const s of x.presses) {
    if (!Number.isInteger(s) || s < prev || s >= x.steps) return false;
    prev = s;
  }
  return true;
}
