/**
 * Lofi Run maps. Purely cosmetic: every map runs the same weekly course (same Sim), so scores,
 * replays and ghosts stay comparable. Each map has 3 zones that change every ZONE_METERS while
 * running; a zone is a full palette that both renderers blend towards.
 */
import type { ObstacleKind } from "./sim";

export const ZONE_METERS = 1000;
/** Sim distance is in pixels; 10 px = 1 m (so the base score equals metres run). */
export const PX_PER_M = 10;

export interface Zone {
  name: string;
  skyTop: number;
  skyMid: number;
  skyLow: number;
  stars: number;
  auroraA: number;
  auroraB: number;
  aurora: number;
  celestial: number;
  celestialAmt: number;
  fog: number;
  fogFar: number;
  far: number;
  cap: number;
  capGlow: number;
  prop: number;
  accent: number;
  glow: number;
  ground: number;
  track: number;
  water: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  light: number;
  lightI: number;
  particle: number;
  particleAmt: number;
  exposure: number;
}

/** Zone fields that are colours (blended per channel); the rest blend as plain numbers. */
export const COLOR_KEYS = [
  "skyTop", "skyMid", "skyLow", "auroraA", "auroraB", "celestial", "fog", "far", "cap", "prop", "accent", "glow",
  "ground", "track", "water", "hemiSky", "hemiGround", "light", "particle",
] as const satisfies readonly (keyof Zone)[];
export const NUM_KEYS = [
  "stars", "aurora", "celestialAmt", "fogFar", "capGlow", "hemiI", "lightI", "particleAmt", "exposure",
] as const satisfies readonly (keyof Zone)[];
export type ColorKey = (typeof COLOR_KEYS)[number];

export type Backdrop = "peaks" | "bergs" | "cave" | "hills" | "city" | "volcano" | "moon";
export type PropKind = "pine" | "icespire" | "crystal" | "blossom" | "building" | "basalt" | "moonrock";
export type ParticleKind = "snow" | "petals" | "ash" | "dust";
export type ObstacleShape = "boulder" | "pine" | "slab" | "spire" | "crystals" | "lantern" | "lamp" | "cone" | "fence" | "deadtree" | "mast";
/** A fixed colour, or a zone colour so the obstacle re-tints as zones change. */
export type Tint = number | ColorKey;
export interface ObstacleStyle {
  shape: ObstacleShape;
  color: Tint;
  cap?: Tint;
  /** Emissive strength (0 = none), lit with `glowColor` or the zone's glow. */
  glow?: number;
  glowColor?: Tint;
}

export interface MapDef {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  backdrop: Backdrop;
  props: PropKind;
  particles: ParticleKind;
  celestialKind: "moon" | "planet";
  groundAmp: number;
  water?: boolean;
  obstacles: Record<ObstacleKind, ObstacleStyle>;
  base: Omit<Zone, "name">;
  zones: (Partial<Zone> & { name: string })[];
}

const NIGHT_SNOW: Omit<Zone, "name"> = {
  skyTop: 0x040a1f, skyMid: 0x0f2a5e, skyLow: 0x3f74b0, stars: 1,
  auroraA: 0x2dd4bf, auroraB: 0x38bdf8, aurora: 0.5, celestial: 0xf3f9ff, celestialAmt: 1,
  fog: 0x2a4f86, fogFar: 340, far: 0x35598a, cap: 0xf2f8ff, capGlow: 0,
  prop: 0x1c5a4a, accent: 0xf8fbff, glow: 0x7dd3fc, ground: 0xf4f9ff, track: 0xdcebf8, water: 0x1d4f9a,
  hemiSky: 0xa8d0ff, hemiGround: 0xffffff, hemiI: 1.35, light: 0xdbeafe, lightI: 1.6,
  particle: 0xffffff, particleAmt: 0.7, exposure: 1.05,
};

export const MAPS: MapDef[] = [
  {
    id: "frost",
    name: "Frost Peaks",
    icon: "🏔️",
    blurb: "Lofi's home range under the northern lights",
    backdrop: "peaks",
    props: "pine",
    particles: "snow",
    celestialKind: "moon",
    groundAmp: 1,
    obstacles: {
      rock: { shape: "boulder", color: 0x6f86a3, cap: 0xf8fbff },
      tree: { shape: "pine", color: 0x1f6b52, cap: 0xf8fbff },
      ice: { shape: "slab", color: 0xa9e2ff },
    },
    base: NIGHT_SNOW,
    zones: [
      { name: "Moonlit Valley" },
      {
        name: "Aurora Ridge",
        skyTop: 0x020617, skyMid: 0x0b1f3f, skyLow: 0x1d4f6e, aurora: 1, auroraA: 0x34d399, auroraB: 0xa78bfa,
        fog: 0x163a5a, far: 0x23466e, prop: 0x14493c, hemiSky: 0x7fd1c7, glow: 0x34d399, particleAmt: 0.35,
      },
      {
        name: "Blizzard Pass",
        skyTop: 0x51627a, skyMid: 0x8597ad, skyLow: 0xc9d6e3, stars: 0, aurora: 0, celestialAmt: 0.12,
        fog: 0xb8c7d8, fogFar: 130, far: 0x7d92ab, prop: 0x355f5a, hemiSky: 0xdfe9f5, light: 0xf1f5f9, lightI: 1.0,
        particleAmt: 1, exposure: 1.0,
      },
    ],
  },
  {
    id: "glacier",
    name: "Sui Glacier Bay",
    icon: "🌊",
    blurb: "Icebergs, open water and that Sui blue",
    backdrop: "bergs",
    props: "icespire",
    particles: "snow",
    celestialKind: "moon",
    groundAmp: 0,
    water: true,
    obstacles: {
      rock: { shape: "boulder", color: 0xdbefff, cap: 0xffffff },
      tree: { shape: "spire", color: 0xbfe6ff },
      ice: { shape: "slab", color: 0x7cc8ff },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x1e5bb8, skyMid: 0x4b8fe0, skyLow: 0xbfe3ff, stars: 0, aurora: 0, auroraA: 0x38bdf8, auroraB: 0x818cf8,
      celestial: 0xfff7d6, fog: 0xa9d2f2, fogFar: 380, far: 0x6d9cc9, cap: 0xffffff, prop: 0xd6f0ff, glow: 0x60a5fa,
      ground: 0xf5fbff, track: 0xe0eefa, water: 0x1d6fd0, hemiSky: 0xcfe8ff, hemiI: 1.5, light: 0xfff8e7, lightI: 2.0,
      particleAmt: 0.12, exposure: 1.0,
    },
    zones: [
      { name: "Ice Floes" },
      {
        name: "Frozen Harbor",
        skyTop: 0x3b4a8a, skyMid: 0xd97a5a, skyLow: 0xffc98a, celestial: 0xffb46b, fog: 0xf0b98f, far: 0x8a7aa8,
        water: 0x2a4f9a, light: 0xffc08a, lightI: 1.8, hemiSky: 0xffd6b0, prop: 0xffe6d0,
      },
      {
        name: "Deep Blue",
        skyTop: 0x020b2a, skyMid: 0x0a2a6e, skyLow: 0x1f6fd1, stars: 0.8, aurora: 0.6, celestial: 0xdbeafe,
        fog: 0x0f3470, fogFar: 300, far: 0x1e3f7a, water: 0x0b3a8f, prop: 0x9cd3ff, light: 0x9cc5ff, lightI: 1.2,
        hemiSky: 0x7fb2ff, hemiI: 1.1, glow: 0x4da2ff, particleAmt: 0.5,
      },
    ],
  },
  {
    id: "caverns",
    name: "Crystal Caverns",
    icon: "💎",
    blurb: "Glowing crystals deep under the mountain",
    backdrop: "cave",
    props: "crystal",
    particles: "dust",
    celestialKind: "moon",
    groundAmp: 0.8,
    obstacles: {
      rock: { shape: "boulder", color: 0x2b3a4e, cap: "glow", glow: 0.9 },
      tree: { shape: "crystals", color: "prop", glow: 1.2 },
      ice: { shape: "slab", color: "accent", glow: 0.6 },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x02040a, skyMid: 0x061224, skyLow: 0x0b2438, stars: 0, aurora: 0, celestialAmt: 0,
      fog: 0x07192b, fogFar: 150, far: 0x1b2a3d, cap: 0x2b3d55, prop: 0x22d3ee, accent: 0x67e8f9, glow: 0x22d3ee,
      ground: 0x9fb6cc, track: 0x7f98b0, hemiSky: 0x3aa7c9, hemiGround: 0x1e293b, hemiI: 1.1, light: 0x9ff3ff,
      lightI: 0.9, particle: 0x67e8f9, particleAmt: 0.5, exposure: 1.15,
    },
    zones: [
      { name: "Glow Tunnels" },
      {
        name: "Geode Hall",
        fog: 0x1a0b2e, skyMid: 0x1a0b2e, skyLow: 0x2e1150, prop: 0xc026d3, accent: 0xf0abfc, glow: 0xd946ef,
        hemiSky: 0xa855f7, light: 0xf5d0fe, particle: 0xf0abfc, ground: 0xb8a6cc, track: 0x9a86b0,
      },
      {
        name: "Amber Vein",
        fog: 0x2a1505, skyMid: 0x1f1003, skyLow: 0x3d2006, prop: 0xf59e0b, accent: 0xfde68a, glow: 0xf59e0b,
        hemiSky: 0xfbbf24, light: 0xffe4b5, particle: 0xfde68a, ground: 0xc9b79c, track: 0xa89474,
      },
    ],
  },
  {
    id: "sakura",
    name: "Sakura Highlands",
    icon: "🌸",
    blurb: "Lofi beats, cherry blossoms, stone lanterns",
    backdrop: "hills",
    props: "blossom",
    particles: "petals",
    celestialKind: "moon",
    groundAmp: 1,
    obstacles: {
      rock: { shape: "boulder", color: 0x7c8a6e, cap: 0x9bbf7a },
      tree: { shape: "lantern", color: 0x9aa0a6, glow: 1, glowColor: "glow" },
      ice: { shape: "fence", color: 0x8b5a3c },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x6b8fd6, skyMid: 0xf3b8c8, skyLow: 0xffe3cf, stars: 0, aurora: 0, auroraA: 0xf9a8d4, auroraB: 0xc4b5fd,
      celestial: 0xfff1e0, celestialAmt: 0.9, fog: 0xf6d3d8, fogFar: 360, far: 0x8fa3c8, cap: 0xffffff,
      prop: 0x6b4a3a, accent: 0xf9a8d4, glow: 0xfde68a, ground: 0xd9efc9, track: 0xe9dcc4, hemiSky: 0xffe4ec,
      hemiGround: 0xd9efc9, hemiI: 1.4, light: 0xfff0e0, lightI: 1.8, particle: 0xfbcfe8, particleAmt: 0.6, exposure: 1.0,
    },
    zones: [
      { name: "Dawn Meadow" },
      {
        name: "Temple Sunset",
        skyTop: 0x4c3a8a, skyMid: 0xf2849e, skyLow: 0xffb36b, celestial: 0xffa057, fog: 0xf7a98f, far: 0x7a6aa0,
        light: 0xffb27a, lightI: 1.7, hemiSky: 0xffc6a8, accent: 0xfb7185, ground: 0xc9dcae,
      },
      {
        name: "Lantern Night",
        skyTop: 0x0b0a24, skyMid: 0x2a1d5c, skyLow: 0x5b3a7a, stars: 0.8, celestial: 0xfff1d6, fog: 0x2b2350,
        fogFar: 300, far: 0x3a3470, prop: 0x3b2a22, accent: 0xf472b6, glow: 0xfbbf24, ground: 0x5d7a5a,
        track: 0x8a7a66, hemiSky: 0x8b7ad8, hemiGround: 0x3a4a3a, hemiI: 1.0, light: 0xc7b8ff, lightI: 1.0,
        particle: 0xf9a8d4, exposure: 1.15,
      },
    ],
  },
  {
    id: "city",
    name: "Lofi City",
    icon: "🌃",
    blurb: "Snowy streets and neon nights downtown",
    backdrop: "city",
    props: "building",
    particles: "snow",
    celestialKind: "moon",
    groundAmp: 0,
    obstacles: {
      rock: { shape: "cone", color: 0xf97316, cap: 0xffffff },
      tree: { shape: "lamp", color: 0x2a2d3a, glow: 1.4, glowColor: "glow" },
      ice: { shape: "slab", color: 0xa9e2ff },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x1e1b4b, skyMid: 0x7c3a6e, skyLow: 0xf29a6b, stars: 0.2, aurora: 0, auroraA: 0xf472b6, auroraB: 0x22d3ee,
      celestial: 0xffc58a, celestialAmt: 0.8, fog: 0x6b4a6e, fogFar: 320, far: 0x2a2350, cap: 0x3a3470,
      prop: 0x3b3a5a, accent: 0xffd27a, glow: 0xffb347, ground: 0xdfe5ee, track: 0x4b5162, hemiSky: 0xffb8a0,
      hemiGround: 0xa0a8c0, hemiI: 1.2, light: 0xffc9a0, lightI: 1.4, particleAmt: 0.4, exposure: 1.05,
    },
    zones: [
      { name: "Downtown Dusk" },
      {
        name: "Neon District",
        skyTop: 0x0a0420, skyMid: 0x2a0b4a, skyLow: 0x6d1a6e, stars: 0.4, celestial: 0xf0abfc, celestialAmt: 0.5,
        fog: 0x3a0f4a, far: 0x1a1030, accent: 0xf472b6, glow: 0x22d3ee, hemiSky: 0xc084fc, hemiGround: 0x6b5a9a,
        light: 0xe9a8ff, lightI: 1.0, ground: 0xc9c4dc, track: 0x3a3550, exposure: 1.15,
      },
      {
        name: "Snowy Midnight",
        skyTop: 0x020617, skyMid: 0x0f1d3a, skyLow: 0x2a3f66, stars: 0.6, celestial: 0xe2e8f0, fog: 0x24324f,
        fogFar: 220, far: 0x141e33, accent: 0xfde68a, glow: 0xfde68a, hemiSky: 0x8ea8d8, hemiGround: 0x8a94b0,
        hemiI: 1.0, light: 0xbcd0f5, lightI: 1.0, particleAmt: 1, ground: 0xe8eef7, track: 0x515a70,
      },
    ],
  },
  {
    id: "volcano",
    name: "Ember Ridge",
    icon: "🌋",
    blurb: "A yeti far from home, dodging lava rock",
    backdrop: "volcano",
    props: "basalt",
    particles: "ash",
    celestialKind: "moon",
    groundAmp: 1,
    obstacles: {
      rock: { shape: "boulder", color: 0x1f1a1f, cap: "glow", glow: 1 },
      tree: { shape: "deadtree", color: 0x2a1f1a },
      ice: { shape: "slab", color: "glow", glow: 1.2 },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x1a1012, skyMid: 0x4a2a24, skyLow: 0x8a5a44, stars: 0.1, aurora: 0, auroraA: 0xf97316, auroraB: 0xef4444,
      celestial: 0xffb08a, celestialAmt: 0.5, fog: 0x5a3a30, fogFar: 280, far: 0x3a2a2a, cap: 0xff6a1a, capGlow: 1,
      prop: 0x4a3c36, accent: 0xff7a2a, glow: 0xff5a1a, ground: 0x8a8078, track: 0x6e655e, hemiSky: 0xff9a70,
      hemiGround: 0x5a4a44, hemiI: 1.1, light: 0xffb38a, lightI: 1.4, particle: 0xbab0a8, particleAmt: 0.6,
    },
    zones: [
      { name: "Ash Fields" },
      {
        name: "Lava Falls",
        skyTop: 0x200806, skyMid: 0x6a1a0c, skyLow: 0xd9481a, fog: 0x7a2a12, aurora: 0.3, glow: 0xff3d0a,
        particle: 0xff8a3d, particleAmt: 0.9, ground: 0x6a5a52, light: 0xff8a4d, hemiSky: 0xff7a4a,
      },
      {
        name: "Obsidian Peak",
        skyTop: 0x05030a, skyMid: 0x1a0f1f, skyLow: 0x3a1f2a, stars: 0.7, celestial: 0xff6a3d, celestialAmt: 0.9,
        fog: 0x1f1418, fogFar: 240, far: 0x15101a, prop: 0x2e2630, ground: 0x4a4448, track: 0x38343a,
        hemiSky: 0x9a5a7a, hemiGround: 0x2a2428, hemiI: 0.9, light: 0xff9a7a, lightI: 1.0, particle: 0xff6a2a,
        particleAmt: 0.5, exposure: 1.2,
      },
    ],
  },
  {
    id: "moon",
    name: "Lunar Run",
    icon: "🌕",
    blurb: "Low gravity vibes (same jumps, promise)",
    backdrop: "moon",
    props: "moonrock",
    particles: "dust",
    celestialKind: "planet",
    groundAmp: 1.2,
    obstacles: {
      rock: { shape: "boulder", color: 0x9aa0aa },
      tree: { shape: "mast", color: 0xd1d5db, glow: 1.4, glowColor: "glow" },
      ice: { shape: "crystals", color: "glow", glow: 1 },
    },
    base: {
      ...NIGHT_SNOW,
      skyTop: 0x000000, skyMid: 0x02030a, skyLow: 0x0a0f24, stars: 1, aurora: 0, auroraA: 0x8b5cf6, auroraB: 0x22d3ee,
      celestial: 0x4f9dff, celestialAmt: 1, fog: 0x05070f, fogFar: 420, far: 0x8a8f99, cap: 0xc9ccd4,
      prop: 0x9aa0aa, accent: 0xc4b5fd, glow: 0x8b5cf6, ground: 0xbfc3cc, track: 0xa9adb6, hemiSky: 0x9fb0d0,
      hemiGround: 0x6a6e78, hemiI: 1.0, light: 0xffffff, lightI: 2.2, particle: 0xd8dcf0, particleAmt: 0.15,
    },
    zones: [
      { name: "Lunar Plains" },
      {
        name: "Asteroid Belt",
        aurora: 0.4, auroraA: 0x9ca3af, auroraB: 0xa78bfa, celestial: 0xffb26b, ground: 0xa8a29e, track: 0x948e8a,
        far: 0x78716c, particleAmt: 0.5, hemiSky: 0xc9b8a0,
      },
      {
        name: "Nebula Drift",
        skyTop: 0x0b0220, skyMid: 0x2a0b55, skyLow: 0x7a1f7a, aurora: 1, auroraA: 0xec4899, auroraB: 0x8b5cf6,
        celestial: 0x67e8f9, fog: 0x1a0a33, ground: 0xb9b4d6, track: 0xa29dc2, far: 0x6a64a0, hemiSky: 0xc4a8ff,
        glow: 0xf0abfc, particle: 0xf5d0fe, particleAmt: 0.4, exposure: 1.15,
      },
    ],
  },
];

export const mapById = (id: string | null | undefined): MapDef => MAPS.find((m) => m.id === id) ?? MAPS[0];
export const zoneOf = (m: MapDef, i: number): Zone => ({ ...m.base, ...m.zones[((i % m.zones.length) + m.zones.length) % m.zones.length] });

/** Blend palette `cur` towards `to` by k (0..1), in place. */
export function blendZone(cur: Zone, to: Zone, k: number) {
  for (const key of COLOR_KEYS) cur[key] = lerpColor(cur[key], to[key], k);
  for (const key of NUM_KEYS) cur[key] = cur[key] + (to[key] - cur[key]) * k;
  cur.name = to.name;
}

export function lerpColor(a: number, b: number, k: number): number {
  const ch = (x: number, y: number) => {
    let step = (y - x) * k;
    // Always make progress so a slow blend can't stall a channel short of its target
    if (step !== 0 && Math.abs(step) < 1) step = Math.sign(step);
    return Math.round(x + step);
  };
  return (ch((a >> 16) & 255, (b >> 16) & 255) << 16) | (ch((a >> 8) & 255, (b >> 8) & 255) << 8) | ch(a & 255, b & 255);
}

export const hex = (n: number) => "#" + (n & 0xffffff).toString(16).padStart(6, "0");
export const rgba = (n: number, a: number) => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
export const shade = (n: number, f: number) => lerpColor(n, f < 1 ? 0 : 0xffffff, f < 1 ? 1 - f : f - 1);
