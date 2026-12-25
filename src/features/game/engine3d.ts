/**
 * Lofi Run in 3D (three.js). Same game, same deterministic Sim and replays as the 2D engine:
 * only the picture changes. Each map builds its own backdrop, props, particles and obstacle
 * models; zones (every 1,000 m) re-tint everything through the base engine's blended palette.
 *
 * Sim space is pixels (x to the right, y down, ground at GROUND); world space is metres-ish:
 * wx = (x - PLAYER_X) * S, wy = (GROUND - y) * S, the track runs along z = 0.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LofiRun, type GameCallbacks } from "./engine";
import type { MapDef, ObstacleStyle, PropKind, Tint, Zone, ColorKey } from "./maps";
import { GROUND, PLAYER_X, R, type Obstacle, type ObstacleKind } from "./sim";

const S = 1 / 20;
const wx = (x: number) => (x - PLAYER_X) * S;
const wy = (y: number) => (GROUND - y) * S;
/** Camera: low 3/4 view; the rider sits ~1/4 in from the left, like the 2D game. */
const CAM = { x: 4.2, y: 4.6, z: 21, lx: 6.6, ly: 3.2 };

function faceUrl(): string | null {
  try {
    const u = localStorage.getItem("suish.yetiFace");
    return u && /^https:\/\//.test(u) ? `/api/img?u=${encodeURIComponent(u)}` : null;
  } catch {
    return null;
  }
}

type Rig = { group: THREE.Group; body: THREE.Group; head: THREE.Group; scarfTail: THREE.Mesh; arm: THREE.Mesh; mats: THREE.Material[] };
type Scroller = { obj: THREE.Object3D; base: number; parallax: number; span: number; lo: number };
type PropLayer = { meshes: THREE.InstancedMesh[]; xs: number[]; zs: number[]; sc: [number, number, number][]; span: number };
type ObsMats = { body: THREE.Material; cap: THREE.Material; glow: THREE.MeshStandardMaterial; halo: THREE.SpriteMaterial };

export class LofiRun3D extends LofiRun {
  private lastT = 0;
  /** Pulls the camera back on narrow screens so the same stretch of course stays in view. */
  private camK = 1;
  private r3?: {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    clock: THREE.Clock;
    tints: ((P: Zone) => void)[];
    player: Rig;
    ghostRig: Rig;
    obstacleMeshes: WeakMap<Obstacle, THREE.Object3D>;
    liveObstacles: Set<THREE.Object3D>;
    coinMeshes: WeakMap<object, THREE.Mesh>;
    liveCoins: Set<THREE.Mesh>;
    coinCount: number;
    coinGeo: THREE.CylinderGeometry;
    suiMats: THREE.Material[];
    lofiMats: THREE.Material[];
    suiGlow: THREE.SpriteMaterial;
    lofiGlow: THREE.SpriteMaterial;
    scrollers: Scroller[];
    props: PropLayer;
    mounds: { mesh: THREE.InstancedMesh; xs: number[]; zs: number[]; span: number };
    particles: THREE.Points;
    puffs: THREE.Points;
    aurora: THREE.ShaderMaterial[];
    stars: THREE.Points;
    obsMats: Record<ObstacleKind, ObsMats>;
    geo: { rock: THREE.BufferGeometry; trunk: THREE.Material };
    camY: number;
  };

  constructor(canvas: HTMLCanvasElement, cb: GameCallbacks, map?: MapDef) {
    super(canvas, cb, { external: true, map });
    this.build();
    this.resize();
  }

  /** Bind a colour to a fixed value or a zone colour (re-tinted every frame). */
  private tint(c: THREE.Color, t: Tint, mul = 1) {
    if (typeof t === "number") {
      c.setHex(t).multiplyScalar(mul);
      return;
    }
    const key = t as ColorKey;
    this.r3!.tints.push((P) => c.setHex(P[key]).multiplyScalar(mul));
  }

  // ── Scene ──────────────────────────────────────────────────────────────
  private build() {
    const map = this.map;
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const fog = new THREE.Fog(0x2a4f86, 70, 340);
    scene.fog = fog;
    const camera = new THREE.PerspectiveCamera(36, 4 / 3, 0.1, 700);
    camera.position.set(CAM.x, CAM.y, CAM.z);
    camera.lookAt(CAM.lx, CAM.ly, 0);

    // Partially built state so tint() can register while we build.
    this.r3 = { renderer, scene, camera, tints: [] } as unknown as NonNullable<typeof this.r3>;
    const tints = this.r3.tints;
    tints.push((P) => {
      fog.color.setHex(P.fog);
      fog.far = P.fogFar;
      fog.near = P.fogFar * 0.22;
      renderer.toneMappingExposure = P.exposure + this.flash * 1.5;
    });

    // Sky dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP; void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 c = mix(low, mid, smoothstep(0.0, 0.25, h)); c = mix(c, top, smoothstep(0.25, 0.8, h)); gl_FragColor = vec4(c, 1.0); }",
    });
    this.tint(skyMat.uniforms.top.value, "skyTop");
    this.tint(skyMat.uniforms.mid.value, "skyMid");
    this.tint(skyMat.uniforms.low.value, "skyLow");
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), skyMat));

    // Stars
    const starPos: number[] = [];
    for (let i = 0; i < 1100; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * 0.47 * Math.PI;
      const r = 480;
      starPos.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th));
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe0f2fe, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
    scene.add(stars);

    // Moon or planet + glow
    const planet = map.celestialKind === "planet";
    const celMat = new THREE.MeshBasicMaterial({ fog: false, transparent: true });
    if (planet) celMat.map = bandsTexture();
    this.tint(celMat.color, "celestial", planet ? 1 : 1.05);
    const cel = new THREE.Mesh(new THREE.SphereGeometry(planet ? 22 : 7, 40, 20), celMat);
    cel.position.set(planet ? -30 : 46, planet ? 44 : 52, -330);
    if (planet) cel.rotation.z = 0.35;
    scene.add(cel);
    let ringMat: THREE.MeshBasicMaterial | null = null;
    if (planet) {
      ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, fog: false, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(28, 40, 64), ringMat);
      ring.position.copy(cel.position);
      ring.rotation.set(-1.25, 0.25, 0.3);
      scene.add(ring);
    }
    const glowMat = new THREE.SpriteMaterial({ map: radialTexture("rgba(255,255,255,0.7)", "rgba(255,255,255,0)"), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    this.tint(glowMat.color, "celestial");
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(planet ? 130 : 80, planet ? 130 : 80, 1);
    glow.position.copy(cel.position);
    scene.add(glow);
    tints.push((P) => {
      cel.visible = P.celestialAmt > 0.02;
      celMat.opacity = Math.min(1, P.celestialAmt);
      glowMat.opacity = P.celestialAmt * 0.6;
      if (ringMat) ringMat.opacity = 0.45 * P.celestialAmt;
    });

    // Aurora curtains
    const aurora: THREE.ShaderMaterial[] = [];
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { t: { value: 0 }, ca: { value: new THREE.Color() }, cb: { value: new THREE.Color() }, seed: { value: i * 2.7 }, amt: { value: 0.5 } },
        vertexShader:
          "uniform float t; uniform float seed; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; p.z += sin(p.x*0.025 + t*0.35 + seed)*14.0; p.y += sin(p.x*0.04 + t*0.5 + seed)*4.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }",
        fragmentShader:
          "uniform float t; uniform vec3 ca; uniform vec3 cb; uniform float seed; uniform float amt; varying vec2 vUv; void main(){ float band = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y)); float rays = 0.55 + 0.45*sin(vUv.x*80.0 + t*1.3 + seed) * sin(vUv.x*23.0 - t*0.7); vec3 c = mix(ca, cb, vUv.x); gl_FragColor = vec4(c, band * rays * amt * 1.1); }",
      });
      this.tint(mat.uniforms.ca.value, i ? "auroraB" : "auroraA");
      this.tint(mat.uniforms.cb.value, i ? "auroraA" : "auroraB");
      tints.push((P) => (mat.uniforms.amt.value = P.aurora));
      aurora.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(560, 70, 120, 1), mat);
      m.position.set(0, 46 + i * 9, -320 - i * 25);
      scene.add(m);
    }

    // Lights
    const hemi = new THREE.HemisphereLight(0xa8d0ff, 0xffffff, 1.35);
    this.tint(hemi.color, "hemiSky");
    this.tint(hemi.groundColor, "hemiGround");
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xdbeafe, 1.6);
    this.tint(sun.color, "light");
    tints.push((P) => {
      hemi.intensity = P.hemiI;
      sun.intensity = P.lightI;
    });
    sun.position.set(-14, 22, 16);
    sun.target.position.set(8, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -8, right: 26, top: 12, bottom: -6, near: 1, far: 70 });
    sun.shadow.bias = -0.0005;
    scene.add(sun, sun.target);
    const rim = new THREE.PointLight(0x7dd3fc, 12, 18, 2);
    this.tint(rim.color, "glow");
    rim.position.set(-2, 3, 4);
    scene.add(rim);

    // Ground with drifts / dunes (flat near the track), plus the packed track
    const groundGeo = new THREE.PlaneGeometry(460, 260, 150, 84);
    const gp = groundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i);
      const y = gp.getY(i);
      const off = Math.abs(-y - 60); // world z = -y - 60
      const amp = THREE.MathUtils.clamp((off - 5) / 30, 0, 1) * map.groundAmp;
      gp.setZ(i, amp * (Math.sin(x * 0.18) * 0.35 + Math.sin(y * 0.3 + x * 0.05) * 0.4 + Math.sin(x * 0.04 - y * 0.08) * 1.2 + 0.6));
    }
    groundGeo.computeVertexNormals();
    const groundMat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    this.tint(groundMat.color, "ground");
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(60, 0, -60);
    ground.receiveShadow = true;
    scene.add(ground);
    const trackMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    this.tint(trackMat.color, "track");
    const track = new THREE.Mesh(new THREE.PlaneGeometry(460, 2.4), trackMat);
    track.rotation.x = -Math.PI / 2;
    track.position.set(60, 0.01, 0);
    track.receiveShadow = true;
    scene.add(track);
    if (map.water) {
      const waterMat = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.45 });
      this.tint(waterMat.color, "water");
      const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 360), waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.set(60, 0.08, -6 - 180);
      water.receiveShadow = true;
      scene.add(water);
    }

    const scrollers = this.backdrop();
    const props = this.propLayer(map.props);

    // Little mounds near the track (snow drifts, or dunes/rocks tinted like the ground)
    const moundCount = map.backdrop === "city" ? 0 : 30;
    const moundMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    this.tint(moundMat.color, "ground", 1.04);
    const moundMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), moundMat, Math.max(1, moundCount));
    moundMesh.count = moundCount;
    moundMesh.receiveShadow = true;
    const mxs: number[] = [],
      mzs: number[] = [];
    for (let i = 0; i < moundCount; i++) {
      mxs.push(Math.random() * 60 - 10);
      mzs.push(Math.random() < 0.5 ? 2.2 + Math.random() * 3 : -2.2 - Math.random() * 3);
    }
    scene.add(moundMesh);

    // Weather particles (snow, petals, ash/embers, dust)
    const pCount = 900;
    const pp = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pp[i * 3] = Math.random() * 60 - 15;
      pp[i * 3 + 1] = Math.random() * 22;
      pp[i * 3 + 2] = Math.random() * 30 - 22;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pp, 3));
    const flakeTex = radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    const pMat = new THREE.PointsMaterial({
      size: map.particles === "petals" ? 0.3 : map.particles === "dust" ? 0.12 : 0.16,
      map: flakeTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
      blending: map.particles === "ash" || map.particles === "dust" ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.tint(pMat.color, "particle");
    const particles = new THREE.Points(pGeo, pMat);
    particles.frustumCulled = false;
    tints.push((P) => pGeo.setDrawRange(0, Math.round(pCount * Math.min(1, P.particleAmt))));
    scene.add(particles);

    const puffGeo = new THREE.BufferGeometry();
    puffGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(240 * 3), 3));
    const puffMat = new THREE.PointsMaterial({ size: 0.28, map: flakeTex, transparent: true, depthWrite: false });
    this.tint(puffMat.color, "ground", 1.1);
    const puffs = new THREE.Points(puffGeo, puffMat);
    puffs.frustumCulled = false;
    scene.add(puffs);

    // Coins: SUI (blue rim) and golden $LOFI with the Yeti's face
    const loader = new THREE.TextureLoader();
    const tex = (url: string | null) => {
      if (!url) return null;
      const t = loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const suiTex = tex("/logos/SUI.svg");
    const faceTex = tex(faceUrl());
    const coinGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.14, 40);
    coinGeo.rotateX(Math.PI / 2);
    const suiFace = new THREE.MeshStandardMaterial({ map: suiTex, roughness: 0.35, metalness: 0.2, emissive: 0x0b3a7a, emissiveIntensity: 0.35 });
    const suiRim = new THREE.MeshStandardMaterial({ color: 0x2f7cf6, roughness: 0.25, metalness: 0.75 });
    const lofiFace = new THREE.MeshStandardMaterial({ map: faceTex, color: faceTex ? 0xffffff : 0xfde68a, roughness: 0.35, metalness: 0.1, emissive: 0x4a3000, emissiveIntensity: 0.3 });
    const lofiRim = new THREE.MeshStandardMaterial({ color: 0xf5b301, roughness: 0.2, metalness: 0.95 });

    // Obstacle materials, one set per obstacle kind for this map
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    jitter(rockGeo, 0.18);
    const trunk = new THREE.MeshStandardMaterial({ color: 0x5a3a26, roughness: 0.9 });
    const haloTex = radialTexture("rgba(255,255,255,0.8)", "rgba(255,255,255,0)");
    const obsMats = {} as Record<ObstacleKind, ObsMats>;
    for (const kind of ["rock", "tree", "ice"] as ObstacleKind[]) obsMats[kind] = this.obstacleMats(map.obstacles[kind], haloTex);

    const player = this.rig(faceTex, false);
    const ghostRig = this.rig(null, true);
    ghostRig.group.visible = false;
    scene.add(player.group, ghostRig.group);

    Object.assign(this.r3, {
      clock: new THREE.Clock(),
      player,
      ghostRig,
      obstacleMeshes: new WeakMap(),
      liveObstacles: new Set(),
      coinMeshes: new WeakMap(),
      liveCoins: new Set(),
      coinCount: 0,
      coinGeo,
      suiMats: [suiRim, suiFace, suiFace],
      lofiMats: [lofiRim, lofiFace, lofiFace],
      suiGlow: new THREE.SpriteMaterial({ map: radialTexture("rgba(77,162,255,0.55)", "rgba(77,162,255,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      lofiGlow: new THREE.SpriteMaterial({ map: radialTexture("rgba(255,200,60,0.6)", "rgba(255,200,60,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      scrollers,
      props,
      mounds: { mesh: moundMesh, xs: mxs, zs: mzs, span: 60 },
      particles,
      puffs,
      aurora,
      stars,
      obsMats,
      geo: { rock: rockGeo, trunk },
      camY: 0,
    });
    for (const f of tints) f(this.pal);
  }

  // ── Backdrops ──────────────────────────────────────────────────────────
  private backdrop(): Scroller[] {
    const map = this.map;
    const scene = this.r3!.scene;
    const out: Scroller[] = [];
    const add = (obj: THREE.Object3D, base: number, parallax: number, span: number, lo: number) => {
      obj.position.x = base;
      scene.add(obj);
      out.push({ obj, base, parallax, span, lo });
    };
    const farMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
    this.tint(farMat.color, "far");
    const capMat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    this.tint(capMat.color, "cap");
    this.tint(capMat.emissive, "cap");
    this.r3!.tints.push((P) => (capMat.emissiveIntensity = P.capGlow * 0.9));

    const peaks = (n: number, z: number, hMin: number, hVar: number, volcanic: boolean) => {
      const spacing = 44;
      for (let i = 0; i < n; i++) {
        const h = hMin + Math.random() * hVar;
        const r = h * (0.75 + Math.random() * 0.35);
        const g = new THREE.Group();
        const top = volcanic ? r * 0.16 : 0;
        const body = new THREE.Mesh(volcanic ? new THREE.CylinderGeometry(top, r, h, 8, 3) : new THREE.ConeGeometry(r, h, 7, 3), farMat);
        jitter(body.geometry as THREE.BufferGeometry, 2.2);
        body.position.y = h / 2 - 2;
        g.add(body);
        if (volcanic) {
          // Lava rim + a glow over the crater
          const rimGeo = new THREE.CylinderGeometry(top * 1.05, top * 1.6, h * 0.1, 8);
          const lava = new THREE.Mesh(rimGeo, capMat);
          lava.position.y = h - 2 - h * 0.05;
          g.add(lava);
          const glowMat = new THREE.SpriteMaterial({ map: radialTexture("rgba(255,255,255,0.8)", "rgba(255,255,255,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
          this.tint(glowMat.color, "glow");
          this.r3!.tints.push((P) => (glowMat.opacity = 0.7 * P.capGlow));
          const s = new THREE.Sprite(glowMat);
          s.scale.set(r * 1.2, r * 0.9, 1);
          s.position.y = h + 2;
          g.add(s);
        } else {
          const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.36, h * 0.36, 7, 1), capMat);
          cap.position.y = h - h * 0.18 - 2;
          g.add(cap);
        }
        g.rotation.y = Math.random() * Math.PI;
        g.position.z = z - (i % 3) * 34;
        add(g, i * spacing - 180, 0.08, n * spacing, -180);
      }
    };

    if (map.backdrop === "peaks") peaks(14, -210, 42, 46, false);
    if (map.backdrop === "volcano") peaks(12, -200, 38, 40, true);
    if (map.backdrop === "bergs") {
      peaks(12, -250, 30, 34, false);
      const bergMat = new THREE.MeshStandardMaterial({ roughness: 0.35, flatShading: true });
      this.tint(bergMat.color, "cap");
      const geo = new THREE.IcosahedronGeometry(1, 1);
      for (let i = 0; i < 22; i++) {
        const m = new THREE.Mesh(geo.clone(), bergMat);
        jitter(m.geometry as THREE.BufferGeometry, 0.35);
        const z = -30 - Math.random() * 120;
        m.scale.set(3 + Math.random() * 7, 1.5 + Math.random() * 5, 2.5 + Math.random() * 5);
        m.position.set(0, m.scale.y * 0.35, z);
        m.rotation.y = Math.random() * Math.PI;
        const par = THREE.MathUtils.mapLinear(z, -30, -150, 0.65, 0.2);
        add(m, Math.random() * 260 - 60, par, 260, -60);
      }
    }
    if (map.backdrop === "cave") {
      // Rock walls far back, a ceiling and hanging stalactites
      const geo = new THREE.IcosahedronGeometry(1, 1);
      for (let i = 0; i < 26; i++) {
        const m = new THREE.Mesh(geo.clone(), farMat);
        jitter(m.geometry as THREE.BufferGeometry, 0.3);
        const s = 16 + Math.random() * 16;
        m.scale.set(s, s * (0.9 + Math.random() * 0.6), s);
        m.position.set(0, Math.random() * 14 - 2, -80 - Math.random() * 40);
        add(m, i * 24 - 150, 0.2, 26 * 24, -150);
      }
      const ceilMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
      this.tint(ceilMat.color, "far", 0.6);
      const ceil = new THREE.Mesh(new THREE.PlaneGeometry(800, 300, 1, 1), ceilMat);
      ceil.rotation.x = Math.PI / 2;
      ceil.position.set(60, 26, -100);
      scene.add(ceil);
      const tipGeo = new THREE.ConeGeometry(1, 1, 6);
      tipGeo.rotateX(Math.PI);
      tipGeo.translate(0, -0.5, 0);
      for (let i = 0; i < 70; i++) {
        const m = new THREE.Mesh(tipGeo, farMat);
        const z = -8 - Math.random() * 90;
        const s = 0.8 + Math.random() * 2.6;
        m.scale.set(s, 3 + Math.random() * 9, s);
        m.position.set(0, 26, z);
        const par = THREE.MathUtils.mapLinear(z, -8, -98, 0.9, 0.3);
        add(m, Math.random() * 200 - 40, par, 200, -40);
      }
    }
    if (map.backdrop === "hills") {
      peaks(5, -280, 46, 20, false);
      const hillMat = new THREE.MeshStandardMaterial({ roughness: 1 });
      this.tint(hillMat.color, "ground", 0.82);
      const geo = new THREE.SphereGeometry(1, 24, 12);
      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(geo, hillMat);
        const r = 28 + Math.random() * 30;
        const z = -70 - Math.random() * 80;
        m.scale.set(r, r * (0.22 + Math.random() * 0.14), r * 0.6);
        m.position.set(0, -2, z);
        add(m, i * 40 - 160, 0.18, 16 * 40, -160);
      }
    }
    if (map.backdrop === "city") {
      const winTex = windowTexture();
      const bMat = new THREE.MeshStandardMaterial({ roughness: 0.8, emissiveMap: winTex, emissiveIntensity: 1 });
      this.tint(bMat.color, "far");
      this.tint(bMat.emissive, "accent");
      const geo = new THREE.BoxGeometry(1, 1, 1);
      geo.translate(0, 0.5, 0);
      for (let i = 0; i < 46; i++) {
        const m = new THREE.Mesh(geo, bMat);
        const z = -110 - Math.random() * 90;
        m.scale.set(8 + Math.random() * 10, 15 + Math.random() * 55, 8 + Math.random() * 6);
        m.position.set(0, 0, z);
        add(m, i * 16 - 180, 0.1, 46 * 16, -180);
      }
    }
    if (map.backdrop === "moon") {
      const geo = new THREE.SphereGeometry(1, 20, 10);
      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(geo, farMat);
        const r = 20 + Math.random() * 26;
        m.scale.set(r, r * (0.2 + Math.random() * 0.15), r * 0.7);
        m.position.set(0, -3, -110 - Math.random() * 80);
        add(m, i * 40 - 160, 0.1, 16 * 40, -160);
      }
      // Craters on the near ground
      const crMat = new THREE.MeshStandardMaterial({ roughness: 1 });
      this.tint(crMat.color, "ground", 0.82);
      const crGeo = new THREE.TorusGeometry(1, 0.22, 6, 20);
      crGeo.rotateX(Math.PI / 2);
      for (let i = 0; i < 24; i++) {
        const m = new THREE.Mesh(crGeo, crMat);
        const z = -5 - Math.random() * 45;
        const s = 1 + Math.random() * 3.5;
        m.scale.set(s, 0.6, s * 0.8);
        m.position.set(0, 0.05, z);
        m.receiveShadow = true;
        add(m, Math.random() * 120 - 30, 1, 120, -30);
      }
    }
    return out;
  }

  // ── Props (instanced background objects) ───────────────────────────────
  private propLayer(kind: PropKind): PropLayer {
    const scene = this.r3!.scene;
    const std = (key: ColorKey, extra: THREE.MeshStandardMaterialParameters = {}, mul = 1) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true, ...extra });
      this.tint(m.color, key, mul);
      return m;
    };
    let parts: [THREE.BufferGeometry, THREE.Material][];
    let count = 110;
    let zMin = -7;
    let zMax = -45;
    let scale = (): [number, number, number] => {
      const s = 0.9 + Math.random() * 1.6;
      return [s, s, s];
    };
    switch (kind) {
      case "pine":
        parts = [[mergePine(), std("prop")]];
        break;
      case "icespire": {
        const g = mergeAll([new THREE.ConeGeometry(0.6, 3.2, 6).translate(0, 1.6, 0), new THREE.ConeGeometry(0.4, 2.0, 6).translate(0.55, 1.0, 0.2), new THREE.ConeGeometry(0.3, 1.4, 6).translate(-0.45, 0.7, -0.1)]);
        parts = [[g, std("prop", { roughness: 0.2, metalness: 0.1 })]];
        count = 55;
        scale = () => {
          const k = 0.6 + Math.random() * 0.8;
          return [k, k, k];
        };
        break;
      }
      case "crystal": {
        const g = mergeAll([
          new THREE.OctahedronGeometry(0.5).scale(1, 3, 1).translate(0, 1.4, 0),
          new THREE.OctahedronGeometry(0.35).scale(1, 2.6, 1).rotateZ(0.4).translate(0.5, 0.8, 0),
          new THREE.OctahedronGeometry(0.3).scale(1, 2.2, 1).rotateZ(-0.5).translate(-0.45, 0.6, 0.2),
        ]);
        const m = std("prop", { roughness: 0.25, metalness: 0.2 });
        this.tint(m.emissive, "glow");
        m.emissiveIntensity = 0.75;
        parts = [[g, m]];
        count = 90;
        break;
      }
      case "blossom": {
        const crown = mergeAll([
          new THREE.IcosahedronGeometry(0.95, 1).translate(0, 2.3, 0),
          new THREE.IcosahedronGeometry(0.7, 1).translate(0.7, 2.0, 0.2),
          new THREE.IcosahedronGeometry(0.65, 1).translate(-0.65, 2.05, -0.15),
        ]);
        parts = [
          [new THREE.CylinderGeometry(0.12, 0.2, 2.0, 6).translate(0, 1.0, 0), std("prop")],
          [crown, std("accent", { roughness: 0.9 })],
        ];
        break;
      }
      case "building": {
        const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
        const m = std("prop", { flatShading: false, emissiveMap: windowTexture(), emissiveIntensity: 1.1 });
        this.tint(m.emissive, "accent");
        parts = [[g, m]];
        count = 30;
        zMin = -16;
        zMax = -60;
        scale = () => [2.5 + Math.random() * 2.5, 2 + Math.random() * 5.5, 2.5 + Math.random() * 2];
        break;
      }
      case "basalt": {
        const g = mergeAll([
          new THREE.CylinderGeometry(0.45, 0.5, 1, 6).scale(1, 2.6, 1).translate(0, 1.3, 0),
          new THREE.CylinderGeometry(0.4, 0.45, 1, 6).scale(1, 1.8, 1).translate(0.8, 0.9, 0.1),
          new THREE.CylinderGeometry(0.38, 0.42, 1, 6).scale(1, 1.2, 1).translate(-0.7, 0.6, -0.2),
        ]);
        parts = [[g, std("prop", { roughness: 0.6 })]];
        count = 60;
        scale = () => {
          const k = 0.5 + Math.random() * 0.7;
          return [k, k * (0.8 + Math.random() * 0.6), k];
        };
        break;
      }
      case "moonrock": {
        const g = new THREE.IcosahedronGeometry(1, 0);
        jitter(g, 0.3);
        g.translate(0, 0.25, 0);
        parts = [[g, std("prop")]];
        count = 70;
        scale = () => {
          const s = 0.5 + Math.random() * 1.6;
          return [s, s * 0.55, s];
        };
        break;
      }
    }
    const meshes = parts.map(([g, m]) => {
      const im = new THREE.InstancedMesh(g, m, count);
      scene.add(im);
      return im;
    });
    const xs: number[] = [],
      zs: number[] = [],
      sc: [number, number, number][] = [];
    for (let i = 0; i < count; i++) {
      xs.push(Math.random() * 120 - 30);
      zs.push(zMin + Math.random() * (zMax - zMin));
      sc.push(scale());
    }
    return { meshes, xs, zs, sc, span: 120 };
  }

  // ── Obstacles ──────────────────────────────────────────────────────────
  private obstacleMats(st: ObstacleStyle, haloTex: THREE.Texture): ObsMats {
    let body: THREE.MeshStandardMaterial;
    if (st.shape === "slab") body = new THREE.MeshPhysicalMaterial({ roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.85, clearcoat: 1, clearcoatRoughness: 0.1 });
    else body = new THREE.MeshStandardMaterial({ roughness: st.shape === "crystals" ? 0.25 : 0.8, flatShading: true });
    this.tint(body.color, st.color);
    if (st.glow && !st.glowColor) {
      this.tint(body.emissive, st.color);
      body.emissiveIntensity = st.glow * 0.6;
    }
    const cap = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
    this.tint(cap.color, st.cap ?? 0xf8fbff);
    if (st.glow && st.cap && typeof st.cap === "string") {
      this.tint(cap.emissive, st.cap);
      cap.emissiveIntensity = st.glow;
    }
    const glow = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    this.tint(glow.emissive, st.glowColor ?? "glow");
    glow.emissiveIntensity = st.glow ?? 1;
    const halo = new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.tint(halo.color, st.glowColor ?? "glow");
    return { body, cap, glow, halo };
  }

  private obstacleMesh(o: Obstacle): THREE.Object3D {
    const r = this.r3!;
    const st = this.map.obstacles[o.kind];
    const M = r.obsMats[o.kind];
    const g = new THREE.Group();
    const w = o.w * S;
    const h = o.h * S;
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    const halo = (x: number, y: number, s: number) => {
      const sp = new THREE.Sprite(M.halo);
      sp.scale.set(s, s, 1);
      sp.position.set(x, y, 0.1);
      g.add(sp);
    };
    switch (st.shape) {
      case "boulder": {
        mesh(r.geo.rock, M.body, w / 2, h * 0.42).scale.set(w / 2, h * 0.85, 0.75);
        if (st.cap) mesh(r.geo.rock, M.cap, w * 0.48, h * 0.8).scale.set(w * 0.42, h * 0.32, 0.62);
        break;
      }
      case "pine": {
        mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 8), r.geo.trunk, w / 2, 0.25);
        for (let i = 0; i < 3; i++) {
          const tier = mesh(new THREE.ConeGeometry(w * (0.62 - i * 0.14), (h - 0.4) * 0.48, 9), M.body, w / 2, 0.5 + (h - 0.5) * (0.22 + i * 0.27));
          if (st.cap) mesh(new THREE.ConeGeometry(w * (0.3 - i * 0.06), (h - 0.4) * 0.16, 9), M.cap, w / 2, tier.position.y + (h - 0.4) * 0.17);
        }
        break;
      }
      case "slab":
        mesh(roundedBox(w, Math.max(0.16, h), 1.1, 0.05), M.body, w / 2, Math.max(0.08, h / 2));
        break;
      case "spire":
        mesh(new THREE.ConeGeometry(w * 0.4, h, 6), M.body, w * 0.5, h / 2);
        mesh(new THREE.ConeGeometry(w * 0.28, h * 0.62, 6), M.body, w * 0.18, h * 0.31, 0.15);
        mesh(new THREE.ConeGeometry(w * 0.24, h * 0.48, 6), M.body, w * 0.84, h * 0.24, -0.12);
        break;
      case "crystals": {
        const hh = Math.max(h, 0.7);
        const n = o.kind === "ice" ? 5 : 3;
        for (let i = 0; i < n; i++) {
          const k = i / (n - 1);
          const ch = hh * (i === Math.floor(n / 2) ? 1 : 0.6 + 0.2 * Math.sin(i * 3));
          const c = mesh(new THREE.OctahedronGeometry(1), M.body, w * (0.15 + k * 0.7), ch * 0.45);
          c.scale.set(Math.min(w / n, 0.35), ch * 0.55, 0.3);
          c.rotation.z = (k - 0.5) * 0.6;
        }
        halo(w / 2, hh * 0.5, hh * 2);
        break;
      }
      case "lantern": {
        mesh(new THREE.CylinderGeometry(w * 0.32, w * 0.38, h * 0.12, 8), M.body, w / 2, h * 0.06);
        mesh(new THREE.CylinderGeometry(w * 0.12, w * 0.14, h * 0.42, 8), M.body, w / 2, h * 0.33);
        mesh(new THREE.BoxGeometry(w * 0.48, h * 0.2, w * 0.48), M.glow, w / 2, h * 0.64);
        const roof = mesh(new THREE.ConeGeometry(w * 0.55, h * 0.2, 4), M.body, w / 2, h * 0.84);
        roof.rotation.y = Math.PI / 4;
        mesh(new THREE.SphereGeometry(w * 0.08, 8, 6), M.body, w / 2, h * 0.97);
        halo(w / 2, h * 0.64, 2.2);
        break;
      }
      case "lamp": {
        mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 8), M.body, w * 0.4, h / 2);
        mesh(new THREE.BoxGeometry(0.7, 0.07, 0.07), M.body, w * 0.4 + 0.32, h - 0.05);
        mesh(new THREE.BoxGeometry(0.34, 0.16, 0.3), M.glow, w * 0.4 + 0.62, h - 0.17);
        mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.12, 8), M.body, w * 0.4, 0.06);
        halo(w * 0.4 + 0.62, h - 0.3, 3);
        break;
      }
      case "cone": {
        mesh(new THREE.BoxGeometry(w * 0.85, 0.1, w * 0.85), new THREE.MeshStandardMaterial({ color: 0x1f2937 }), w / 2, 0.05);
        mesh(new THREE.ConeGeometry(w * 0.32, h, 16), M.body, w / 2, h / 2 + 0.05);
        mesh(new THREE.CylinderGeometry(w * 0.17, w * 0.22, h * 0.14, 16), M.cap, w / 2, h * 0.55);
        break;
      }
      case "fence": {
        const ph = Math.max(h, 0.5) + 0.35;
        for (const x of [0.1, 0.5, 0.9]) mesh(new THREE.BoxGeometry(0.12, ph, 0.12), M.body, w * x, ph / 2);
        mesh(new THREE.BoxGeometry(w, 0.1, 0.06), M.body, w / 2, ph * 0.75, 0.06);
        mesh(new THREE.BoxGeometry(w, 0.1, 0.06), M.body, w / 2, ph * 0.35, 0.06);
        break;
      }
      case "deadtree": {
        mesh(new THREE.CylinderGeometry(0.07, 0.2, h, 7), M.body, w / 2, h / 2);
        const br = (y: number, len: number, rz: number) => {
          const b = mesh(new THREE.CylinderGeometry(0.03, 0.07, len, 5), M.body, w / 2 + Math.sin(-rz) * len * 0.5, y + Math.cos(rz) * len * 0.5);
          b.rotation.z = rz;
        };
        br(h * 0.55, h * 0.4, 0.9);
        br(h * 0.7, h * 0.32, -0.8);
        br(h * 0.85, h * 0.22, 0.5);
        break;
      }
      case "mast": {
        mesh(new THREE.CylinderGeometry(0.05, 0.08, h, 6), M.body, w / 2, h / 2);
        const dish = mesh(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), M.body, w / 2, h * 0.62);
        dish.rotation.set(-0.6, 0, 0.7);
        mesh(new THREE.SphereGeometry(0.1, 8, 6), M.glow, w / 2, h + 0.05);
        mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), M.body, w / 2, 0.06);
        halo(w / 2, h + 0.05, 1.4);
        break;
      }
    }
    g.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    r.scene.add(g);
    return g;
  }

  // ── Frame ──────────────────────────────────────────────────────────────
  protected draw() {
    const r = this.r3;
    if (!r?.clock) return;
    const t = r.clock.getElapsedTime();
    const dt = Math.min(0.05, Math.max(0.001, t - this.lastT));
    this.lastT = t;
    const P = this.pal;
    for (const f of r.tints) f(P);
    const dist = this.state === "ready" ? this.idleDist : this.sim.dist;
    const d = dist * S;

    for (const m of r.aurora) m.uniforms.t.value = t;
    (r.stars.material as THREE.PointsMaterial).opacity = (0.75 + 0.15 * Math.sin(t * 1.7)) * P.stars;
    r.stars.visible = P.stars > 0.02;

    // Parallax scenery
    for (const sc of r.scrollers) {
      const x = sc.base - d * sc.parallax;
      sc.obj.position.x = ((((x - sc.lo) % sc.span) + sc.span) % sc.span) + sc.lo;
    }
    const dummy = new THREE.Object3D();
    const pl = r.props;
    for (let i = 0; i < pl.xs.length; i++) {
      const depth = THREE.MathUtils.mapLinear(pl.zs[i], -7, -55, 0.85, 0.3);
      let x = pl.xs[i] - d * depth;
      x = ((((x + 30) % pl.span) + pl.span) % pl.span) - 30;
      dummy.position.set(x, 0, pl.zs[i]);
      dummy.scale.set(...pl.sc[i]);
      dummy.rotation.y = this.map.props === "building" ? 0 : i;
      dummy.updateMatrix();
      for (const m of pl.meshes) m.setMatrixAt(i, dummy.matrix);
    }
    for (const m of pl.meshes) m.instanceMatrix.needsUpdate = true;
    const mo = r.mounds;
    for (let i = 0; i < mo.xs.length; i++) {
      let x = mo.xs[i] - d;
      x = ((((x + 10) % mo.span) + mo.span) % mo.span) - 10;
      dummy.position.set(x, -0.15, mo.zs[i]);
      dummy.scale.set(0.9 + (i % 3) * 0.3, 0.35, 0.7);
      dummy.rotation.y = 0;
      dummy.updateMatrix();
      mo.mesh.setMatrixAt(i, dummy.matrix);
    }
    mo.mesh.instanceMatrix.needsUpdate = true;

    // Weather: snow falls, petals sway, embers rise, dust floats
    const speed = this.state === "playing" ? this.sim.speed * S : 3;
    const kind = this.map.particles;
    const fall = kind === "ash" ? -0.7 : kind === "dust" ? 0.12 : kind === "petals" ? 0.8 : 1.4;
    const sway = kind === "petals" ? 0.02 : kind === "dust" ? 0.008 : 0.003;
    const pp = r.particles.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < (this.paused ? 0 : pp.count); i++) {
      let y = pp.getY(i) - (fall + (i % 5) * 0.2 * Math.sign(fall)) * dt;
      let x = pp.getX(i) - speed * (kind === "dust" ? 0.15 : 0.35) * dt + Math.sin(t * 1.5 + i) * sway;
      if (y < 0) y += 22;
      if (y > 22) y -= 22;
      if (x < -15) x += 60;
      pp.setXY(i, x, y);
    }
    pp.needsUpdate = true;

    // Obstacles and coins follow the sim
    const seen = new Set<THREE.Object3D>();
    if (this.state !== "ready") {
      for (const o of this.sim.obstacles) {
        let m = r.obstacleMeshes.get(o);
        if (!m) {
          m = this.obstacleMesh(o);
          r.obstacleMeshes.set(o, m);
          r.liveObstacles.add(m);
        }
        m.position.x = wx(o.x);
        seen.add(m);
      }
    }
    for (const m of r.liveObstacles) {
      if (!seen.has(m)) {
        r.scene.remove(m);
        r.liveObstacles.delete(m);
      }
    }
    const seenCoins = new Set<THREE.Mesh>();
    if (this.state !== "ready") {
      for (const it of this.sim.items) {
        if (it.taken) continue;
        let m = r.coinMeshes.get(it);
        if (!m) {
          const lofi = ++r.coinCount % 6 === 0;
          m = new THREE.Mesh(r.coinGeo, lofi ? r.lofiMats : r.suiMats);
          m.castShadow = true;
          if (lofi) m.scale.setScalar(1.25);
          const halo = new THREE.Sprite(lofi ? r.lofiGlow : r.suiGlow);
          halo.scale.set(2.4, 2.4, 1);
          m.add(halo);
          r.scene.add(m);
          r.coinMeshes.set(it, m);
          r.liveCoins.add(m);
        }
        m.position.set(wx(it.x), wy(it.y), 0);
        // Spin, but spend more time face-on than edge-on so the logo reads
        m.rotation.y = Math.sin(t * 2.2 + it.x * 0.02) * 1.1;
        seenCoins.add(m);
      }
    }
    for (const m of r.liveCoins) {
      if (!seenCoins.has(m)) {
        r.scene.remove(m);
        r.liveCoins.delete(m);
      }
    }

    // Riders
    this.pose(r.player, this.sim.y, this.sim.vy, this.squash, this.state === "over", t);
    if (this.ghost && this.state !== "ready") {
      r.ghostRig.group.visible = true;
      this.pose(r.ghostRig, this.ghost.y, this.ghost.vy, 0, this.ghost.dead, t);
      r.ghostRig.group.position.z = -1.4;
    } else r.ghostRig.group.visible = false;

    // Puffs from the base engine's particles
    const bp = r.puffs.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const b = this.bits[i];
      if (b) bp.setXYZ(i, wx(b.x), wy(b.y), (i % 7) * 0.12 - 0.4);
      else bp.setXYZ(i, 0, -50, 0);
    }
    bp.needsUpdate = true;

    // Camera eases up a little when the rider jumps high
    const lift = Math.max(0, wy(this.sim.y) - 3) * 0.3;
    r.camY += (lift - r.camY) * 0.06;
    const k = this.camK;
    r.camera.position.set(CAM.lx + (CAM.x - CAM.lx) * k, CAM.ly + (CAM.y - CAM.ly) * k + r.camY, CAM.z * k);
    r.camera.lookAt(CAM.lx, CAM.ly + r.camY * 0.7, 0);

    r.renderer.render(r.scene, r.camera);
  }

  private pose(rig: Rig, y: number, vy: number, squash: number, crashed: boolean, t: number) {
    const airborne = y < GROUND - R - 1;
    rig.group.position.set(0, wy(y), 0);
    rig.group.rotation.z = airborne ? THREE.MathUtils.clamp(-vy / 1800, -0.35, 0.35) : Math.sin(t * 12) * 0.015;
    const sq = squash * 1.6;
    rig.body.scale.set(1 + sq, 1 - sq, 1 + sq * 0.5);
    rig.head.rotation.z = crashed ? Math.sin(t * 8) * 0.4 : Math.sin(t * 3) * 0.06;
    rig.scarfTail.rotation.z = Math.sin(t * 14) * 0.25 + 0.1;
    rig.scarfTail.position.y = 0.3 + Math.sin(t * 14) * 0.04;
    rig.arm.rotation.z = airborne ? -2.4 : -1.0 + Math.sin(t * 10) * 0.08;
  }

  resize() {
    const r = this.r3;
    if (!r?.renderer) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    r.renderer.setSize(w, h, false);
    r.camera.aspect = w / h;
    r.camera.far = 700 * Math.max(1, this.camK);
    r.camera.updateProjectionMatrix();
    this.camK = Math.max(1, 1.45 / (w / h));
    this.scale = h / 300;
    this.W = w / this.scale;
  }

  destroy() {
    super.destroy();
    const r = this.r3;
    if (!r) return;
    r.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    r.renderer.dispose();
    r.renderer.forceContextLoss();
    this.r3 = undefined;
  }

  private rig(faceTex: THREE.Texture | null, ghost: boolean): Rig {
    const mats: THREE.Material[] = [];
    const mk = <T extends THREE.Material>(m: T) => (mats.push(m), m);
    const fur = ghost
      ? mk(new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.38, depthWrite: false }))
      : mk(new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.95 }));
    const sledMat = ghost ? fur : mk(new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.45, metalness: 0.1 }));
    const runnerMat = ghost ? fur : mk(new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.25, metalness: 0.85 }));
    const scarfMat = ghost ? fur : mk(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.6 }));

    const group = new THREE.Group();
    // Sled
    const sled = new THREE.Mesh(roundedBox(1.9, 0.16, 0.95, 0.06), sledMat);
    sled.position.y = -R * S + 0.12;
    group.add(sled);
    for (const z of [-0.36, 0.36]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.05, 0.06), runnerMat);
      runner.position.set(0, -R * S - 0.02, z);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 16, Math.PI), runnerMat);
      curl.position.set(1.0, -R * S + 0.13, z);
      curl.rotation.z = -Math.PI / 2;
      group.add(runner, curl);
    }

    // Body (a group so it can squash on landing)
    const body = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 18), fur);
    torso.scale.set(1, 0.85, 0.9);
    torso.position.y = -0.1;
    body.add(torso);
    const tuftGeo = new THREE.SphereGeometry(0.2, 10, 8);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const t = new THREE.Mesh(tuftGeo, fur);
      t.position.set(Math.cos(a) * 0.56, -0.18 + Math.sin(i * 1.7) * 0.08, Math.sin(a) * 0.5);
      body.add(t);
    }
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 4, 8), fur);
    arm.position.set(0.5, 0.02, 0.32);
    arm.rotation.z = -1.0;
    body.add(arm);

    // Head with fur ring and face disc
    const head = new THREE.Group();
    head.position.y = 0.72;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 18), fur);
    head.add(skull);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const t = new THREE.Mesh(tuftGeo, fur);
      t.scale.setScalar(0.8);
      t.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.05);
      head.add(t);
    }
    if (faceTex) {
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.44, 40), mk(new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.7 })));
      face.position.z = 0.47;
      head.add(face);
    } else if (!ghost) {
      const eyeMat = mk(new THREE.MeshStandardMaterial({ color: 0x0b1630, roughness: 0.4 }));
      for (const x of [-0.15, 0.15]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), eyeMat);
        e.position.set(x, 0.05, 0.47);
        head.add(e);
      }
    }
    body.add(head);

    // Scarf ring + tail
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 8, 24), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.32;
    body.add(scarf);
    const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.05), scarfMat);
    scarfTail.position.set(-0.7, 0.3, 0);
    body.add(scarfTail);

    group.add(body);
    group.scale.setScalar(1.2);
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !ghost) {
        o.castShadow = true;
      }
    });
    return { group, body, head, scarfTail, arm, mats };
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────
function radialTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function jitter(geo: THREE.BufferGeometry, amount: number) {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let off = seen.get(key);
    if (!off) {
      off = [(Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount * 0.6, (Math.random() - 0.5) * amount];
      seen.set(key, off);
    }
    p.setXYZ(i, p.getX(i) + off[0], p.getY(i) + off[1], p.getZ(i) + off[2]);
  }
  geo.computeVertexNormals();
}

/** A pine as one geometry (three stacked cones), for instancing. */
function mergePine() {
  const parts = [
    new THREE.ConeGeometry(0.9, 1.4, 7).translate(0, 1.0, 0),
    new THREE.ConeGeometry(0.72, 1.2, 7).translate(0, 1.7, 0),
    new THREE.ConeGeometry(0.5, 1.0, 7).translate(0, 2.35, 0),
  ].map((g) => g.toNonIndexed());
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array as Float32Array, o);
    o += g.attributes.position.count * 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function roundedBox(w: number, h: number, d: number, r: number) {
  const shape = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  const rr = Math.min(r, h / 2, w / 2);
  shape.moveTo(x + rr, y);
  shape.lineTo(x + w - rr, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + rr);
  shape.lineTo(x + w, y + h - rr);
  shape.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  shape.lineTo(x + rr, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - rr);
  shape.lineTo(x, y + rr);
  shape.quadraticCurveTo(x, y, x + rr, y);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -d / 2);
  return geo;
}

function mergeAll(geos: THREE.BufferGeometry[]) {
  const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
  g.computeVertexNormals();
  return g;
}

/** Lit-window grid used as an emissive map for buildings. */
function windowTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 124; y += 10) {
    for (let x = 4; x < 60; x += 10) {
      if (Math.random() < 0.55) {
        g.fillStyle = `rgba(255,255,255,${0.5 + Math.random() * 0.5})`;
        g.fillRect(x, y, 6, 6);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft cloud bands for the planet. */
function bandsTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 128; y++) {
    const v = 200 + 55 * Math.sin(y * 0.19) * Math.sin(y * 0.047 + 1);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, 256, 1);
  }
  g.fillStyle = "rgba(255,255,255,0.35)";
  for (let i = 0; i < 40; i++) {
    g.beginPath();
    g.ellipse(Math.random() * 256, Math.random() * 128, 10 + Math.random() * 30, 2 + Math.random() * 4, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
