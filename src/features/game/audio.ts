/**
 * Lofi Run audio, all synthesized with Web Audio (no files to download).
 *
 * - Sound effects: jump, double jump, landing, SUI coin, golden LOFI coin, crash, zone change, start, new best.
 * - Music: a procedural lofi beat per world (its own chords, tempo and feel). It builds as you run:
 *   zone 1 = keys + bass + kick, zone 2 adds snare + hats, zone 3 adds a melody. Muffled on game over.
 *
 * Browsers only allow audio after a tap/click, so the context is created on the first start().
 */

export type Sfx = "jump" | "double" | "land" | "coin" | "lofi" | "dead" | "zone" | "start" | "best";

interface Style {
  bpm: number;
  /** Chord roots (MIDI) and chord shapes (semitones above root), one chord per bar. */
  chords: { root: number; notes: number[] }[];
  swing: number;
  drums: number; // 0..1 drum loudness
  hats: "8th" | "16th" | "sparse";
  delay: number; // 0..1 echo amount
  cutoff: number; // keys low-pass, Hz
  wave: OscillatorType;
}

const maj7 = [0, 4, 7, 11];
const min7 = [0, 3, 7, 10];
const dom9 = [0, 4, 10, 14];
const min9 = [0, 3, 10, 14];
const maj9 = [0, 4, 11, 14];
const sus = [0, 5, 7, 10];

const STYLES: Record<string, Style> = {
  frost: { bpm: 78, chords: [{ root: 50, notes: min9 }, { root: 55, notes: dom9 }, { root: 48, notes: maj9 }, { root: 57, notes: min7 }], swing: 0.12, drums: 0.8, hats: "8th", delay: 0.3, cutoff: 1800, wave: "triangle" },
  glacier: { bpm: 84, chords: [{ root: 53, notes: maj7 }, { root: 52, notes: min7 }, { root: 50, notes: min9 }, { root: 55, notes: sus }], swing: 0.08, drums: 0.7, hats: "8th", delay: 0.4, cutoff: 2400, wave: "sine" },
  caverns: { bpm: 70, chords: [{ root: 45, notes: min9 }, { root: 41, notes: maj9 }, { root: 43, notes: sus }, { root: 40, notes: min7 }], swing: 0.05, drums: 0.55, hats: "sparse", delay: 0.6, cutoff: 1400, wave: "sine" },
  sakura: { bpm: 80, chords: [{ root: 53, notes: maj9 }, { root: 50, notes: min9 }, { root: 52, notes: min7 }, { root: 55, notes: dom9 }], swing: 0.14, drums: 0.75, hats: "8th", delay: 0.35, cutoff: 2200, wave: "triangle" },
  city: { bpm: 88, chords: [{ root: 51, notes: min9 }, { root: 56, notes: dom9 }, { root: 49, notes: maj9 }, { root: 54, notes: min7 }], swing: 0.18, drums: 1, hats: "16th", delay: 0.25, cutoff: 2000, wave: "triangle" },
  volcano: { bpm: 74, chords: [{ root: 45, notes: min7 }, { root: 46, notes: maj7 }, { root: 43, notes: min7 }, { root: 44, notes: sus }], swing: 0.06, drums: 1, hats: "8th", delay: 0.2, cutoff: 1300, wave: "sawtooth" },
  moon: { bpm: 68, chords: [{ root: 48, notes: maj9 }, { root: 50, notes: sus }, { root: 45, notes: min9 }, { root: 53, notes: maj7 }], swing: 0.04, drums: 0.5, hats: "sparse", delay: 0.65, cutoff: 1700, wave: "sine" },
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface AudioPrefs {
  music: boolean;
  sfx: boolean;
}

export function loadAudioPrefs(): AudioPrefs {
  try {
    const p = JSON.parse(localStorage.getItem("suish.gameAudio") ?? "null");
    if (p && typeof p.music === "boolean" && typeof p.sfx === "boolean") return p;
  } catch {
    /* ignore */
  }
  return { music: true, sfx: true };
}

export function saveAudioPrefs(p: AudioPrefs) {
  try {
    localStorage.setItem("suish.gameAudio", JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private echo!: DelayNode;
  private echoGain!: GainNode;
  private noise!: AudioBuffer;
  private crackle: AudioBufferSourceNode | null = null;
  private timer: number | null = null;
  private nextBeat = 0;
  private beat = 0;
  private style: Style = STYLES.frost;
  private mapId = "frost";
  private zone = 0;
  private prefs: AudioPrefs = loadAudioPrefs();
  private playingMusic = false;
  private onVis = () => {
    if (!this.ctx) return;
    if (document.hidden) this.ctx.suspend();
    else this.ctx.resume();
  };

  get ready() {
    return !!this.ctx;
  }

  /** Must be called from a user gesture the first time. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.prefs.sfx ? 0.55 : 0;
    this.sfxBus.connect(this.master);

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = "lowpass";
    this.musicFilter.frequency.value = 18000;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.prefs.music ? 0.32 : 0;
    this.musicBus.connect(this.musicFilter).connect(this.master);

    // Tape-ish echo for keys and melody
    this.echo = ctx.createDelay(1.5);
    this.echoGain = ctx.createGain();
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = "lowpass";
    echoTone.frequency.value = 2200;
    this.echo.connect(echoTone).connect(fb).connect(this.echo);
    echoTone.connect(this.echoGain).connect(this.musicBus);

    // White noise buffer for drums, whooshes and vinyl crackle
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    document.addEventListener("visibilitychange", this.onVis);
  }

  setPrefs(p: AudioPrefs) {
    this.prefs = p;
    saveAudioPrefs(p);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(p.sfx ? 0.55 : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(p.music ? 0.32 : 0, t, 0.2);
  }

  // ── Music ──────────────────────────────────────────────────────────────
  setMap(id: string) {
    this.mapId = id;
    this.style = STYLES[id] ?? STYLES.frost;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.echo.delayTime.setValueAtTime((60 / this.style.bpm) * 0.75, t);
      this.echoGain.gain.setValueAtTime(this.style.delay * 0.6, t);
    }
  }

  setZone(i: number) {
    this.zone = i;
  }

  /** Start the loop (needs unlock() first). */
  startMusic() {
    if (!this.ctx || this.playingMusic) return;
    this.playingMusic = true;
    this.setMap(this.mapId);
    this.nextBeat = this.ctx.currentTime + 0.1;
    this.beat = 0;
    this.startCrackle();
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stopMusic() {
    this.playingMusic = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    try {
      this.crackle?.stop();
    } catch {
      /* already stopped */
    }
    this.crackle = null;
  }

  /** Muffle the music (game over) or open it back up. */
  muffle(on: boolean) {
    if (!this.ctx) return;
    this.musicFilter.frequency.setTargetAtTime(on ? 700 : 18000, this.ctx.currentTime, on ? 0.15 : 0.4);
  }

  private startCrackle() {
    const ctx = this.ctx!;
    // Sparse pops over soft hiss, like a record
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.015 + (Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.6 : 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    src.connect(hp).connect(g).connect(this.musicBus);
    src.start();
    this.crackle = src;
  }

  private schedule() {
    const ctx = this.ctx!;
    const spb = 60 / this.style.bpm;
    while (this.nextBeat < ctx.currentTime + 0.12) {
      this.playBeat(this.beat, this.nextBeat, spb);
      this.nextBeat += spb;
      this.beat++;
    }
  }

  private playBeat(n: number, t: number, spb: number) {
    const st = this.style;
    const inBar = n % 4;
    const bar = Math.floor(n / 4);
    const chord = st.chords[bar % st.chords.length];
    const energy = this.zone % 3; // 0, 1, 2

    // Keys: chord on beat 1, a softer re-strike on the "and" of 2
    if (inBar === 0) this.keys(chord, t, spb * 3.6, 0.16);
    if (inBar === 1) this.keys(chord, t + spb * (0.5 + st.swing), spb * 1.5, 0.07);

    // Bass: root on 1, fifth/root pickup on 3
    if (inBar === 0) this.bass(chord.root - 12, t, spb * 1.6);
    if (inBar === 2) this.bass(chord.root - 12 + (bar % 2 ? 7 : 0), t + spb * 0.5, spb * 1.2);

    // Drums
    const dv = st.drums;
    if (inBar === 0 || (inBar === 2 && energy > 0)) this.kick(t, 0.9 * dv);
    if (inBar === 2 && energy === 0) this.kick(t + spb * 0.5, 0.6 * dv);
    if (energy >= 1 && (inBar === 1 || inBar === 3)) this.snare(t, 0.5 * dv);
    if (energy >= 1) {
      const subs = st.hats === "16th" ? 4 : st.hats === "8th" ? 2 : inBar % 2 ? 1 : 0;
      for (let i = 0; i < subs; i++) {
        const off = (i / subs) * spb + (i % 2 ? st.swing * spb : 0);
        this.hat(t + off, (i % 2 ? 0.12 : 0.2) * dv);
      }
    }

    // Melody in the last zone: a few chord tones up high, through the echo
    if (energy >= 2 && Math.random() < 0.55) {
      const notes = chord.notes;
      const m = chord.root + 12 + notes[Math.floor(Math.random() * notes.length)];
      this.pluck(m, t + (Math.random() < 0.5 ? 0 : spb * (0.5 + st.swing)), spb * 0.9);
    }
  }

  private keys(chord: { root: number; notes: number[] }, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = this.style.cutoff;
    lp.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g);
    g.connect(this.musicBus);
    g.connect(this.echo);
    for (const [i, semi] of chord.notes.entries()) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = this.style.wave === "sawtooth" ? "sawtooth" : this.style.wave;
        o.frequency.value = mtof(chord.root + semi);
        o.detune.value = det + (i % 2 ? 3 : -3);
        const og = ctx.createGain();
        og.gain.value = this.style.wave === "sawtooth" ? 0.08 : 0.22;
        o.connect(og).connect(lp);
        o.start(t + i * 0.012); // slight strum
        o.stop(t + dur + 0.05);
      }
    }
  }

  private bass(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = mtof(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private kick(t: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.4);
  }

  private snare(t: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1900;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(bp).connect(g).connect(this.musicBus);
    src.start(t, Math.random());
    src.stop(t + 0.2);
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 0.5, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(og).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp).connect(g).connect(this.musicBus);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }

  private pluck(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = mtof(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.musicBus);
    g.connect(this.echo);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ── Sound effects ──────────────────────────────────────────────────────
  sfx(name: Sfx) {
    const ctx = this.ctx;
    if (!ctx || !this.prefs.sfx) return;
    const t = ctx.currentTime + 0.005;
    switch (name) {
      case "jump":
        this.sweep("square", 320, 760, t, 0.13, 0.18, 2600);
        break;
      case "double":
        this.sweep("square", 520, 1250, t, 0.14, 0.16, 3200);
        this.tone("triangle", 1568, t + 0.06, 0.1, 0.08);
        break;
      case "land":
        this.sweep("sine", 150, 55, t, 0.1, 0.4);
        this.noiseHit(t, 0.08, 0.18, "lowpass", 900);
        break;
      case "coin":
        this.tone("square", 988, t, 0.06, 0.12, 4000);
        this.tone("square", 1319, t + 0.06, 0.16, 0.12, 4000);
        break;
      case "lofi":
        [1047, 1319, 1568, 2093].forEach((f, i) => this.tone("triangle", f, t + i * 0.055, 0.2, 0.16));
        this.tone("sine", 2637, t + 0.22, 0.4, 0.08);
        break;
      case "dead":
        this.noiseHit(t, 0.4, 0.45, "lowpass", 1400, 200);
        this.sweep("sawtooth", 320, 50, t, 0.55, 0.22, 1200);
        break;
      case "zone":
        this.noiseHit(t, 0.9, 0.18, "bandpass", 400, 5000);
        [784, 988, 1175, 1568].forEach((f, i) => this.tone("sine", f, t + 0.25 + i * 0.07, 0.9, 0.09));
        break;
      case "start":
        [523, 659, 784, 1047].forEach((f, i) => this.tone("triangle", f, t + i * 0.06, 0.15, 0.14));
        break;
      case "best":
        [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone("triangle", f, t + i * 0.09, 0.35, 0.14));
        break;
    }
  }

  private tone(type: OscillatorType, f: number, t: number, dur: number, vol: number, cutoff?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = cutoff;
      node = node.connect(lp);
    }
    node.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private sweep(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, cutoff?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = cutoff;
      node = node.connect(lp);
    }
    node.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseHit(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }
}

/** One shared audio engine for the app. */
export const gameAudio = new GameAudio();
