/**
 * Lofi Run renderer: draws the deterministic Sim (sim.ts) on a canvas, records the player's
 * inputs as a Replay, and can race a ghost (someone else's replay) on the same weekly course.
 * Particles, squash and snowfall here are cosmetic only and may use Math.random freely.
 */

import { GROUND, PLAYER_X, R, STEP, Sim, isoWeek, seedFrom, type Obstacle, type Replay } from "./sim";

export type GameState = "ready" | "playing" | "over";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

const H = 300;

export interface GameCallbacks {
  onScore: (score: number, flakes: number) => void;
  onState: (s: GameState) => void;
  onGhost?: (ghost: { score: number; dead: boolean } | null) => void;
}

export class LofiRun {
  private ctx: CanvasRenderingContext2D;
  private W = 400;
  private scale = 1;
  private raf = 0;
  private last = 0;
  private acc = 0;

  state: GameState = "ready";
  readonly week = isoWeek();
  private sim = new Sim(seedFrom(this.week));
  private presses: number[] = [];

  private ghostReplay: Replay | null = null;
  private ghost: Sim | null = null;
  private ghostIdx = 0;

  private idleDist = 0;
  private bits: Particle[] = [];
  private snow: { x: number; y: number; r: number; s: number }[] = [];
  private squash = 0;
  private flash = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private cb: GameCallbacks,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
    for (let i = 0; i < 60; i++) this.snow.push({ x: Math.random() * 800, y: Math.random() * H, r: Math.random() * 1.6 + 0.4, s: Math.random() * 20 + 15 });
    this.raf = requestAnimationFrame(this.frame);
  }

  get score() {
    return this.sim.score;
  }
  get flakes() {
    return this.sim.flakes;
  }

  /** The finished (or in-progress) run as a replay the server can verify. */
  replay(): Replay {
    return { v: 1, week: this.week, presses: [...this.presses], steps: this.sim.step };
  }

  /** Race against this replay from the next start (null = no ghost). Ignored if it's another week's course. */
  setGhost(r: Replay | null) {
    this.ghostReplay = r && r.week === this.week ? r : null;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.scale = this.canvas.height / H;
    this.W = this.canvas.width / this.scale;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }

  start() {
    this.sim = new Sim(seedFrom(this.week));
    this.presses = [];
    this.ghost = this.ghostReplay ? new Sim(seedFrom(this.week)) : null;
    this.ghostIdx = 0;
    this.bits = [];
    this.acc = 0;
    this.state = "playing";
    this.last = performance.now();
    this.cb.onState("playing");
    this.cb.onScore(0, 0);
    this.cb.onGhost?.(this.ghost ? { score: 0, dead: false } : null);
  }

  /** Tap / space: start, or jump (double-jump allowed). */
  press() {
    if (this.state !== "playing") return this.start();
    const at = this.sim.step;
    if (this.sim.press()) this.presses.push(at);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.state === "playing") {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 12 && this.state === "playing") {
        this.stepOnce();
        this.acc -= STEP;
        n++;
      }
    } else {
      this.idleDist += 60 * dt;
    }
    this.cosmetics(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private stepOnce() {
    // Ghost: apply its recorded presses for this step, then advance in lockstep with the player.
    if (this.ghost && this.ghostReplay && !this.ghost.dead) {
      const g = this.ghostReplay;
      while (this.ghostIdx < g.presses.length && g.presses[this.ghostIdx] === this.ghost.step) {
        this.ghost.press();
        this.ghostIdx++;
      }
      this.ghost.tick();
      this.ghost.events = [];
      if (this.ghost.dead || this.ghost.step >= g.steps) this.ghost.dead = true;
    }

    this.sim.tick();
    for (const e of this.sim.events) {
      if (e.kind === "jump") this.puff(PLAYER_X, this.sim.y + R, 6);
      else if (e.kind === "land") {
        this.squash = 0.25;
        this.puff(PLAYER_X, GROUND, 4);
      } else if (e.kind === "flake") {
        this.flash = 0.15;
        for (let i = 0; i < 6; i++) this.bits.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, life: 0.4 });
      }
    }
    this.sim.events = [];
    this.cb.onScore(this.sim.score, this.sim.flakes);
    if (this.ghost) this.cb.onGhost?.({ score: this.ghost.score, dead: this.ghost.dead });

    if (this.sim.dead) {
      this.state = "over";
      this.puff(PLAYER_X, this.sim.y, 14);
      if (navigator.vibrate) navigator.vibrate(60);
      this.cb.onState("over");
    }
  }

  private puff(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) this.bits.push({ x, y, vx: -Math.random() * 120 - 40, vy: -Math.random() * 120, life: 0.5 + Math.random() * 0.3 });
  }

  private cosmetics(dt: number) {
    const speed = this.state === "playing" ? this.sim.speed : 60;
    for (const s of this.snow) {
      s.y += s.s * dt;
      s.x -= speed * 0.3 * dt;
      if (s.y > H) s.y = -2;
      if (s.x < 0) s.x += Math.max(this.W, 400);
    }
    for (const b of this.bits) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 300 * dt;
      b.life -= dt;
    }
    this.bits = this.bits.filter((b) => b.life > 0);
    this.squash = Math.max(0, this.squash - dt);
    this.flash = Math.max(0, this.flash - dt);
  }

  // ── Drawing ────────────────────────────────────────────────────────────
  private draw() {
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const W = this.W;
    const dist = this.state === "ready" ? this.idleDist : this.sim.dist;

    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0b1630");
    sky.addColorStop(0.65, "#163a5c");
    sky.addColorStop(1, "#2b6a8a");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);

    c.fillStyle = "rgba(230,245,255,0.9)";
    c.beginPath();
    c.arc(W - 60, 52, 18, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#0f2342";
    c.beginPath();
    c.arc(W - 52, 46, 16, 0, Math.PI * 2);
    c.fill();

    this.mountains(dist, 0.08, 150, 70, "#1d4566", 220);
    this.mountains(dist, 0.2, 185, 55, "#265a7e", 160);

    c.fillStyle = "#e9f6ff";
    c.fillRect(0, GROUND, W, H - GROUND);
    c.fillStyle = "#c5e3f5";
    c.fillRect(0, GROUND, W, 4);
    c.strokeStyle = "rgba(140,190,220,0.5)";
    c.lineWidth = 1;
    const off = dist % 40;
    for (let x = -off; x < W; x += 40) {
      c.beginPath();
      c.moveTo(x, GROUND + 18);
      c.lineTo(x + 14, GROUND + 18);
      c.stroke();
    }

    if (this.state !== "ready") {
      for (const o of this.sim.obstacles) if (o.x < W + 40) this.obstacle(o);
      const spin = this.sim.time * 3;
      for (const f of this.sim.items) if (!f.taken && f.x < W + 20) this.flake(f.x, f.y, spin + f.x * 0.01, 8);
      if (this.ghost) this.player(this.ghost.y, this.ghost.vy, true, this.ghost.dead);
    }
    this.player(this.sim.y, this.sim.vy, false, this.state === "over");

    c.fillStyle = "rgba(255,255,255,0.85)";
    for (const b of this.bits) {
      c.globalAlpha = Math.max(0, b.life * 2);
      c.beginPath();
      c.arc(b.x, b.y, 2, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    c.fillStyle = "rgba(255,255,255,0.8)";
    for (const s of this.snow) {
      if (s.x > W) continue;
      c.beginPath();
      c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      c.fill();
    }

    if (this.flash > 0) {
      c.fillStyle = `rgba(125,211,252,${this.flash})`;
      c.fillRect(0, 0, W, H);
    }
  }

  private mountains(dist: number, parallax: number, base: number, amp: number, color: string, period: number) {
    const c = this.ctx;
    const off = (dist * parallax) % period;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, GROUND);
    for (let x = -off - period; x < this.W + period; x += period) {
      c.lineTo(x, base);
      c.lineTo(x + period / 2, base - amp);
      c.lineTo(x + period, base);
    }
    c.lineTo(this.W, GROUND);
    c.closePath();
    c.fill();
    c.fillStyle = "rgba(235,248,255,0.85)";
    for (let x = -off - period; x < this.W + period; x += period) {
      const px = x + period / 2;
      const py = base - amp;
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px - amp * 0.35, py + amp * 0.3);
      c.lineTo(px - amp * 0.1, py + amp * 0.24);
      c.lineTo(px + amp * 0.12, py + amp * 0.32);
      c.lineTo(px + amp * 0.35, py + amp * 0.3);
      c.closePath();
      c.fill();
    }
  }

  private obstacle(o: Obstacle) {
    const c = this.ctx;
    const top = GROUND - o.h;
    if (o.kind === "rock") {
      c.fillStyle = "#5b6b7d";
      c.beginPath();
      c.moveTo(o.x, GROUND);
      c.lineTo(o.x + o.w * 0.15, top + o.h * 0.3);
      c.lineTo(o.x + o.w * 0.45, top);
      c.lineTo(o.x + o.w * 0.8, top + o.h * 0.2);
      c.lineTo(o.x + o.w, GROUND);
      c.closePath();
      c.fill();
      c.fillStyle = "#e9f6ff";
      c.beginPath();
      c.moveTo(o.x + o.w * 0.3, top + o.h * 0.15);
      c.lineTo(o.x + o.w * 0.45, top);
      c.lineTo(o.x + o.w * 0.7, top + o.h * 0.15);
      c.closePath();
      c.fill();
    } else if (o.kind === "tree") {
      c.fillStyle = "#5a3d2b";
      c.fillRect(o.x + o.w / 2 - 3, GROUND - 10, 6, 10);
      for (let i = 0; i < 3; i++) {
        const ty = top + i * (o.h - 10) * 0.3;
        const tw = o.w * (0.6 + i * 0.25);
        c.fillStyle = "#1f5f4a";
        c.beginPath();
        c.moveTo(o.x + o.w / 2, ty);
        c.lineTo(o.x + o.w / 2 - tw / 2, ty + (o.h - 10) * 0.42);
        c.lineTo(o.x + o.w / 2 + tw / 2, ty + (o.h - 10) * 0.42);
        c.closePath();
        c.fill();
        c.fillStyle = "rgba(235,248,255,0.9)";
        c.beginPath();
        c.moveTo(o.x + o.w / 2, ty);
        c.lineTo(o.x + o.w / 2 - tw * 0.18, ty + 7);
        c.lineTo(o.x + o.w / 2 + tw * 0.18, ty + 7);
        c.closePath();
        c.fill();
      }
    } else {
      c.fillStyle = "#9fd8f5";
      c.fillRect(o.x, top, o.w, o.h);
      c.strokeStyle = "#5fb3e0";
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(o.x + 6, top + 2);
      c.lineTo(o.x + o.w * 0.4, top + o.h - 2);
      c.lineTo(o.x + o.w * 0.6, top + 2);
      c.lineTo(o.x + o.w - 6, top + o.h - 2);
      c.stroke();
    }
  }

  private flake(x: number, y: number, spin: number, r: number) {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.rotate(spin);
    c.strokeStyle = "#7dd3fc";
    c.lineWidth = 2;
    c.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      c.rotate(Math.PI / 3);
      c.beginPath();
      c.moveTo(-r, 0);
      c.lineTo(r, 0);
      c.stroke();
    }
    c.restore();
  }

  /** "Flurry": an original snowball rider on a little sled. The ghost is a translucent blue copy. */
  private player(y: number, vy: number, ghost: boolean, crashed: boolean) {
    const c = this.ctx;
    const x = PLAYER_X;
    const sq = ghost ? 0 : this.squash * 1.6;
    const airborne = y < GROUND - R - 1;

    c.save();
    c.globalAlpha = ghost ? (crashed ? 0.15 : 0.4) : 1;
    if (!ghost) {
      c.fillStyle = "rgba(60,110,150,0.25)";
      c.beginPath();
      c.ellipse(x, GROUND + 3, R * (airborne ? 0.7 : 1.1), 3, 0, 0, Math.PI * 2);
      c.fill();
    }

    c.translate(x, y);
    c.rotate(airborne ? Math.max(-0.35, Math.min(0.35, vy / 1800)) : 0);

    c.fillStyle = ghost ? "#7dd3fc" : "#e25b45";
    c.beginPath();
    c.roundRect(-R - 3, R - 4, R * 2 + 6, 6, 3);
    c.fill();
    if (!ghost) {
      c.strokeStyle = "#8a2f22";
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(-R - 3, R + 4);
      c.lineTo(R + 2, R + 4);
      c.quadraticCurveTo(R + 8, R + 4, R + 7, R - 3);
      c.stroke();
    }

    c.scale(1 + sq, 1 - sq);
    if (ghost) {
      c.fillStyle = "#bae6fd";
    } else {
      const g = c.createRadialGradient(-5, -6, 3, 0, 0, R);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(1, "#cfe8f7");
      c.fillStyle = g;
    }
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = ghost ? "#0ea5e9" : "#38bdf8";
    c.fillRect(-R + 2, 3, R * 2 - 4, 4);
    const wave = Math.sin(performance.now() / 70) * 3;
    c.beginPath();
    c.moveTo(-R + 3, 4);
    c.lineTo(-R - 10, 2 + wave);
    c.lineTo(-R - 9, 8 + wave);
    c.lineTo(-R + 3, 7);
    c.closePath();
    c.fill();

    c.fillStyle = "#0b1630";
    c.beginPath();
    c.arc(4, -3, 2.2, 0, Math.PI * 2);
    c.arc(10, -3, 2.2, 0, Math.PI * 2);
    c.fill();
    if (crashed && !ghost) {
      c.strokeStyle = "#0b1630";
      c.lineWidth = 1.4;
      c.beginPath();
      c.arc(7, 4, 3, Math.PI * 1.15, Math.PI * 1.85);
      c.stroke();
    } else if (!ghost) {
      c.fillStyle = "#f9a8d4";
      c.beginPath();
      c.arc(1, 1, 1.8, 0, Math.PI * 2);
      c.arc(13, 1, 1.8, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}
