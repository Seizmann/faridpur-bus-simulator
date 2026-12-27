import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { route, stops, startStopIndex, endStopIndex } from "@fbs/game-data";
import { buildBus, BUS } from "./bus";
import { BusAudio } from "./audio";
import { daylightAt, dhakaClock, toBnDigits } from "./daylight";

/**
 * Phase 1c scene: the real Faridpur route (Phase 1b) plus a drivable bus.
 * 1 unit = 1 metre. Easy-mode driving, cockpit/external cameras (C),
 * overview (M), and lighting from the real Asia/Dhaka clock.
 *
 * URL params (testing/preview): ?time=HH:MM overrides the clock,
 * ?autodrive=1 lets the bus drive the route itself, ?camera=cockpit,
 * ?stop=1..8 spawns at a stop, ?view=overview.
 */

const ROAD_WIDTH = 10;
const SHOULDER_WIDTH = 13.5;
const MAX_SPEED = 22.2; // m/s = 80 km/h
const MAX_REVERSE = -4.2;

export type CameraMode = "chase" | "cockpit" | "overview" | "front";

export interface HudState {
  speedKmh: number;
  gear: "D" | "N" | "R";
  doorOpen: boolean;
  cameraMode: CameraMode;
  nextStopName: string;
  nextStopDistanceM: number;
  progress01: number;
  clockLabel: string;
  daypart: string;
  isNight: boolean;
  muted: boolean;
  autodrive: boolean;
  offroad: boolean;
}

export interface SceneCallbacks {
  onHud: (hud: HudState) => void;
  onFps: (fps: number) => void;
}

export interface GameScene {
  dispose: () => void;
  goToStop: (index: number) => void;
  goOverview: () => void;
  toggleCamera: () => void;
  toggleMute: () => void;
}

// --- projection -----------------------------------------------------------
const lats = route.geometry.map((p) => p[0]);
const lons = route.geometry.map((p) => p[1]);
const originLat = (Math.min(...lats) + Math.max(...lats)) / 2;
const originLon = (Math.min(...lons) + Math.max(...lons)) / 2;
const METERS_PER_DEG_LAT = 111_320;
const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos((originLat * Math.PI) / 180);

function project(lat: number, lon: number): THREE.Vector3 {
  return new THREE.Vector3(
    (lon - originLon) * metersPerDegLon,
    0,
    -(lat - originLat) * METERS_PER_DEG_LAT,
  );
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- textures -------------------------------------------------------------
function roadTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#33373b";
  g.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(7);
  for (let i = 0; i < 2600; i++) {
    const v = 42 + Math.floor(rnd() * 26);
    g.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  g.fillStyle = "#e8e6da";
  g.fillRect(10, 0, 6, 256);
  g.fillRect(240, 0, 6, 256);
  g.fillStyle = "#f2b705";
  g.fillRect(124, 18, 8, 110);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function signTexture(order: number, nameBn: string, tag: string | null): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 384;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b6e4f";
  g.fillRect(0, 0, 1024, 384);
  g.strokeStyle = "#f2b705";
  g.lineWidth = 14;
  g.strokeRect(14, 14, 996, 356);
  g.fillStyle = "#f2b705";
  g.beginPath();
  g.arc(118, 192, 78, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#102a24";
  g.font = "800 96px Inter, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(order), 118, 198);
  g.fillStyle = "#fffbf0";
  let size = 118;
  g.font = `800 ${size}px "Noto Sans Bengali", sans-serif`;
  while (g.measureText(nameBn).width > 760 && size > 48) {
    size -= 6;
    g.font = `800 ${size}px "Noto Sans Bengali", sans-serif`;
  }
  g.textAlign = "left";
  g.fillText(nameBn, 228, tag ? 158 : 196);
  if (tag) {
    g.fillStyle = "#f2b705";
    g.font = `700 64px "Noto Sans Bengali", sans-serif`;
    g.fillText(tag, 232, 282);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Building facade: pale walls, window grid. Reused as emissiveMap so the
 * windows glow warm at night. */
function buildingTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4efe2";
  g.fillRect(0, 0, 256, 256);
  const ec = document.createElement("canvas");
  ec.width = 256;
  ec.height = 256;
  const eg = ec.getContext("2d")!;
  eg.fillStyle = "#000000";
  eg.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(99);
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 5; col++) {
      const lit = rnd() < 0.45;
      g.fillStyle = lit ? "#ffd98a" : "#5d6d72";
      g.fillRect(22 + col * 46, 20 + row * 40, 28, 24);
      g.strokeStyle = "rgba(16,42,36,0.35)";
      g.strokeRect(22 + col * 46, 20 + row * 40, 28, 24);
      if (lit) {
        eg.fillStyle = "#ffca7a";
        eg.fillRect(22 + col * 46, 20 + row * 40, 28, 24);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

function ribbon(curve: THREE.CatmullRomCurve3, width: number, y: number, uvScale: number) {
  const length = curve.getLength();
  const segments = Math.max(200, Math.floor(length / 8));
  const points = curve.getSpacedPoints(segments);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tangent = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    curve.getTangentAt(i / segments, tangent);
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const left = p.clone().addScaledVector(side, width / 2);
    const right = p.clone().addScaledVector(side, -width / 2);
    positions.push(left.x, y, left.z, right.x, y, right.z);
    const v = (i / segments) * length * uvScale;
    uvs.push(0, v, 1, v);
    if (i < points.length - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface Collider {
  x: number;
  z: number;
  r: number;
}

export async function createScene(
  container: HTMLElement,
  callbacks: SceneCallbacks,
): Promise<GameScene> {
  await document.fonts.load('800 100px "Noto Sans Bengali"').catch(() => undefined);
  const params = new URLSearchParams(window.location.search);
  const timeOverride = params.get("time");
  const autodrive = params.get("autodrive") === "1";

  const lowFx = params.get("lowfx") === "1";
  const renderer = new THREE.WebGLRenderer({ antialias: !lowFx });
  renderer.setPixelRatio(lowFx ? 1 : Math.min(window.devicePixelRatio, 1.75));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = !lowFx;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0xcfe0e4, 500, 7000);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(
    58,
    container.clientWidth / container.clientHeight,
    0.1,
    30000,
  );

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.maxDistance = 9000;
  controls.enabled = false;

  // sky dome (gradient shader, colours driven by Bangladesh time)
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x6fb3dd) },
    bottomColor: { value: new THREE.Color(0xdceef5) },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(12500, 28, 14),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor; varying vec3 vPos;
        void main(){ float h = clamp(normalize(vPos).y * 1.6 + 0.12, 0.0, 1.0);
        gl_FragColor = vec4(mix(bottomColor, topColor, pow(h, 0.75)), 1.0); }`,
    }),
  );
  scene.add(sky);

  // stars, faded in at night
  const starGeo = new THREE.BufferGeometry();
  {
    const rndStars = mulberry32(4242);
    const pos: number[] = [];
    for (let i = 0; i < 1100; i++) {
      const theta = rndStars() * Math.PI * 2;
      const y = 0.12 + rndStars() * 0.88;
      const r = Math.sqrt(1 - y * y) * 11800;
      pos.push(Math.cos(theta) * r, y * 11800, Math.sin(theta) * r);
    }
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  }
  const starMat = new THREE.PointsMaterial({
    color: 0xdce8ff,
    size: 2.2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  const hemi = new THREE.HemisphereLight(0xdff2ff, 0x5c6b52, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -190;
  sun.shadow.camera.right = 190;
  sun.shadow.camera.top = 190;
  sun.shadow.camera.bottom = -190;
  sun.shadow.camera.far = 2600;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  scene.add(sun.target);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(16000, 16000),
    new THREE.MeshStandardMaterial({ color: 0x7d8f6a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.25;
  ground.receiveShadow = true;
  scene.add(ground);

  // --- route curve, samples, road -----------------------------------------
  const routePoints = route.geometry.map(([lat, lon]) => project(lat, lon));
  const curve = new THREE.CatmullRomCurve3(routePoints, false, "catmullrom", 0.1);
  const routeLength = curve.getLength();

  const SAMPLES = 2600;
  const samplePoints = curve.getSpacedPoints(SAMPLES);
  const sampleArc: number[] = [];
  {
    let acc = 0;
    for (let i = 0; i < samplePoints.length; i++) {
      if (i > 0) acc += samplePoints[i].distanceTo(samplePoints[i - 1]);
      sampleArc.push(acc);
    }
  }
  const sampleTangent = (i: number) => {
    const a = samplePoints[Math.max(0, i - 1)];
    const b = samplePoints[Math.min(samplePoints.length - 1, i + 1)];
    return b.clone().sub(a).setY(0).normalize();
  };
  function nearestSample(pos: THREE.Vector3, hint: number | null) {
    let best = 0;
    let bestDist = Infinity;
    const from = hint === null ? 0 : Math.max(0, hint - 220);
    const to = hint === null ? samplePoints.length - 1 : Math.min(samplePoints.length - 1, hint + 220);
    for (let i = from; i <= to; i++) {
      const d = samplePoints[i].distanceToSquared(pos);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return { index: best, distance: Math.sqrt(bestDist), arc: sampleArc[best] };
  }
  function sampleAtArc(arc: number) {
    const clamped = THREE.MathUtils.clamp(arc, 0, routeLength);
    let lo = 0;
    let hi = sampleArc.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sampleArc[mid] < clamped) lo = mid + 1;
      else hi = mid;
    }
    return { point: samplePoints[lo], index: lo, tangent: sampleTangent(lo) };
  }

  const shoulder = new THREE.Mesh(
    ribbon(curve, SHOULDER_WIDTH, 0.0, 1 / 12),
    new THREE.MeshStandardMaterial({ color: 0x8a7f68, roughness: 1, side: THREE.DoubleSide }),
  );
  shoulder.receiveShadow = true;
  scene.add(shoulder);
  const road = new THREE.Mesh(
    ribbon(curve, ROAD_WIDTH, 0.06, 1 / 12),
    new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.94, side: THREE.DoubleSide }),
  );
  road.receiveShadow = true;
  scene.add(road);

  const routeHighlight = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 700, 7, 6, false),
    new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.9 }),
  );
  routeHighlight.position.y = 3;
  routeHighlight.visible = false;
  scene.add(routeHighlight);

  // --- colliders (spatial grid) --------------------------------------------
  const colliders: Collider[] = [];
  const grid = new Map<string, Collider[]>();
  const CELL = 50;
  function addCollider(x: number, z: number, r: number) {
    const c = { x, z, r };
    colliders.push(c);
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const list = grid.get(key);
    if (list) list.push(c);
    else grid.set(key, [c]);
  }
  function collidersNear(x: number, z: number): Collider[] {
    const out: Collider[] = [];
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = grid.get(`${cx + i},${cz + j}`);
        if (list) out.push(...list);
      }
    }
    return out;
  }

  // --- stops: shelter + Bangla sign board + lamp ---------------------------
  const stopAnchors: { point: THREE.Vector3; tangent: THREE.Vector3; arc: number }[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3a34, roughness: 0.6, metalness: 0.4 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x0b6e4f, roughness: 0.7 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x8a6b45, roughness: 0.9 });
  const stopLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff2cf,
    emissive: 0xffd98a,
    emissiveIntensity: 0.05,
  });

  stops.forEach((stop, i) => {
    const near = nearestSample(project(stop.lat, stop.lon), null);
    const point = samplePoints[near.index];
    const tangent = sampleTangent(near.index);
    stopAnchors.push({ point, tangent, arc: near.arc });
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const base = point.clone().addScaledVector(side, ROAD_WIDTH / 2 + 3.2);
    const group = new THREE.Group();
    group.position.copy(base);
    group.rotation.y = Math.atan2(tangent.x, tangent.z) + Math.PI / 2;

    const isStart = i === startStopIndex;
    const isEnd = i === endStopIndex;
    const tag = isStart ? "যাত্রা শুরু" : isEnd ? "শেষ স্টপ" : null;
    const boardW = isStart || isEnd ? 7.2 : 6;
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(boardW, boardW * 0.375, 0.18),
      [
        poleMat, poleMat, poleMat, poleMat,
        new THREE.MeshStandardMaterial({ map: signTexture(stop.order, stop.nameBn, tag), roughness: 0.55 }),
        poleMat,
      ],
    );
    board.position.set(0, 3.6, 0);
    board.castShadow = true;
    group.add(board);
    for (const dx of [-boardW / 2 + 0.4, boardW / 2 - 0.4]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.6, 8), poleMat);
      pole.position.set(dx, 1.8, 0);
      pole.castShadow = true;
      group.add(pole);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.16, 2.6), roofMat);
    roof.position.set(0, 2.9, -2.1);
    roof.castShadow = true;
    group.add(roof);
    for (const dx of [-3, 3]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8), poleMat);
      leg.position.set(dx, 1.45, -3.1);
      group.add(leg);
    }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.14, 0.7), benchMat);
    bench.position.set(0, 0.55, -2.7);
    bench.castShadow = true;
    group.add(bench);
    // street lamp beside the shelter (emissive glow at night)
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5.2, 8), poleMat);
    lampPole.position.set(boardW / 2 + 1.6, 2.6, 1.4);
    group.add(lampPole);
    const lampBall = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), stopLampMat);
    lampBall.position.set(boardW / 2 + 1.6, 5.3, 1.4);
    group.add(lampBall);
    if (isStart || isEnd) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.6, 3.3, 40),
        new THREE.MeshBasicMaterial({ color: 0xf2b705, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.12, -(ROAD_WIDTH / 2 + 3.2) + ROAD_WIDTH / 4);
      group.add(ring);
    }
    scene.add(group);
    addCollider(base.x, base.z, 2.4);
  });

  // --- context: instanced buildings + trees --------------------------------
  const rnd = mulberry32(20261227);
  const scatterPoint = (minOff: number, maxOff: number) => {
    const t = rnd();
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const side = new THREE.Vector3(-tan.z, 0, tan.x);
    const off = (minOff + rnd() * (maxOff - minOff)) * (rnd() < 0.5 ? -1 : 1);
    return p.addScaledVector(side, off);
  };

  const buildingCount = 650;
  const buildingTex = buildingTextures();
  const buildingMat = new THREE.MeshStandardMaterial({
    map: buildingTex.map,
    emissiveMap: buildingTex.emissiveMap,
    emissive: new THREE.Color(0xffc978),
    emissiveIntensity: 0,
    roughness: 0.95,
  });
  const buildings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    buildingMat,
    buildingCount,
  );
  const palette = [0xd8cfc0, 0xc9b8a3, 0xb7c0b4, 0xe3dccb, 0xaebfae, 0xcbb59a, 0x9fb4a8].map(
    (c) => new THREE.Color(c),
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < buildingCount; i++) {
    let p = scatterPoint(48, 300);
    for (let tries = 0; tries < 8 && stopAnchors.some((a) => a.point.distanceTo(p) < 70); tries++) {
      p = scatterPoint(48, 300);
    }
    const w = 8 + rnd() * 16;
    const d = 8 + rnd() * 16;
    const h = 5 + Math.pow(rnd(), 1.6) * 26;
    e.set(0, rnd() * Math.PI, 0);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(p.x, h / 2, p.z), q, new THREE.Vector3(w, h, d));
    buildings.setMatrixAt(i, m);
    buildings.setColorAt(i, palette[Math.floor(rnd() * palette.length)]);
    addCollider(p.x, p.z, Math.max(w, d) * 0.44);
  }
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  scene.add(buildings);

  const treeCount = 1400;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 1 }),
    treeCount,
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    treeCount,
  );
  const greens = [0x3f6b35, 0x4d7a3a, 0x35602f, 0x5b8a42].map((c) => new THREE.Color(c));
  for (let i = 0; i < treeCount; i++) {
    let p = scatterPoint(15, 200);
    for (let tries = 0; tries < 8 && stopAnchors.some((a) => a.point.distanceTo(p) < 30); tries++) {
      p = scatterPoint(15, 200);
    }
    const s = 1.3 + rnd() * 1.7;
    m.compose(new THREE.Vector3(p.x, 1.2, p.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    trunks.setMatrixAt(i, m);
    m.compose(
      new THREE.Vector3(p.x, 2.4 + s * 0.8, p.z),
      new THREE.Quaternion(),
      new THREE.Vector3(s, s * 1.15, s),
    );
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, greens[Math.floor(rnd() * greens.length)]);
    addCollider(p.x, p.z, 0.55);
  }
  crowns.castShadow = true;
  scene.add(trunks, crowns);

  // --- bus + driving state --------------------------------------------------
  const bus = buildBus();
  scene.add(bus.group);
  const audio = new BusAudio();

  const state = {
    pos: new THREE.Vector3(),
    yaw: 0,
    speed: 0, // m/s, signed
    steer: 0, // radians at the front wheels
    doorOpen01: 0,
    doorTarget: 0,
    sampleIndex: 0,
    arc: 0,
    roadDistance: 0,
    distanceTravelled: 0,
    topSpeedKmh: 0,
    collisions: 0,
    cameraMode: "chase" as CameraMode,
    dwellUntil: 0,
    autodriveStop: startStopIndex + 1,
    finished: false,
  };

  function placeAtStop(index: number) {
    const anchor = stopAnchors[index];
    // Heading from the road ~110 m ahead, not the local tangent: the
    // geometry loops through the bus terminal, so the tangent at the
    // exact stop point faces back along the loop.
    const ahead = sampleAtArc(Math.min(anchor.arc + 110, routeLength)).point;
    const behind = sampleAtArc(Math.max(anchor.arc - 110, 0)).point;
    const heading =
      index === endStopIndex
        ? anchor.point.clone().sub(behind)
        : ahead.clone().sub(anchor.point);
    heading.setY(0).normalize();
    const left = new THREE.Vector3(heading.z, 0, -heading.x);
    state.pos.copy(anchor.point).addScaledVector(left, 2.1);
    state.yaw = Math.atan2(heading.x, heading.z);
    state.speed = 0;
    state.steer = 0;
    state.doorTarget = 0;
    state.doorOpen01 = 0;
    state.finished = false;
    state.autodriveStop = Math.min(index + 1, stops.length - 1);
    const near = nearestSample(state.pos, null);
    state.sampleIndex = near.index;
    state.arc = near.arc;
    snapChaseCamera();
  }

  const keys = new Set<string>();
  const onKeyDown = (ev: KeyboardEvent) => {
    audio.unlock();
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(ev.code)) {
      ev.preventDefault();
    }
    if (ev.repeat) return;
    keys.add(ev.code);
    if (ev.code === "KeyC") toggleCamera();
    else if (ev.code === "KeyM" || ev.code === "Digit0") goOverview();
    else if (ev.code === "KeyE") toggleDoor();
    else if (ev.code === "KeyH") audio.horn();
    else if (ev.code === "KeyN") toggleMute();
    else if (ev.code === "KeyR") resetToNearestStop();
    else if (/^Digit[1-8]$/.test(ev.code)) placeAtStop(Number(ev.code.slice(5)) - 1);
  };
  const onKeyUp = (ev: KeyboardEvent) => keys.delete(ev.code);
  const onPointerDown = () => audio.unlock();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  renderer.domElement.addEventListener("pointerdown", onPointerDown);

  function toggleDoor() {
    if (Math.abs(state.speed) > 0.5) return;
    state.doorTarget = state.doorTarget > 0.5 ? 0 : 1;
    audio.doorHiss();
  }
  function toggleMute() {
    audio.unlock();
    audio.setMuted(!audio.muted);
    pushHud(true);
  }
  function resetToNearestStop() {
    let best = 0;
    let bestDist = Infinity;
    stopAnchors.forEach((a, i) => {
      const d = Math.abs(a.arc - state.arc);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    placeAtStop(best);
  }
  function toggleCamera() {
    state.cameraMode = state.cameraMode === "cockpit" ? "chase" : "cockpit";
    routeHighlight.visible = false;
    controls.enabled = false;
    if (state.cameraMode === "chase") snapChaseCamera();
    pushHud(true);
  }
  function goOverview() {
    state.cameraMode = "overview";
    routeHighlight.visible = true;
    controls.enabled = true;
    const bounds = new THREE.Box3().setFromPoints(routePoints);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const dist = Math.max(size.x, size.z) * 0.78;
    camera.position.set(center.x, dist * 0.92, center.z + dist * 0.5);
    controls.target.copy(center);
    controls.update();
    pushHud(true);
  }
  function snapChaseCamera() {
    const fwd = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    camera.position
      .copy(state.pos)
      .addScaledVector(fwd, -17)
      .add(new THREE.Vector3(0, 6.8, 0));
    camera.lookAt(state.pos.clone().addScaledVector(fwd, 12).add(new THREE.Vector3(0, 1.6, 0)));
  }

  // --- physics --------------------------------------------------------------
  const angleWrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  function stepPhysics(dt: number, now: number) {
    const speedAbs = Math.abs(state.speed);
    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let handbrake = false;

    if (autodrive) {
      const auto = autodriveInput(now);
      throttle = auto.throttle;
      brake = auto.brake;
      steerInput = auto.steer;
    } else {
      if (keys.has("KeyW") || keys.has("ArrowUp")) throttle = 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) brake = 1;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) steerInput += 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) steerInput -= 1;
      handbrake = keys.has("Space");
    }

    // door must be closed to move off
    if (state.doorOpen01 > 0.05) throttle = 0;

    // steering: speed-sensitive lock, self-centring
    const maxSteer = THREE.MathUtils.lerp(0.52, 0.13, Math.min(speedAbs / MAX_SPEED, 1));
    const steerTarget = steerInput * maxSteer;
    const steerRate = steerInput !== 0 ? 2.6 : 3.4;
    state.steer += THREE.MathUtils.clamp(steerTarget - state.steer, -steerRate * dt, steerRate * dt);

    // longitudinal
    let accel = 0;
    if (throttle > 0) {
      accel += throttle * 2.35 * Math.max(0, 1 - state.speed / MAX_SPEED);
      if (state.speed < 0) accel += 3.2; // braking out of reverse
    }
    if (brake > 0) {
      if (state.speed > 0.25) accel -= 4.6;
      else accel -= 1.7 * Math.max(0, 1 - state.speed / MAX_REVERSE); // reverse
    }
    if (handbrake) accel -= Math.sign(state.speed) * Math.min(7.5, speedAbs / Math.max(dt, 0.001));
    // drag + rolling resistance
    accel -= state.speed * 0.012 + Math.sign(state.speed) * 0.12;
    // off-road: heavy drag and a soft speed cap
    const offroad = state.roadDistance > ROAD_WIDTH / 2 + 1.2;
    if (offroad) {
      accel -= state.speed * 0.35;
      if (speedAbs > 8) accel -= Math.sign(state.speed) * 2.2;
    }
    state.speed += accel * dt;
    if (!throttle && !brake && Math.abs(state.speed) < 0.08) state.speed = 0;
    state.speed = THREE.MathUtils.clamp(state.speed, MAX_REVERSE, MAX_SPEED);

    // bicycle model
    const yawRate = (state.speed / BUS.wheelbase) * Math.tan(state.steer);
    state.yaw = angleWrap(state.yaw + yawRate * dt);
    const fwd = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    state.pos.addScaledVector(fwd, state.speed * dt);
    state.distanceTravelled += Math.abs(state.speed) * dt;
    state.topSpeedKmh = Math.max(state.topSpeedKmh, Math.abs(state.speed) * 3.6);

    resolveCollisions(fwd);

    const near = nearestSample(state.pos, state.sampleIndex);
    state.sampleIndex = near.index;
    state.arc = near.arc;
    state.roadDistance = near.distance;

    // door animation
    const doorStep = dt * 1.7;
    state.doorOpen01 += THREE.MathUtils.clamp(
      state.doorTarget - state.doorOpen01,
      -doorStep,
      doorStep,
    );

    audio.updateEngine(
      Math.min(speedAbs / MAX_SPEED, 1),
      throttle,
      state.cameraMode !== "overview",
    );
    return { throttle, steerInput, offroad };
  }

  function resolveCollisions(fwd: THREE.Vector3) {
    const circles = [3.7, 0, -3.7].map((z) =>
      state.pos.clone().addScaledVector(fwd, z),
    );
    for (const centre of circles) {
      for (const c of collidersNear(centre.x, centre.z)) {
        const dx = centre.x - c.x;
        const dz = centre.z - c.z;
        const minDist = c.r + 1.32;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = minDist - d;
          state.pos.x += (dx / d) * push;
          state.pos.z += (dz / d) * push;
          if (Math.abs(state.speed) > 1.2) state.collisions++;
          state.speed *= 0.45;
        }
      }
    }
  }

  function autodriveInput(now: number) {
    // Dwell at stops with the door open, then continue to Alipur.
    if (now < state.dwellUntil) {
      return { throttle: 0, brake: 1, steer: 0 };
    }
    if (state.doorTarget > 0.5) {
      state.doorTarget = 0;
      audio.doorHiss();
    }
    if (state.finished) return { throttle: 0, brake: 1, steer: 0 };

    const targetStop = stopAnchors[state.autodriveStop];
    const distToStop = targetStop.arc - state.arc;
    if (distToStop < 7 && state.speed < 2.2) {
      state.speed = 0;
      state.doorTarget = 1;
      audio.doorHiss();
      state.dwellUntil = now + 3200;
      if (state.autodriveStop >= stops.length - 1) state.finished = true;
      else state.autodriveStop++;
      return { throttle: 0, brake: 1, steer: 0 };
    }

    // Generous lookahead: the geometry loops through the bus terminal,
    // and a short aim point would make the bus U-turn around the loop.
    const lookahead = Math.max(50, 13 + Math.abs(state.speed) * 1.35);
    let target = sampleAtArc(state.arc + lookahead);
    let left = new THREE.Vector3(target.tangent.z, 0, -target.tangent.x);
    let aim = target.point.clone().addScaledVector(left, 2.1);
    const fwd = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    if (aim.clone().sub(state.pos).dot(fwd) < 0) {
      target = sampleAtArc(state.arc + 160);
      left = new THREE.Vector3(target.tangent.z, 0, -target.tangent.x);
      aim = target.point.clone().addScaledVector(left, 2.1);
    }
    const desiredYaw = Math.atan2(aim.x - state.pos.x, aim.z - state.pos.z);
    const steer = THREE.MathUtils.clamp(angleWrap(desiredYaw - state.yaw) * 1.5, -1, 1);

    let targetSpeed = 13.5;
    if (distToStop < 90) targetSpeed = Math.max(2.4, (distToStop / 90) * 13.5);
    // slow for sharp bends ahead
    const aheadTangent = sampleAtArc(state.arc + 55).tangent;
    const bend = Math.abs(angleWrap(Math.atan2(aheadTangent.x, aheadTangent.z) - state.yaw));
    if (bend > 0.5) targetSpeed = Math.min(targetSpeed, 7);

    return {
      throttle: state.speed < targetSpeed - 0.4 ? 1 : 0,
      brake: state.speed > targetSpeed + 1.2 ? 1 : 0,
      steer,
    };
  }

  // --- daylight -------------------------------------------------------------
  let clock = dhakaClock(timeOverride);
  let daylight = daylightAt(clock.hours);
  function applyDaylight() {
    clock = dhakaClock(timeOverride);
    daylight = daylightAt(clock.hours);
    skyUniforms.topColor.value.copy(daylight.skyTop);
    skyUniforms.bottomColor.value.copy(daylight.skyBottom);
    fog.color.copy(daylight.fog);
    sun.color.copy(daylight.sunColor);
    sun.intensity = daylight.sunIntensity;
    sun.castShadow = daylight.ambient > 0.06;
    hemi.intensity = daylight.hemiIntensity;
    hemi.color.copy(daylight.skyTop).lerp(new THREE.Color(0xffffff), 0.45);
    const night = 1 - daylight.ambient;
    const headlightsOn = daylight.ambient < 0.42;
    bus.headlightL.intensity = headlightsOn ? 900 : 0;
    bus.headlightR.intensity = headlightsOn ? 900 : 0;
    bus.lampMat.emissiveIntensity = headlightsOn ? 2.6 : 0.08;
    bus.tailMat.emissiveIntensity = headlightsOn ? 1.9 : 0.25;
    buildingMat.emissiveIntensity = night * 1.15;
    stopLampMat.emissiveIntensity = 0.05 + night * 2.4;
    starMat.opacity = Math.max(0, night - 0.55) * 1.8;
  }
  applyDaylight();
  const clockTimer = window.setInterval(applyDaylight, 10000);

  // --- HUD ------------------------------------------------------------------
  function nextStop() {
    for (let i = 0; i < stops.length; i++) {
      if (stopAnchors[i].arc > state.arc + 6) {
        return { name: stops[i].nameBn, distance: stopAnchors[i].arc - state.arc };
      }
    }
    return { name: stops[endStopIndex].nameBn, distance: 0 };
  }
  let lastHudAt = 0;
  function pushHud(force = false) {
    const now = performance.now();
    if (!force && now - lastHudAt < 100) return;
    lastHudAt = now;
    const next = nextStop();
    callbacks.onHud({
      speedKmh: Math.abs(state.speed) * 3.6,
      gear: state.speed > 0.25 ? "D" : state.speed < -0.25 ? "R" : "N",
      doorOpen: state.doorTarget > 0.5,
      cameraMode: state.cameraMode,
      nextStopName: next.name,
      nextStopDistanceM: Math.max(0, next.distance),
      progress01: THREE.MathUtils.clamp(
        (state.arc - stopAnchors[startStopIndex].arc) /
          Math.max(1, stopAnchors[endStopIndex].arc - stopAnchors[startStopIndex].arc),
        0,
        1,
      ),
      clockLabel: clock.label,
      daypart: clock.daypart,
      isNight: daylight.isNight,
      muted: audio.muted,
      autodrive,
      offroad: state.roadDistance > ROAD_WIDTH / 2 + 1.2,
    });
  }

  // --- initial placement ------------------------------------------------------
  const stopParam = Number(params.get("stop"));
  placeAtStop(stopParam >= 1 && stopParam <= stops.length ? stopParam - 1 : startStopIndex);
  if (params.get("camera") === "cockpit") state.cameraMode = "cockpit";
  if (params.get("camera") === "front") state.cameraMode = "front";
  if (params.get("view") === "overview") goOverview();
  pushHud(true);

  // test/preview hook (also handy in the browser console)
  const testHook = {
    getState: () => ({
      speedKmh: Math.abs(state.speed) * 3.6,
      topSpeedKmh: state.topSpeedKmh,
      distanceTravelledM: state.distanceTravelled,
      arcM: state.arc,
      routeLengthM: routeLength,
      cameraMode: state.cameraMode,
      doorOpen01: state.doorOpen01,
      collisions: state.collisions,
      pos: { x: state.pos.x, z: state.pos.z },
      clock: `${clock.label} ${clock.daypart}`,
      nextStop: nextStop(),
    }),
  };
  (window as unknown as { __FBS__: typeof testHook }).__FBS__ = testHook;

  const onResize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener("resize", onResize);

  // --- main loop --------------------------------------------------------------
  let raf = 0;
  let frames = 0;
  let lastFpsAt = performance.now();
  let lastTime = performance.now();
  let accumulator = 0;
  const FIXED_DT = 1 / 120;
  let wheelSpin = 0;
  let lastInput = { throttle: 0, steerInput: 0, offroad: false };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const frameDt = Math.min((now - lastTime) / 1000, 0.5);
    lastTime = now;

    accumulator += frameDt;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 144) {
      lastInput = stepPhysics(FIXED_DT, now);
      accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === 144) accumulator = 0;

    // bus transform + animation
    bus.group.position.copy(state.pos);
    bus.group.rotation.y = state.yaw;
    const roll = THREE.MathUtils.clamp(-state.steer * state.speed * 0.004, -0.035, 0.035);
    const pitch = THREE.MathUtils.clamp(-lastInput.throttle * 0.008 + (keys.has("Space") ? 0.012 : 0), -0.02, 0.02);
    bus.body.rotation.z += (roll - bus.body.rotation.z) * Math.min(1, frameDt * 6);
    bus.body.rotation.x += (pitch - bus.body.rotation.x) * Math.min(1, frameDt * 6);
    if (lastInput.offroad && Math.abs(state.speed) > 2) {
      bus.body.position.y = Math.sin(now * 0.045) * 0.02;
    } else {
      bus.body.position.y = 0;
    }
    wheelSpin += (state.speed / BUS.wheelRadius) * frameDt;
    for (const spinner of bus.wheelSpinners) spinner.rotation.x = wheelSpin;
    bus.frontWheelL.rotation.y = state.steer;
    bus.frontWheelR.rotation.y = state.steer;
    bus.setDoor(state.doorOpen01);
    bus.steeringWheel.rotation.z = -state.steer * 2.6;
    bus.speedNeedle.rotation.z = THREE.MathUtils.lerp(
      -2.2,
      2.2,
      Math.min(Math.abs(state.speed) * 3.6, 100) / 100,
    );
    // indicators blink with steering input
    const blink = Math.sin(now * 0.012) > 0 ? 1.6 : 0.12;
    bus.indicatorMatL.emissiveIntensity = lastInput.steerInput > 0 ? blink : 0.15;
    bus.indicatorMatR.emissiveIntensity = lastInput.steerInput < 0 ? blink : 0.15;

    // sun + sky follow the bus so shadows stay crisp along 13 km
    const focus = state.cameraMode === "overview" ? controls.target : state.pos;
    sun.position.copy(focus).addScaledVector(daylight.sunDirection, 900);
    sun.target.position.copy(focus);
    sky.position.set(camera.position.x, 0, camera.position.z);
    stars.position.copy(sky.position);
    if (state.cameraMode === "overview") {
      fog.near = 6000;
      fog.far = 26000;
    } else {
      fog.near = THREE.MathUtils.lerp(140, 550, daylight.ambient);
      fog.far = THREE.MathUtils.lerp(2800, 7500, daylight.ambient);
    }

    // cameras
    const fwd = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    if (state.cameraMode === "chase") {
      const desired = state.pos
        .clone()
        .addScaledVector(fwd, -15.5)
        .add(new THREE.Vector3(0, 5.4, 0));
      camera.position.lerp(desired, 1 - Math.exp(-frameDt * 4.2));
      camera.lookAt(state.pos.clone().addScaledVector(fwd, 13).add(new THREE.Vector3(0, 1.7, 0)));
      camera.fov = 58 + Math.min(Math.abs(state.speed) / MAX_SPEED, 1) * 7;
      camera.updateProjectionMatrix();
    } else if (state.cameraMode === "front") {
      const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
      camera.position
        .copy(state.pos)
        .addScaledVector(fwd, 18)
        .addScaledVector(left, 5.2)
        .add(new THREE.Vector3(0, 4.2, 0));
      camera.lookAt(state.pos.clone().add(new THREE.Vector3(0, 1.55, 0)));
      camera.fov = 55;
      camera.updateProjectionMatrix();
    } else if (state.cameraMode === "cockpit") {
      bus.group.updateMatrixWorld();
      const eye = new THREE.Vector3(-0.72, 2.1, BUS.length / 2 - 2.45).applyMatrix4(
        bus.group.matrixWorld,
      );
      camera.position.copy(eye);
      const lookLocal = new THREE.Vector3(-0.72 + state.steer * 2.2, 1.95, BUS.length / 2 + 30);
      camera.lookAt(lookLocal.applyMatrix4(bus.group.matrixWorld));
      camera.fov = 62;
      camera.updateProjectionMatrix();
    } else {
      controls.update();
    }

    renderer.render(scene, camera);
    pushHud();

    frames++;
    if (now - lastFpsAt >= 500) {
      callbacks.onFps(Math.round((frames * 1000) / (now - lastFpsAt)));
      frames = 0;
      lastFpsAt = now;
    }
  };
  loop();

  return {
    goToStop: (index: number) => {
      if (state.cameraMode === "overview") {
        state.cameraMode = "chase";
        routeHighlight.visible = false;
        controls.enabled = false;
      }
      placeAtStop(index);
      pushHud(true);
    },
    goOverview,
    toggleCamera,
    toggleMute,
    dispose: () => {
      cancelAnimationFrame(raf);
      window.clearInterval(clockTimer);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      controls.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      delete (window as unknown as { __FBS__?: unknown }).__FBS__;
    },
  };
}

export { toBnDigits };
