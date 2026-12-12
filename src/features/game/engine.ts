/**
 * Lofi Run — a tiny endless runner on a snowy slope, drawn on a canvas.
 * World units: the view is always 300 units tall; width follows the canvas aspect.
 */

export type GameState = "ready" | "playing" | "over";

interface Obstacle {
  x: number;
  w: number;
  h: number;
  kind: "rock" | "tree" | "ice";
}
interface Flake {
  x: number;
  y: number;
  spin: number;
  taken: boolean;
}
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

const H = 300;
const GROUND = 238;
const GRAVITY = 1900;
const JUMP_V = -640;
const PLAYER_X = 70;
const R = 15;

export interface GameCallbacks {
  onScore: (score: number, flakes: number) => void;
  onState: (s: GameState) => void;
}

export class LofiRun {
  private ctx: CanvasRenderingContext2D;
  private W = 500;
  private scale = 1;
  private raf = 0;
  private last = 0;

  state: GameState = "ready";
  private t = 0;
  private speed = 230;
  private dist = 0;
  flakes = 0;
  private y = GROUND - R;
  private vy = 0;
  private jumps = 0;
  private squash = 0;
  private obstacles: Obstacle[] = [];
  private items: Flake[] = [];
  private bits: Particle[] = [];
  private snow: { x: number; y: number; r: number; s: number }[] = [];
  private nextGap = 300;
  private flash = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private cb: GameCallbacks,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
    for (let i = 0; i < 60; i++) this.snow.push({ x: Math.random() * this.W, y: Math.random() * H, r: Math.random() * 1.6 + 0.4, s: Math.random() * 20 + 15 });
    this.raf = requestAnimationFrame(this.frame);
  }

  get score() {
    return Math.floor(this.dist / 10) + this.flakes * 10;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.scale = this.canvas.height / H;
    this.W = this.canvas.width / this.scale;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }

  start() {
    this.state = "playing";
    this.t = 0;
    this.speed = 230;
    this.dist = 0;
    this.flakes = 0;
    this.y = GROUND - R;
    this.vy = 0;
    this.jumps = 0;
    this.obstacles = [];
    this.items = [];
    this.bits = [];
    this.nextGap = 320;
    this.last = performance.now();
    this.cb.onState("playing");
    this.cb.onScore(0, 0);
  }

  /** Tap / space: start, jump, or double-jump. */
  press() {
    if (this.state !== "playing") return this.start();
    if (this.jumps < 2) {
      this.vy = JUMP_V * (this.jumps === 0 ? 1 : 0.85);
      this.jumps++;
      this.puff(PLAYER_X, this.y + R, 6);
    }
  }

  private puff(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) this.bits.push({ x, y, vx: -Math.random() * 120 - 40, vy: -Math.random() * 120, life: 0.5 + Math.random() * 0.3 });
  }

  private frame = (now: number) => {
    const dt = Math.min(0.033, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.state === "playing") this.update(dt);
    else this.idle(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private idle(dt: number) {
    this.t += dt;
    this.dist += 60 * dt; // slow scenery drift on menus
    this.updateSnow(dt, 60);
    this.flash = Math.max(0, this.flash - dt);
  }

  private updateSnow(dt: number, speed: number) {
    for (const s of this.snow) {
      s.y += s.s * dt;
      s.x -= speed * 0.3 * dt;
      if (s.y > H) s.y = -2;
      if (s.x < 0) s.x += this.W;
    }
  }

  private update(dt: number) {
    this.t += dt;
    this.speed = Math.min(620, 230 + this.t * 9);
    const dx = this.speed * dt;
    this.dist += dx;

    // Player
    this.vy += GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y >= GROUND - R) {
      if (this.vy > 300) {
        this.squash = 0.25;
        this.puff(PLAYER_X, GROUND, 4);
      }
      this.y = GROUND - R;
      this.vy = 0;
      this.jumps = 0;
    }
    this.squash = Math.max(0, this.squash - dt);

    // Spawning
    this.nextGap -= dx;
    if (this.nextGap <= 0) {
      const roll = Math.random();
      const kind: Obstacle["kind"] = roll < 0.45 ? "rock" : roll < 0.85 ? "tree" : "ice";
      const o: Obstacle =
        kind === "rock" ? { x: this.W + 20, w: 26 + Math.random() * 14, h: 18 + Math.random() * 10, kind } : kind === "tree" ? { x: this.W + 20, w: 26, h: 44 + Math.random() * 18, kind } : { x: this.W + 20, w: 54 + Math.random() * 20, h: 8, kind };
      this.obstacles.push(o);
      // Sometimes a pair, later in the run.
      if (this.t > 20 && Math.random() < 0.25) this.obstacles.push({ x: o.x + o.w + 34, w: 24, h: 20, kind: "rock" });
      if (Math.random() < 0.7) {
        const n = 1 + Math.floor(Math.random() * 3);
        const fy = GROUND - 70 - Math.random() * 60;
        for (let i = 0; i < n; i++) this.items.push({ x: o.x + o.w / 2 - 22 + i * 22, y: fy - Math.sin((i / Math.max(1, n - 1)) * Math.PI) * 14, spin: Math.random() * 6, taken: false });
      }
      const min = 210 + this.speed * 0.35;
      this.nextGap = min + Math.random() * 260;
    }

    for (const o of this.obstacles) o.x -= dx;
    for (const f of this.items) {
      f.x -= dx;
      f.spin += dt * 3;
    }
    this.obstacles = this.obstacles.filter((o) => o.x + o.w > -40);
    this.items = this.items.filter((f) => f.x > -20 && !f.taken);

    // Collisions — a little forgiving so it feels fair.
    const px = PLAYER_X;
    const py = this.y;
    for (const o of this.obstacles) {
      const top = GROUND - o.h;
      const pad = o.kind === "tree" ? 6 : 4;
      const cx = Math.max(o.x + pad, Math.min(px, o.x + o.w - pad));
      const cy = Math.max(top + pad, Math.min(py, GROUND));
      if ((px - cx) ** 2 + (py - cy) ** 2 < (R - 3) ** 2) return this.gameOver();
    }
    for (const f of this.items) {
      if ((px - f.x) ** 2 + (py - f.y) ** 2 < (R + 9) ** 2) {
        f.taken = true;
        this.flakes++;
        this.flash = 0.15;
        for (let i = 0; i < 6; i++) this.bits.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, life: 0.4 });
      }
    }

    for (const b of this.bits) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 300 * dt;
      b.life -= dt;
    }
    this.bits = this.bits.filter((b) => b.life > 0);
    this.updateSnow(dt, this.speed);
    this.flash = Math.max(0, this.flash - dt);
    this.cb.onScore(this.score, this.flakes);
  }

  private gameOver() {
    this.state = "over";
    this.puff(PLAYER_X, this.y, 14);
    if (navigator.vibrate) navigator.vibrate(60);
    this.cb.onState("over");
  }

  // ── Drawing ────────────────────────────────────────────────────────────
  private draw() {
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const W = this.W;

    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0b1630");
    sky.addColorStop(0.65, "#163a5c");
    sky.addColorStop(1, "#2b6a8a");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);

    // Moon
    c.fillStyle = "rgba(230,245,255,0.9)";
    c.beginPath();
    c.arc(W - 60, 52, 18, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#0f2342";
    c.beginPath();
    c.arc(W - 52, 46, 16, 0, Math.PI * 2);
    c.fill();

    this.mountains(0.08, 150, 70, "#1d4566", 220);
    this.mountains(0.2, 185, 55, "#265a7e", 160);

    // Slope
    c.fillStyle = "#e9f6ff";
    c.fillRect(0, GROUND, W, H - GROUND);
    c.fillStyle = "#c5e3f5";
    c.fillRect(0, GROUND, W, 4);
    c.strokeStyle = "rgba(140,190,220,0.5)";
    c.lineWidth = 1;
    const off = this.dist % 40;
    for (let x = -off; x < W; x += 40) {
      c.beginPath();
      c.moveTo(x, GROUND + 18);
      c.lineTo(x + 14, GROUND + 18);
      c.stroke();
    }

    for (const o of this.obstacles) this.obstacle(o);
    for (const f of this.items) this.flake(f.x, f.y, f.spin, 8);
    this.player();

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
      c.beginPath();
      c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      c.fill();
    }

    if (this.flash > 0) {
      c.fillStyle = `rgba(125,211,252,${this.flash})`;
      c.fillRect(0, 0, W, H);
    }
  }

  private mountains(parallax: number, base: number, amp: number, color: string, period: number) {
    const c = this.ctx;
    const off = (this.dist * parallax) % period;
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
    // snow caps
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

  /** "Flurry": an original snowball rider on a little sled. */
  private player() {
    const c = this.ctx;
    const x = PLAYER_X;
    const y = this.y;
    const sq = this.squash * 1.6;
    const airborne = y < GROUND - R - 1;

    // shadow
    c.fillStyle = "rgba(60,110,150,0.25)";
    c.beginPath();
    c.ellipse(x, GROUND + 3, R * (airborne ? 0.7 : 1.1), 3, 0, 0, Math.PI * 2);
    c.fill();

    c.save();
    c.translate(x, y);
    c.rotate(airborne ? Math.max(-0.35, Math.min(0.35, this.vy / 1800)) : 0);

    // sled
    c.fillStyle = "#e25b45";
    c.beginPath();
    c.roundRect(-R - 3, R - 4, R * 2 + 6, 6, 3);
    c.fill();
    c.strokeStyle = "#8a2f22";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(-R - 3, R + 4);
    c.lineTo(R + 2, R + 4);
    c.quadraticCurveTo(R + 8, R + 4, R + 7, R - 3);
    c.stroke();

    // body
    c.scale(1 + sq, 1 - sq);
    const g = c.createRadialGradient(-5, -6, 3, 0, 0, R);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#cfe8f7");
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fill();

    // scarf + tail
    c.fillStyle = "#38bdf8";
    c.fillRect(-R + 2, 3, R * 2 - 4, 4);
    const wave = Math.sin(this.t * 14) * 3;
    c.beginPath();
    c.moveTo(-R + 3, 4);
    c.lineTo(-R - 10, 2 + wave);
    c.lineTo(-R - 9, 8 + wave);
    c.lineTo(-R + 3, 7);
    c.closePath();
    c.fill();

    // face
    c.fillStyle = "#0b1630";
    c.beginPath();
    c.arc(4, -3, 2.2, 0, Math.PI * 2);
    c.arc(10, -3, 2.2, 0, Math.PI * 2);
    c.fill();
    if (this.state === "over") {
      c.strokeStyle = "#0b1630";
      c.lineWidth = 1.4;
      c.beginPath();
      c.arc(7, 4, 3, Math.PI * 1.15, Math.PI * 1.85);
      c.stroke();
    } else {
      c.fillStyle = "#f9a8d4";
      c.beginPath();
      c.arc(1, 1, 1.8, 0, Math.PI * 2);
      c.arc(13, 1, 1.8, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}
