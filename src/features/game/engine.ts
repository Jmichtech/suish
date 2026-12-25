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

export type { Particle };

export interface GameCallbacks {
  onScore: (score: number, flakes: number) => void;
  onState: (s: GameState) => void;
  onGhost?: (ghost: { score: number; dead: boolean } | null) => void;
}

export class LofiRun {
  protected ctx!: CanvasRenderingContext2D;
  protected W = 400;
  protected scale = 1;
  protected raf = 0;
  private last = 0;
  private acc = 0;

  state: GameState = "ready";
  readonly week = isoWeek();
  protected sim = new Sim(seedFrom(this.week));
  private presses: number[] = [];

  private ghostReplay: Replay | null = null;
  protected ghost: Sim | null = null;
  private ghostIdx = 0;

  protected idleDist = 0;
  protected bits: Particle[] = [];
  protected snow: { x: number; y: number; r: number; s: number }[] = [];
  protected squash = 0;
  protected flash = 0;

  constructor(
    protected canvas: HTMLCanvasElement,
    private cb: GameCallbacks,
    opts?: { external?: boolean },
  ) {
    // A subclass can bring its own renderer (WebGL); a canvas only allows one context type.
    if (!opts?.external) this.ctx = canvas.getContext("2d")!;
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

  protected frame = (now: number) => {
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
  // Cosmetic art only: the Sim (and so every verified score) is untouched.
  private stars = Array.from({ length: 70 }, (_, i) => ({ x: (i * 97.13) % 1, y: ((i * 53.7) % 1) * 0.55, r: 0.4 + ((i * 7) % 5) * 0.22, tw: i * 1.7 }));
  private coinKind = new WeakMap<object, "sui" | "lofi">();
  private coinCount = 0;
  private img = {
    sui: loadImg("/logos/SUI.svg"),
    face: loadImg(readFace()),
  };

  protected draw() {
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const W = this.W;
    const dist = this.state === "ready" ? this.idleDist : this.sim.dist;
    const t = performance.now() / 1000;

    // Night sky
    const sky = c.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, "#060d24");
    sky.addColorStop(0.45, "#10265a");
    sky.addColorStop(1, "#2a5d93");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);

    // Stars
    for (const st of this.stars) {
      c.globalAlpha = 0.45 + 0.4 * Math.sin(t * 2 + st.tw);
      c.fillStyle = "#e0f2fe";
      c.beginPath();
      c.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // Aurora ribbons
    this.aurora(t, 52, "rgba(45,212,191,", 0.32, 0);
    this.aurora(t, 70, "rgba(56,189,248,", 0.28, 1.7);
    this.aurora(t, 40, "rgba(129,140,248,", 0.18, 3.1);

    // Moon with glow
    const mx = W - 70;
    const glow = c.createRadialGradient(mx, 50, 4, mx, 50, 60);
    glow.addColorStop(0, "rgba(224,242,254,0.55)");
    glow.addColorStop(1, "rgba(224,242,254,0)");
    c.fillStyle = glow;
    c.fillRect(mx - 60, -10, 120, 120);
    c.fillStyle = "#f1f8ff";
    c.beginPath();
    c.arc(mx, 50, 15, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(186,214,240,0.6)";
    c.beginPath();
    c.arc(mx - 5, 46, 3, 0, Math.PI * 2);
    c.arc(mx + 5, 55, 2, 0, Math.PI * 2);
    c.fill();

    // Mountains (far → near) and a pine line
    this.ridge(dist, 0.05, 168, 92, "#3a6aa3", "#e6f1fc", 0.0);
    this.ridge(dist, 0.12, 196, 70, "#2f5f97", "#f1f7ff", 2.3);
    this.pines(dist, 0.32, 214, "#16406b", 0.55);
    this.ridge(dist, 0.22, 222, 34, "#2b5c8f", "#f6fbff", 4.1);
    this.pines(dist, 0.55, 232, "#0f3a4f", 0.8);

    // Snow ground with soft drifts and sparkle
    const snow = c.createLinearGradient(0, GROUND - 6, 0, H);
    snow.addColorStop(0, "#f4faff");
    snow.addColorStop(1, "#cfe6f7");
    c.fillStyle = snow;
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W + 10; x += 10) c.lineTo(x, GROUND - 2 + Math.sin((x + dist) * 0.03) * 2);
    c.lineTo(W, H);
    c.closePath();
    c.fill();
    c.fillStyle = "rgba(120,170,210,0.22)";
    const off = dist % 64;
    for (let x = -off; x < W; x += 64) {
      c.beginPath();
      c.ellipse(x + 20, GROUND + 22, 22, 3, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "#ffffff";
    const sp = dist % 37;
    for (let x = -sp; x < W; x += 37) {
      c.globalAlpha = 0.5 + 0.5 * Math.sin(t * 5 + x);
      c.fillRect(x, GROUND + 10 + ((x * 7) % 30), 1.4, 1.4);
    }
    c.globalAlpha = 1;

    if (this.state !== "ready") {
      for (const o of this.sim.obstacles) if (o.x < W + 40) this.obstacle(o);
      for (const f of this.sim.items) if (!f.taken && f.x < W + 20) this.coin(f, t);
      if (this.ghost) this.player(this.ghost.y, this.ghost.vy, true, this.ghost.dead);
    }
    this.player(this.sim.y, this.sim.vy, false, this.state === "over");

    // Particles
    for (const b of this.bits) {
      c.globalAlpha = Math.max(0, b.life * 2);
      c.fillStyle = "rgba(255,255,255,0.95)";
      c.beginPath();
      c.arc(b.x, b.y, 2.2, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // Falling snow
    c.fillStyle = "rgba(255,255,255,0.85)";
    for (const sn of this.snow) {
      if (sn.x > W) continue;
      c.beginPath();
      c.arc(sn.x, sn.y, sn.r, 0, Math.PI * 2);
      c.fill();
    }

    // Vignette
    const v = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(2,6,23,0.35)");
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);

    if (this.flash > 0) {
      c.fillStyle = `rgba(125,211,252,${this.flash * 0.8})`;
      c.fillRect(0, 0, W, H);
    }
  }

  private aurora(t: number, y: number, rgba: string, alpha: number, phase: number) {
    const c = this.ctx;
    const W = this.W;
    c.save();
    const g = c.createLinearGradient(0, y - 30, 0, y + 30);
    g.addColorStop(0, rgba + "0)");
    g.addColorStop(0.5, rgba + alpha + ")");
    g.addColorStop(1, rgba + "0)");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, y + 30);
    for (let x = 0; x <= W; x += 12) c.lineTo(x, y + Math.sin(x * 0.012 + t * 0.4 + phase) * 14 + Math.sin(x * 0.031 + t * 0.7) * 6);
    for (let x = W; x >= 0; x -= 12) c.lineTo(x, y + 26 + Math.sin(x * 0.012 + t * 0.4 + phase) * 14);
    c.closePath();
    c.fill();
    c.restore();
  }

  /** Smooth snowy ridge from a few sine waves, scrolling at its own parallax speed. */
  private ridge(dist: number, parallax: number, base: number, amp: number, color: string, cap: string, seed: number) {
    const c = this.ctx;
    const W = this.W;
    const o = dist * parallax;
    const h = (x: number) => {
      const u = (x + o) * 0.011;
      return base - amp * (0.55 + 0.3 * Math.sin(u + seed) + 0.18 * Math.sin(u * 2.3 + seed * 2) + 0.08 * Math.sin(u * 5.1));
    };
    const path = () => {
      c.beginPath();
      c.moveTo(0, GROUND);
      for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, h(x));
      c.lineTo(W, GROUND);
      c.closePath();
    };
    // Body with a light-to-dark face so peaks read against the sky
    const g = c.createLinearGradient(0, base - amp, 0, GROUND);
    g.addColorStop(0, color);
    g.addColorStop(1, "#0b1d3d");
    c.fillStyle = g;
    path();
    c.fill();
    // Snow caps: everything above a wavy snowline, clipped to the mountain
    c.save();
    path();
    c.clip();
    const line = base - amp * 0.62;
    c.fillStyle = cap;
    c.beginPath();
    c.moveTo(0, 0);
    for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, line + Math.sin((x + o) * 0.09 + seed) * 4 + Math.sin((x + o) * 0.23) * 2);
    c.lineTo(W, 0);
    c.closePath();
    c.fill();
    // Soft shading on the caps
    c.fillStyle = "rgba(120,160,210,0.25)";
    c.beginPath();
    c.moveTo(0, line);
    for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, line + 3 + Math.sin((x + o) * 0.09 + seed) * 4);
    c.lineTo(W, line + 10);
    c.lineTo(0, line + 10);
    c.closePath();
    c.fill();
    c.restore();
  }

  private pines(dist: number, parallax: number, baseY: number, color: string, scale: number) {
    const c = this.ctx;
    const gap = 34 * scale + 10;
    const o = (dist * parallax) % gap;
    c.fillStyle = color;
    for (let x = -o - gap; x < this.W + gap; x += gap) {
      const k = Math.abs(Math.sin(Math.floor((x + dist * parallax) / gap) * 12.9898)) ;
      const ht = (22 + k * 18) * scale;
      c.beginPath();
      c.moveTo(x, baseY - ht);
      c.lineTo(x - ht * 0.32, baseY);
      c.lineTo(x + ht * 0.32, baseY);
      c.closePath();
      c.fill();
    }
  }

  private obstacle(o: Obstacle) {
    const c = this.ctx;
    const top = GROUND - o.h;
    if (o.kind === "rock") {
      // Icy boulder
      const g = c.createLinearGradient(o.x, top, o.x + o.w, GROUND);
      g.addColorStop(0, "#8aa4bf");
      g.addColorStop(1, "#43566e");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(o.x, GROUND);
      c.quadraticCurveTo(o.x + o.w * 0.05, top + o.h * 0.25, o.x + o.w * 0.42, top);
      c.quadraticCurveTo(o.x + o.w * 0.9, top + o.h * 0.05, o.x + o.w, GROUND);
      c.closePath();
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.92)";
      c.beginPath();
      c.moveTo(o.x + o.w * 0.18, top + o.h * 0.3);
      c.quadraticCurveTo(o.x + o.w * 0.42, top - 2, o.x + o.w * 0.78, top + o.h * 0.22);
      c.quadraticCurveTo(o.x + o.w * 0.5, top + o.h * 0.18, o.x + o.w * 0.18, top + o.h * 0.3);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.35)";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(o.x + o.w * 0.55, top + o.h * 0.45);
      c.lineTo(o.x + o.w * 0.7, top + o.h * 0.75);
      c.stroke();
    } else if (o.kind === "tree") {
      // Snowy pine
      c.fillStyle = "#4a2f20";
      c.fillRect(o.x + o.w / 2 - 3, GROUND - 10, 6, 10);
      for (let i = 0; i < 3; i++) {
        const ty = top + i * (o.h - 10) * 0.3;
        const tw = o.w * (0.62 + i * 0.27);
        const g = c.createLinearGradient(o.x, ty, o.x + o.w, ty);
        g.addColorStop(0, "#1d6b52");
        g.addColorStop(1, "#11483a");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(o.x + o.w / 2, ty);
        c.lineTo(o.x + o.w / 2 - tw / 2, ty + (o.h - 10) * 0.42);
        c.lineTo(o.x + o.w / 2 + tw / 2, ty + (o.h - 10) * 0.42);
        c.closePath();
        c.fill();
        c.fillStyle = "rgba(245,250,255,0.95)";
        c.beginPath();
        c.moveTo(o.x + o.w / 2, ty);
        c.lineTo(o.x + o.w / 2 - tw * 0.22, ty + 8);
        c.quadraticCurveTo(o.x + o.w / 2, ty + 5, o.x + o.w / 2 + tw * 0.22, ty + 8);
        c.closePath();
        c.fill();
      }
    } else {
      // Slippery ice patch
      const g = c.createLinearGradient(o.x, top, o.x, GROUND);
      g.addColorStop(0, "#c7ecff");
      g.addColorStop(1, "#7cc4ec");
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(o.x, top, o.w, o.h, 4);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.9)";
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(o.x + 6, top + 2);
      c.lineTo(o.x + o.w * 0.4, top + o.h - 2);
      c.lineTo(o.x + o.w * 0.6, top + 2);
      c.lineTo(o.x + o.w - 6, top + o.h - 2);
      c.stroke();
    }
  }

  /** Collectible coin: mostly SUI, every 6th one a $LOFI coin with the Yeti's face. Spins in 3D. */
  private coin(f: object & { x: number; y: number }, t: number) {
    const c = this.ctx;
    let kind = this.coinKind.get(f);
    if (!kind) {
      kind = ++this.coinCount % 6 === 0 ? "lofi" : "sui";
      this.coinKind.set(f, kind);
    }
    const r = kind === "lofi" ? 11 : 9;
    const spin = Math.cos(t * 4 + f.x * 0.05);
    const sx = Math.max(0.15, Math.abs(spin));
    // Glow
    const g = c.createRadialGradient(f.x, f.y, 2, f.x, f.y, r * 2.2);
    g.addColorStop(0, kind === "lofi" ? "rgba(253,224,71,0.45)" : "rgba(56,189,248,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(f.x - r * 2.2, f.y - r * 2.2, r * 4.4, r * 4.4);

    c.save();
    c.translate(f.x, f.y);
    c.scale(sx, 1);
    // Rim
    c.fillStyle = kind === "lofi" ? "#f59e0b" : "#1d6fd6";
    c.beginPath();
    c.arc(0, 0, r + 1.6, 0, Math.PI * 2);
    c.fill();
    const im = kind === "lofi" ? this.img.face : this.img.sui;
    if (im && im.complete && im.naturalWidth) {
      c.save();
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = "#fff";
      c.fillRect(-r, -r, r * 2, r * 2);
      c.drawImage(im, -r, -r, r * 2, r * 2);
      c.restore();
    } else {
      c.fillStyle = kind === "lofi" ? "#fde68a" : "#4da2ff";
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fill();
    }
    // Shine
    c.fillStyle = "rgba(255,255,255,0.35)";
    c.beginPath();
    c.ellipse(-r * 0.35, -r * 0.4, r * 0.35, r * 0.18, -0.6, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  /** Yeti rider on a red sled, wearing Lofi's official face (falls back to a plain snow-yeti face). */
  private player(y: number, vy: number, ghost: boolean, crashed: boolean) {
    const c = this.ctx;
    const x = PLAYER_X;
    const sq = ghost ? 0 : this.squash * 1.6;
    const airborne = y < GROUND - R - 1;
    const t = performance.now() / 1000;

    c.save();
    c.globalAlpha = ghost ? (crashed ? 0.15 : 0.42) : 1;
    if (!ghost) {
      c.fillStyle = "rgba(40,90,140,0.28)";
      c.beginPath();
      c.ellipse(x, GROUND + 3, R * (airborne ? 0.75 : 1.25), 3.2, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.translate(x, y);
    c.rotate(airborne ? Math.max(-0.35, Math.min(0.35, vy / 1800)) : Math.sin(t * 12) * 0.02);

    // Sled
    c.fillStyle = ghost ? "#7dd3fc" : "#dc2626";
    c.beginPath();
    c.roundRect(-R - 6, R - 3, R * 2 + 10, 6, 3);
    c.fill();
    c.strokeStyle = ghost ? "#38bdf8" : "#fbbf24";
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(-R - 6, R + 6);
    c.lineTo(R + 4, R + 6);
    c.quadraticCurveTo(R + 11, R + 6, R + 10, R - 2);
    c.stroke();

    c.scale(1 + sq, 1 - sq);

    // Fluffy body (fur tufts)
    const fur = ghost ? "#bae6fd" : "#f8fbff";
    const shade = ghost ? "#93c5fd" : "#d7e6f3";
    c.fillStyle = shade;
    c.beginPath();
    c.ellipse(0, 6, R * 0.95, R * 0.72, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = fur;
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.15 + i * 0.12);
      c.beginPath();
      c.arc(Math.cos(a) * R * 0.75 - 2, 6 + Math.sin(a) * R * 0.45, 5.5, 0, Math.PI * 2);
      c.fill();
    }
    // Arm waving / holding the rope
    c.strokeStyle = fur;
    c.lineWidth = 5;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(6, 6);
    c.lineTo(15, airborne ? -4 : 9 + Math.sin(t * 10) * 1.5);
    c.stroke();

    // Scarf
    c.fillStyle = ghost ? "#0ea5e9" : "#38bdf8";
    c.fillRect(-R * 0.7, -2, R * 1.4, 4);
    const wave = Math.sin(t * 14) * 3;
    c.beginPath();
    c.moveTo(-R * 0.6, -1);
    c.lineTo(-R - 12, -3 + wave);
    c.lineTo(-R - 11, 3 + wave);
    c.lineTo(-R * 0.6, 3);
    c.closePath();
    c.fill();

    // Head: Lofi's face if loaded, otherwise a simple furry face
    const hr = R * 0.82;
    const hy = -R * 0.72;
    c.fillStyle = fur;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      c.beginPath();
      c.arc(Math.cos(a) * hr * 0.92, hy + Math.sin(a) * hr * 0.92, 4, 0, Math.PI * 2);
      c.fill();
    }
    const face = this.img.face;
    if (!ghost && face && face.complete && face.naturalWidth) {
      c.save();
      c.beginPath();
      c.arc(0, hy, hr, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = "#fff";
      c.fillRect(-hr, hy - hr, hr * 2, hr * 2);
      c.drawImage(face, -hr * 1.08, hy - hr * 1.08, hr * 2.16, hr * 2.16);
      c.restore();
    } else {
      c.fillStyle = fur;
      c.beginPath();
      c.arc(0, hy, hr, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#0b1630";
      c.beginPath();
      c.arc(3, hy - 1, 1.8, 0, Math.PI * 2);
      c.arc(9, hy - 1, 1.8, 0, Math.PI * 2);
      c.fill();
    }
    if (crashed && !ghost) {
      // Dizzy stars
      c.fillStyle = "#fde68a";
      for (let i = 0; i < 3; i++) {
        const a = t * 6 + (i * Math.PI * 2) / 3;
        c.beginPath();
        c.arc(Math.cos(a) * 12, hy - hr - 4 + Math.sin(a) * 3, 1.8, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }
}

function loadImg(src: string | null): HTMLImageElement | null {
  if (!src || typeof Image === "undefined") return null;
  const im = new Image();
  im.decoding = "async";
  im.src = src;
  return im;
}

/** Lofi's face (the LOFI coin's on-chain logo), cached by the Yeti icons; null if not known yet. */
function readFace(): string | null {
  try {
    const u = localStorage.getItem("suish.yetiFace");
    return u && /^https:\/\//.test(u) ? u : null;
  } catch {
    return null;
  }
}
