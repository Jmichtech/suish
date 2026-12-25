/**
 * Lofi Run in 3D (three.js). Same game, same deterministic Sim and replays as the 2D engine:
 * only the picture changes. The world is a side-on snowy valley seen from a low 3/4 camera.
 *
 * Sim space is pixels (x to the right, y down, ground at GROUND); world space is metres-ish:
 * wx = (x - PLAYER_X) * S, wy = (GROUND - y) * S, the track runs along z = 0.
 */
import * as THREE from "three";
import { LofiRun, type GameCallbacks } from "./engine";
import { GROUND, PLAYER_X, R, type Obstacle } from "./sim";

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

export class LofiRun3D extends LofiRun {
  private r3?: {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    clock: THREE.Clock;
    player: Rig;
    ghostRig: Rig;
    obstacleMeshes: WeakMap<Obstacle, THREE.Object3D>;
    liveObstacles: Set<THREE.Object3D>;
    coinMeshes: WeakMap<object, THREE.Mesh>;
    liveCoins: Set<THREE.Mesh>;
    coinCount: number;
    coinGeo: THREE.CylinderGeometry;
    suiGlow: THREE.SpriteMaterial;
    lofiGlow: THREE.SpriteMaterial;
    suiMats: THREE.Material[];
    lofiMats: THREE.Material[];
    mountains: { mesh: THREE.Object3D; base: number }[];
    forest: { mesh: THREE.InstancedMesh; xs: number[]; zs: number[]; ss: number[]; parallax: number; span: number };
    mounds: { mesh: THREE.InstancedMesh; xs: number[]; zs: number[]; span: number };
    snow: THREE.Points;
    puffs: THREE.Points;
    aurora: THREE.ShaderMaterial[];
    stars: THREE.Points;
    rockGeo: THREE.IcosahedronGeometry;
    rockMat: THREE.Material;
    capMat: THREE.Material;
    treeMat: THREE.Material;
    trunkMat: THREE.Material;
    iceMat: THREE.Material;
    camY: number;
  };

  constructor(canvas: HTMLCanvasElement, cb: GameCallbacks) {
    super(canvas, cb, { external: true });
    this.build();
    this.resize();
  }

  // ── Scene ──────────────────────────────────────────────────────────────
  private build() {
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x2a4f86, 70, 340);

    const camera = new THREE.PerspectiveCamera(36, 4 / 3, 0.1, 600);
    camera.position.set(CAM.x, CAM.y, CAM.z);
    camera.lookAt(CAM.lx, CAM.ly, 0);

    // Sky dome: deep navy at the top fading to a moonlit blue horizon
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x040a1f) }, mid: { value: new THREE.Color(0x0f2a5e) }, low: { value: new THREE.Color(0x3f74b0) } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP; void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 c = mix(low, mid, smoothstep(0.0, 0.25, h)); c = mix(c, top, smoothstep(0.25, 0.8, h)); gl_FragColor = vec4(c, 1.0); }",
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat));

    // Stars
    const starPos: number[] = [];
    for (let i = 0; i < 900; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * 0.45 * Math.PI;
      const r = 380;
      starPos.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th));
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe0f2fe, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
    scene.add(stars);

    // Moon + glow
    const moon = new THREE.Mesh(new THREE.SphereGeometry(7, 32, 16), new THREE.MeshBasicMaterial({ color: 0xf3f9ff, fog: false }));
    moon.position.set(46, 52, -330);
    scene.add(moon);
    const glowTex = radialTexture("rgba(220,238,255,0.65)", "rgba(220,238,255,0)");
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(80, 80, 1);
    glow.position.copy(moon.position);
    scene.add(glow);

    // Aurora curtains
    const aurora: THREE.ShaderMaterial[] = [];
    const auroraColors: [number, number][] = [
      [0x2dd4bf, 0x38bdf8],
      [0x38bdf8, 0x818cf8],
    ];
    auroraColors.forEach(([a, b], i) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { t: { value: 0 }, ca: { value: new THREE.Color(a) }, cb: { value: new THREE.Color(b) }, seed: { value: i * 2.7 } },
        vertexShader:
          "uniform float t; uniform float seed; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; p.z += sin(p.x*0.025 + t*0.35 + seed)*14.0; p.y += sin(p.x*0.04 + t*0.5 + seed)*4.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }",
        fragmentShader:
          "uniform float t; uniform vec3 ca; uniform vec3 cb; uniform float seed; varying vec2 vUv; void main(){ float band = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y)); float rays = 0.55 + 0.45*sin(vUv.x*80.0 + t*1.3 + seed) * sin(vUv.x*23.0 - t*0.7); vec3 c = mix(ca, cb, vUv.x); gl_FragColor = vec4(c, band * rays * 0.55); }",
      });
      aurora.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(520, 70, 120, 1), mat);
      m.position.set(0, 46 + i * 9, -320 - i * 25);
      scene.add(m);
    });

    // Lights: cool moonlight with soft shadows, sky/snow bounce
    scene.add(new THREE.HemisphereLight(0xa8d0ff, 0xffffff, 1.35));
    const moonLight = new THREE.DirectionalLight(0xdbeafe, 1.6);
    moonLight.position.set(-14, 22, 16);
    moonLight.target.position.set(8, 0, 0);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(1024, 1024);
    Object.assign(moonLight.shadow.camera, { left: -8, right: 26, top: 12, bottom: -6, near: 1, far: 70 });
    moonLight.shadow.bias = -0.0005;
    scene.add(moonLight, moonLight.target);
    const rim = new THREE.PointLight(0x7dd3fc, 12, 18, 2);
    rim.position.set(-2, 3, 4);
    scene.add(rim);

    // Snow ground with gentle drifts
    const groundGeo = new THREE.PlaneGeometry(420, 240, 140, 80);
    const gp = groundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i);
      const y = gp.getY(i);
      // The plane is rotated flat and shifted back 60: world z = -y - 60. Keep the track flat.
      const off = Math.abs(-y - 60);
      const amp = THREE.MathUtils.clamp((off - 5) / 30, 0, 1);
      gp.setZ(i, amp * (Math.sin(x * 0.18) * 0.35 + Math.sin(y * 0.3 + x * 0.05) * 0.4 + Math.sin(x * 0.04 - y * 0.08) * 1.2 + 0.6));
    }
    groundGeo.computeVertexNormals();
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ color: 0xf4f9ff, roughness: 0.92, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(60, 0, -60);
    ground.receiveShadow = true;
    scene.add(ground);
    // A packed-snow track the rider follows
    const track = new THREE.Mesh(new THREE.PlaneGeometry(420, 2.4), new THREE.MeshStandardMaterial({ color: 0xdcebf8, roughness: 0.75 }));
    track.rotation.x = -Math.PI / 2;
    track.position.set(60, 0.01, 0);
    track.receiveShadow = true;
    scene.add(track);

    // Mountains: faceted peaks with snow caps, far back, slow parallax
    const mountains: { mesh: THREE.Object3D; base: number }[] = [];
    const rockMtn = new THREE.MeshStandardMaterial({ color: 0x35598a, roughness: 1, flatShading: true });
    const snowMtn = new THREE.MeshStandardMaterial({ color: 0xf2f8ff, roughness: 0.85, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const h = 42 + Math.random() * 46;
      const r = h * (0.75 + Math.random() * 0.35);
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7, 3), rockMtn);
      jitter(body.geometry as THREE.BufferGeometry, 2.2);
      body.position.y = h / 2 - 2;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.36, h * 0.36, 7, 1), snowMtn);
      cap.position.y = h - h * 0.18 - 2;
      g.add(body, cap);
      const base = i * 44 - 160;
      g.position.set(base, 0, -210 - (i % 3) * 34);
      g.rotation.y = Math.random() * Math.PI;
      scene.add(g);
      mountains.push({ mesh: g, base });
    }

    // Pine forest: instanced, two depth rows scrolling at their own speed
    const pineGeo = mergePine();
    const forestCount = 110;
    const forestMat = new THREE.MeshStandardMaterial({ color: 0x1c5a4a, roughness: 0.9, flatShading: true });
    const forestMesh = new THREE.InstancedMesh(pineGeo, forestMat, forestCount);
    forestMesh.castShadow = false;
    const fxs: number[] = [],
      fzs: number[] = [],
      fss: number[] = [];
    for (let i = 0; i < forestCount; i++) {
      fxs.push(Math.random() * 120 - 30);
      fzs.push(-7 - Math.random() * 38);
      fss.push(0.9 + Math.random() * 1.6);
    }
    scene.add(forestMesh);

    // Little snow mounds near the track for speed feeling
    const moundCount = 30;
    const moundMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), moundCount);
    moundMesh.receiveShadow = true;
    const mxs: number[] = [],
      mzs: number[] = [];
    for (let i = 0; i < moundCount; i++) {
      mxs.push(Math.random() * 60 - 10);
      mzs.push(Math.random() < 0.5 ? 2.2 + Math.random() * 3 : -2.2 - Math.random() * 3);
    }
    scene.add(moundMesh);

    // Falling snow
    const snowCount = 900;
    const sp = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      sp[i * 3] = Math.random() * 60 - 15;
      sp[i * 3 + 1] = Math.random() * 22;
      sp[i * 3 + 2] = Math.random() * 30 - 22;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    const flakeTex = radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.16, map: flakeTex, transparent: true, depthWrite: false, opacity: 0.9 }));
    scene.add(snow);

    // Jump/land puffs (driven by the base engine's particles)
    const puffGeo = new THREE.BufferGeometry();
    puffGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(240 * 3), 3));
    const puffs = new THREE.Points(puffGeo, new THREE.PointsMaterial({ size: 0.28, map: flakeTex, transparent: true, depthWrite: false }));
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

    // Obstacle materials
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    jitter(rockGeo, 0.18);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f86a3, roughness: 0.85, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.8, flatShading: true });
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1f6b52, roughness: 0.85, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3a26, roughness: 0.9 });
    const iceMat = new THREE.MeshPhysicalMaterial({ color: 0xa9e2ff, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.85, clearcoat: 1, clearcoatRoughness: 0.1 });

    const player = this.rig(faceTex, false);
    const ghostRig = this.rig(null, true);
    ghostRig.group.visible = false;
    scene.add(player.group, ghostRig.group);

    this.r3 = {
      renderer,
      scene,
      camera,
      clock: new THREE.Clock(),
      player,
      ghostRig,
      obstacleMeshes: new WeakMap(),
      liveObstacles: new Set(),
      coinMeshes: new WeakMap(),
      liveCoins: new Set(),
      coinCount: 0,
      coinGeo,
      suiGlow: new THREE.SpriteMaterial({ map: radialTexture("rgba(77,162,255,0.55)", "rgba(77,162,255,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      lofiGlow: new THREE.SpriteMaterial({ map: radialTexture("rgba(255,200,60,0.6)", "rgba(255,200,60,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      suiMats: [suiRim, suiFace, suiFace],
      lofiMats: [lofiRim, lofiFace, lofiFace],
      mountains,
      forest: { mesh: forestMesh, xs: fxs, zs: fzs, ss: fss, parallax: 0.55, span: 120 },
      mounds: { mesh: moundMesh, xs: mxs, zs: mzs, span: 60 },
      snow,
      puffs,
      aurora,
      stars,
      rockGeo,
      rockMat,
      capMat,
      treeMat,
      trunkMat,
      iceMat,
      camY: 0,
    };
  }

  /** The yeti rider: fluffy body, Lofi's face on the head, scarf, on a red sled with gold runners. */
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

  private obstacleMesh(o: Obstacle): THREE.Object3D {
    const r = this.r3!;
    const g = new THREE.Group();
    const w = o.w * S;
    const h = o.h * S;
    if (o.kind === "rock") {
      const rock = new THREE.Mesh(r.rockGeo, r.rockMat);
      rock.scale.set(w / 2, h * 0.85, 0.75);
      rock.position.set(w / 2, h * 0.42, 0);
      const cap = new THREE.Mesh(r.rockGeo, r.capMat);
      cap.scale.set(w * 0.42, h * 0.32, 0.62);
      cap.position.set(w * 0.48, h * 0.8, 0);
      g.add(rock, cap);
    } else if (o.kind === "tree") {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 8), r.trunkMat);
      trunk.position.set(w / 2, 0.25, 0);
      g.add(trunk);
      for (let i = 0; i < 3; i++) {
        const tier = new THREE.Mesh(new THREE.ConeGeometry(w * (0.62 - i * 0.14), (h - 0.4) * 0.48, 9), r.treeMat);
        tier.position.set(w / 2, 0.5 + (h - 0.5) * (0.22 + i * 0.27), 0);
        const snowcap = new THREE.Mesh(new THREE.ConeGeometry(w * (0.3 - i * 0.06), (h - 0.4) * 0.16, 9), r.capMat);
        snowcap.position.set(w / 2, tier.position.y + (h - 0.4) * 0.17, 0);
        g.add(tier, snowcap);
      }
    } else {
      const ice = new THREE.Mesh(roundedBox(w, Math.max(0.16, h), 1.1, 0.05), r.iceMat);
      ice.position.set(w / 2, Math.max(0.08, h / 2), 0);
      g.add(ice);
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
    if (!r) return;
    const t = r.clock.getElapsedTime();
    const dist = this.state === "ready" ? this.idleDist : this.sim.dist;
    const d = dist * S;

    for (const m of r.aurora) m.uniforms.t.value = t;
    (r.stars.material as THREE.PointsMaterial).opacity = 0.75 + 0.15 * Math.sin(t * 1.7);

    // Parallax scenery
    for (const m of r.mountains) {
      const span = 14 * 44;
      let x = m.base - d * 0.08;
      x = ((((x + 180) % span) + span) % span) - 180;
      m.mesh.position.x = x;
    }
    const dummy = new THREE.Object3D();
    const f = r.forest;
    for (let i = 0; i < f.xs.length; i++) {
      const depth = THREE.MathUtils.mapLinear(f.zs[i], -7, -45, 0.85, 0.35);
      let x = f.xs[i] - d * depth;
      x = ((((x + 30) % f.span) + f.span) % f.span) - 30;
      dummy.position.set(x, 0, f.zs[i]);
      dummy.scale.setScalar(f.ss[i]);
      dummy.rotation.y = i;
      dummy.updateMatrix();
      f.mesh.setMatrixAt(i, dummy.matrix);
    }
    f.mesh.instanceMatrix.needsUpdate = true;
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

    // Falling snow drifts with the run
    const speed = this.state === "playing" ? this.sim.speed * S : 3;
    const sp = r.snow.geometry.attributes.position as THREE.BufferAttribute;
    const dt = 1 / 60;
    for (let i = 0; i < sp.count; i++) {
      let y = sp.getY(i) - (1.2 + (i % 5) * 0.25) * dt;
      let x = sp.getX(i) - speed * 0.35 * dt + Math.sin(t + i) * 0.003;
      if (y < 0) y += 22;
      if (x < -15) x += 60;
      sp.setXY(i, x, y);
    }
    sp.needsUpdate = true;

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
        const a = t * 2.2 + it.x * 0.02;
        m.rotation.y = Math.sin(a) * 1.1;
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
      r.ghostRig.group.position.z = -1.4;
      this.pose(r.ghostRig, this.ghost.y, this.ghost.vy, 0, this.ghost.dead, t);
      r.ghostRig.group.position.z = -1.4;
    } else r.ghostRig.group.visible = false;

    // Puffs from the base engine's particles
    const pp = r.puffs.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const b = this.bits[i];
      if (b) pp.setXYZ(i, wx(b.x), wy(b.y), (i % 7) * 0.12 - 0.4);
      else pp.setXYZ(i, 0, -50, 0);
    }
    pp.needsUpdate = true;

    // Camera eases up a little when the rider jumps high
    const lift = Math.max(0, wy(this.sim.y) - 3) * 0.3;
    r.camY += (lift - r.camY) * 0.06;
    r.camera.position.set(CAM.x, CAM.y + r.camY, CAM.z);
    r.camera.lookAt(CAM.lx, CAM.ly + r.camY * 0.7, 0);
    if (this.flash > 0) r.renderer.toneMappingExposure = 1.05 + this.flash * 1.5;
    else r.renderer.toneMappingExposure = 1.05;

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
    if (!r) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    r.renderer.setSize(w, h, false);
    r.camera.aspect = w / h;
    r.camera.updateProjectionMatrix();
    // Keep the base engine's width (used for snow/idle) in sync.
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
    this.r3 = undefined;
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
