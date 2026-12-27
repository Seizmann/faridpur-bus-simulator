import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { route, stops, legs, startStopIndex, endStopIndex } from "@fbs/game-data";
import {
  BUS_CAPACITY,
  cumulativeKm,
  fareBetweenStops,
  onTimeBonus,
  passengerCountForHour,
  passengersWhoLeave,
  scheduleStatus,
  scheduleTargetsSec,
} from "./gameRules";
import { buildPerson, buildSeatedPerson, type Person } from "./people";
import { buildBus, BUS } from "./bus";
import { BusAudio } from "./audio";
import { daylightAt, dhakaClock, toBnDigits } from "./daylight";
import {
  buildEnvironment,
  roadTextures,
  vergeTexture,
  groundTexture,
  type Quality,
} from "./environment";

/**
 * Phase 1c scene: the real Faridpur route (Phase 1b) plus a drivable bus.
 * 1 unit = 1 metre. Easy-mode driving, cockpit/external cameras (C),
 * overview (M), and lighting from the real Asia/Dhaka clock.
 *
 * URL params (testing/preview): ?time=HH:MM overrides the clock,
 * ?autodrive=1 lets the bus drive the route itself, ?camera=cockpit,
 * ?view=overview, ?quality=high|medium|low. Stop teleport (1-8 keys,
 * ?stop=1..8) only works with ?debug=1 — normal play drives the route.
 */

const ROAD_WIDTH = 10;
const SHOULDER_WIDTH = 13.5;
const MAX_SPEED = 22.2; // m/s = 80 km/h
const MAX_REVERSE = -4.2;

export type CameraMode = "chase" | "cockpit" | "overview" | "front";

export type TripPhase = "ready" | "running" | "paused" | "finished";

export interface TripResult {
  timeSec: number;
  earnings: number;
  passengersCarried: number;
  stopsWon: number;
  stopsLost: number;
  onTimeStops: number;
  collisions: number;
}

export interface HudToast {
  id: number;
  text: string;
  kind: "fare" | "bonus" | "rival" | "info" | "warn";
}

export interface HudState {
  speedKmh: number;
  gear: "D" | "N" | "R";
  doorOpen: boolean;
  cameraMode: CameraMode;
  nextStopName: string;
  nextStopIndex: number;
  quality: Quality;
  nextStopDistanceM: number;
  progress01: number;
  clockLabel: string;
  daypart: string;
  isNight: boolean;
  muted: boolean;
  autodrive: boolean;
  offroad: boolean;
  phase: TripPhase;
  earnings: number;
  onboard: number;
  capacity: number;
  waitingAtNext: number;
  tripTimeSec: number;
  scheduleDeltaSec: number;
  scheduleLabel: string;
  stopsWon: number;
  stopsLost: number;
  rivalGapM: number;
  rivalProgress01: number;
  helperText: string;
  promptText: string;
  toasts: HudToast[];
  result: TripResult | null;
}

export interface SceneCallbacks {
  onHud: (hud: HudState) => void;
  onFps: (fps: number) => void;
}

export interface GameScene {
  dispose: () => void;
  goOverview: () => void;
  toggleCamera: () => void;
  toggleMute: () => void;
  startTrip: () => void;
  restartTrip: () => void;
  togglePause: () => void;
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
  const simSpeed = THREE.MathUtils.clamp(Number(params.get("speed")) || 1, 1, 16);

  const qualityParam = params.get("quality");
  const quality: Quality =
    qualityParam === "low" || params.get("lowfx") === "1"
      ? "low"
      : qualityParam === "medium"
        ? "medium"
        : "high";
  const debug = params.get("debug") === "1";
  const renderer = new THREE.WebGLRenderer({ antialias: quality !== "low", powerPreference: "high-performance" });
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  let pixelRatioCap = quality === "high" ? 2 : quality === "medium" ? 1.5 : 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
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
    sunDirection: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
    sunColor: { value: new THREE.Color(0xfff2d8) },
    sunGlow: { value: 1 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(12500, 28, 14),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 topColor; uniform vec3 bottomColor;
        uniform vec3 sunDirection; uniform vec3 sunColor; uniform float sunGlow;
        varying vec3 vPos;
        void main(){
          vec3 dir = normalize(vPos);
          float h = clamp(dir.y * 1.55 + 0.10, 0.0, 1.0);
          vec3 col = mix(bottomColor, topColor, pow(h, 0.72));
          float sunAmount = max(dot(dir, normalize(sunDirection)), 0.0);
          col += sunColor * pow(sunAmount, 18.0) * 0.28 * sunGlow;
          col += sunColor * pow(sunAmount, 180.0) * 0.85 * sunGlow;
          col += sunColor * smoothstep(0.9993, 0.9997, sunAmount) * 2.4 * sunGlow;
          float haze = pow(1.0 - clamp(dir.y, 0.0, 1.0), 5.0);
          col = mix(col, bottomColor, haze * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }`,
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
  const shadowSize = quality === "high" ? 4096 : quality === "medium" ? 2048 : 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -165;
  sun.shadow.camera.right = 165;
  sun.shadow.camera.top = 165;
  sun.shadow.camera.bottom = -165;
  sun.shadow.camera.near = 80;
  sun.shadow.camera.far = 2400;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);
  scene.add(sun.target);

  const groundTex = groundTexture();
  groundTex.repeat.set(190, 190);
  groundTex.anisotropy = maxAnisotropy;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(16000, 16000),
    new THREE.MeshStandardMaterial({ map: groundTex, color: 0xa7b198, roughness: 1, envMapIntensity: 0.22 }),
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
    const from = hint === null ? 0 : Math.max(0, hint - 90);
    const to = hint === null ? samplePoints.length - 1 : Math.min(samplePoints.length - 1, hint + 90);
    for (let i = from; i <= to; i++) {
      const d =
        samplePoints[i].distanceToSquared(pos) +
        (hint === null ? 0 : Math.abs(i - hint) * 1.5);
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

  const vergeTex = vergeTexture();
  vergeTex.anisotropy = maxAnisotropy;
  const shoulder = new THREE.Mesh(
    ribbon(curve, SHOULDER_WIDTH + 4.6, 0.0, 1 / 12),
    new THREE.MeshStandardMaterial({ map: vergeTex, roughness: 1, side: THREE.DoubleSide }),
  );
  shoulder.receiveShadow = true;
  scene.add(shoulder);
  const roadTex = roadTextures();
  roadTex.map.anisotropy = maxAnisotropy;
  roadTex.bump.anisotropy = maxAnisotropy;
  const road = new THREE.Mesh(
    ribbon(curve, ROAD_WIDTH, 0.06, 1 / 12),
    new THREE.MeshStandardMaterial({
      map: roadTex.map,
      bumpMap: roadTex.bump,
      bumpScale: 0.6,
      roughness: 0.93,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    }),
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
    const lampBall = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), stopLampMat);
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

  // --- roadside environment (buildings, trees, props; audited placement) ---
  const env = buildEnvironment({
    curve,
    samplePoints,
    sampleArc,
    routeLength,
    stopAnchors,
    sampleAtArc,
    quality,
    roadWidth: ROAD_WIDTH,
    shoulderWidth: SHOULDER_WIDTH,
  });
  scene.add(env.group);
  for (const c of env.colliders) addCollider(c.x, c.z, c.r);

  // --- bus + driving state --------------------------------------------------
  const bus = buildBus();
  scene.add(bus.group);
  // Rival bus: same shape, red/white livery so the race reads at a glance.
  const rivalBus = buildBus("#b02a2a");
  scene.add(rivalBus.group);
  const audio = new BusAudio();

  // Seated passengers visible through the windows (count follows onboard).
  const seatedFigures: THREE.Group[] = [];
  {
    const rndSeat = mulberry32(777);
    for (let row = 0; row < 7; row++) {
      for (const x of [-0.72, -0.28, 0.28, 0.72]) {
        if (seatedFigures.length >= 24) break;
        const fig = buildSeatedPerson(rndSeat);
        fig.position.set(x, 0.92, 2.6 - row * 1.15);
        fig.visible = false;
        bus.body.add(fig);
        seatedFigures.push(fig);
      }
    }
  }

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
    stuckSince: 0,
    stuckArc: 0,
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

  // --- Phase 2: trip, passengers, schedule, rival race ---------------------
  const legKm = legs.map((l) => l.distanceKm);
  const cumulative = cumulativeKm(legKm);
  const scheduleTargets = scheduleTargetsSec(legKm, startStopIndex);
  const doorSideOf = (tangent: THREE.Vector3) =>
    new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();

  type PassengerState =
    | "waiting" | "walking" | "onboard" | "alighting" | "done" | "left" | "rival";
  interface Passenger {
    id: number;
    from: number;
    dest: number;
    fare: number;
    person: Person;
    state: PassengerState;
    home: THREE.Vector3;
    walkTarget: THREE.Vector3 | null;
    walkSpeed: number;
    walkStartedMs: number;
    onArrive: (() => void) | null;
  }

  interface ServeJob {
    stopIndex: number;
    who: "player" | "rival";
    queue: Passenger[];
    active: Passenger[];
    stage: "alight" | "board";
  }

  const trip = {
    phase: (autodrive ? "running" : "ready") as TripPhase,
    elapsed: 0,
    earnings: 0,
    onboard: [] as Passenger[],
    carried: 0,
    targetStop: startStopIndex,
    servedStops: new Set<number>(),
    stopOutcome: new Map<number, "won" | "lost">(),
    onTimeStops: 0,
    result: null as TripResult | null,
    serveJob: null as ServeJob | null,
    helperText: "",
    helperUntil: 0,
    promptText: "",
    lastCollisionAt: -10,
    clockMs: 0,
    departedStop: -1,
    helperShownFor: -1,
  };
  let passengers: Passenger[] = [];
  let toasts: HudToast[] = [];
  let toastSeq = 0;
  const toastExpiry = new Map<number, number>();

  function toast(text: string, kind: HudToast["kind"] = "info") {
    const id = ++toastSeq;
    toasts = [...toasts.slice(-2), { id, text, kind }];
    toastExpiry.set(id, performance.now() + 4200);
    pushHud(true);
  }
  function helperCall(text: string) {
    trip.helperText = text;
    trip.helperUntil = performance.now() + 3800;
    pushHud(true);
  }

  const rival = {
    arc: 0,
    speed: 0,
    yaw: 0,
    pos: new THREE.Vector3(),
    nextStop: startStopIndex + 1,
    dwellUntil: 0,
    doorOpen01: 0,
    doorTarget: 0,
    serveJob: null as ServeJob | null,
    legFactor: 1,
    mistakeUntil: 0,
    hornCooldownUntil: 0,
    finished: false,
    wheelSpin: 0,
    onboard: 0,
    lateral: 2.1,
  };
  const rivalRnd = mulberry32(20261227);

  function waitingSpot(stopIndex: number, slot: number, total: number): THREE.Vector3 {
    const anchor = stopAnchors[stopIndex];
    const side = doorSideOf(anchor.tangent);
    const spread = (slot - (total - 1) / 2) * 0.85;
    const jitter = ((slot * 37) % 5 - 2) * 0.22;
    return anchor.point
      .clone()
      .addScaledVector(side, ROAD_WIDTH / 2 + 1.7 + Math.abs(jitter))
      .addScaledVector(anchor.tangent, spread + jitter);
  }

  function generatePassengers() {
    for (const p of passengers) scene.remove(p.person.group);
    passengers = [];
    const hour = dhakaClock(timeOverride).hours;
    const rnd = mulberry32(Math.floor(Math.random() * 1e9));
    let id = 0;
    for (let stopIndex = startStopIndex; stopIndex < stops.length - 1; stopIndex++) {
      const count = passengerCountForHour(hour, rnd());
      for (let i = 0; i < count; i++) {
        // destination ahead, weighted toward nearer stops
        const ahead = stops.length - 1 - stopIndex;
        let dest = stopIndex + 1;
        const roll = rnd();
        if (ahead > 1) {
          dest = stopIndex + 1 + Math.min(ahead - 1, Math.floor(Math.pow(roll, 1.6) * ahead));
        }
        const person = buildPerson(rnd);
        const home = waitingSpot(stopIndex, i, count);
        person.group.position.copy(home);
        const anchor = stopAnchors[stopIndex];
        const face = doorSideOf(anchor.tangent).multiplyScalar(-1);
        person.group.rotation.y = Math.atan2(face.x, face.z) + (rnd() - 0.5) * 0.7;
        scene.add(person.group);
        passengers.push({
          id: id++,
          from: stopIndex,
          dest,
          fare: fareBetweenStops(cumulative, stopIndex, dest),
          person,
          state: "waiting",
          home,
          walkTarget: null,
          walkSpeed: 1.9 + rnd() * 0.5,
          walkStartedMs: 0,
          onArrive: null,
        });
      }
    }
  }

  function doorWorldPos(who: "player" | "rival"): THREE.Vector3 {
    const pos = who === "player" ? state.pos : rival.pos;
    const yaw = who === "player" ? state.yaw : rival.yaw;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    return pos
      .clone()
      .addScaledVector(fwd, BUS.length / 2 - 1.125)
      .addScaledVector(left, BUS.width / 2 + 0.55);
  }

  function startWalk(p: Passenger, target: THREE.Vector3, onArrive: () => void) {
    p.walkTarget = target;
    p.onArrive = onArrive;
    p.walkStartedMs = trip.clockMs;
  }

  function beginServe(who: "player" | "rival", stopIndex: number) {
    const job: ServeJob = { stopIndex, who, queue: [], active: [], stage: "alight" };
    if (who === "player") {
      trip.serveJob = job;
      trip.servedStops.add(stopIndex);
      const delta = trip.elapsed - scheduleTargets[stopIndex];
      if (stopIndex > startStopIndex) {
        if (!trip.stopOutcome.has(stopIndex)) {
          trip.stopOutcome.set(stopIndex, "won");
          toast(`স্টপ জিতলে! ${stops[stopIndex].nameBn}`, "bonus");
        }
        const bonus = onTimeBonus(delta);
        if (bonus > 0) {
          trip.earnings += bonus;
          trip.onTimeStops++;
          toast(`সময়মতো পৌঁছেছো +৳${toBnDigits(bonus)}`, "bonus");
        } else if (scheduleStatus(delta) === "verylate") {
          const waiting = passengers.filter(
            (p) => p.from === stopIndex && p.state === "waiting",
          );
          const leaving = passengersWhoLeave(delta, waiting.length);
          waiting.slice(0, leaving).forEach((p) => {
            p.state = "left";
            startWalk(p, p.home.clone().add(new THREE.Vector3(6, 0, 6)), () => {
              p.person.group.visible = false;
            });
          });
          if (leaving > 0) toast(`দেরি হওয়ায় ${toBnDigits(leaving)} জন যাত্রী চলে গেল`, "warn");
        }
      }
      // alighting first
      job.queue = trip.onboard.filter((p) => p.dest === stopIndex);
    } else {
      rival.serveJob = job;
      if (stopIndex > startStopIndex && !trip.stopOutcome.has(stopIndex)) {
        trip.stopOutcome.set(stopIndex, "lost");
        toast(`Rival বাস ${stops[stopIndex].nameBn}-এর যাত্রী নিয়ে গেছে!`, "rival");
        audio.rivalHorn();
      }
      job.stage = "board";
      job.queue = passengers.filter((p) => p.from === stopIndex && p.state === "waiting");
      for (const p of job.queue) p.state = "walking";
    }
    audio.chatter();
    advanceServeJob(job);
  }

  function advanceServeJob(job: ServeJob) {
    // Pipeline: up to 3 passengers walk at once (staggered by queue order),
    // so a full stop boards in ~30 s instead of minutes, still in order.
    while (job.active.length < 3 && job.queue.length > 0) {
      const next = job.queue.shift()!;
      job.active.push(next);
      const door = doorWorldPos(job.who);
      if (job.stage === "alight") {
        next.state = "alighting";
        next.person.group.visible = true;
        next.person.group.position.copy(door);
        startWalk(next, waitingSpot(job.stopIndex, next.id % 6, 6), () => {
          next.state = "done";
          next.person.group.visible = false;
          job.active = job.active.filter((p) => p !== next);
          advanceServeJob(job);
        });
      } else {
        next.state = "walking";
        startWalk(next, door, () => {
          next.person.group.visible = false;
          job.active = job.active.filter((p) => p !== next);
          if (job.who === "player") {
            next.state = "onboard";
            trip.onboard.push(next);
            trip.carried++;
            trip.earnings += next.fare;
            toast(`+৳${toBnDigits(next.fare)} · ${stops[next.dest].nameBn}`, "fare");
            audio.fareCoin();
          } else {
            next.state = "rival";
            rival.onboard++;
          }
          advanceServeJob(job);
        });
      }
    }
    if (job.active.length > 0 || job.queue.length > 0) return;
    if (job.stage === "alight") {
      job.stage = "board";
      const waiting = passengers.filter(
        (p) => p.from === job.stopIndex && p.state === "waiting",
      );
      if (job.who === "player") {
        const room = BUS_CAPACITY - trip.onboard.length;
        job.queue = waiting.slice(0, Math.max(0, room));
        if (waiting.length > room) toast("বাস ভর্তি! বাকি যাত্রী রয়ে গেল", "warn");
      } else {
        job.queue = waiting;
      }
      // Reserve queued passengers so the other bus cannot steal the
      // same people mid-boarding (which would strand this job).
      for (const p of job.queue) p.state = "walking";
      advanceServeJob(job);
      return;
    }
    finishServeJob(job);
  }

  function finishServeJob(job: ServeJob) {
    if (job.who === "player") {
      trip.serveJob = null;
      trip.departedStop = job.stopIndex;
      if (job.stopIndex >= endStopIndex) {
        finishTrip();
        return;
      }
      trip.targetStop = Math.min(job.stopIndex + 1, endStopIndex);
      const next = stops[trip.targetStop];
      const after = stops[Math.min(trip.targetStop + 1, endStopIndex)];
      helperCall(`${next.nameBn}! ${next.nameBn}! ${after.nameBn}!`);
      toast("যাত্রী ওঠা শেষ — দরজা বন্ধ করে চলো (E)", "info");
    } else {
      rival.serveJob = null;
      rival.doorTarget = 0;
      rival.nextStop = Math.min(job.stopIndex + 1, endStopIndex);
      rival.legFactor = 0.9 + rivalRnd() * 0.18;
      // occasional rival mistake: a slow dwell before departing
      rival.dwellUntil = trip.clockMs + (rivalRnd() < 0.3 ? 9000 : 1200);
    }
    pushHud(true);
  }

  function finishTrip() {
    if (trip.phase === "finished") return;
    trip.phase = "finished";
    const won = [...trip.stopOutcome.values()].filter((v) => v === "won").length;
    const lost = [...trip.stopOutcome.values()].filter((v) => v === "lost").length;
    trip.result = {
      timeSec: trip.elapsed,
      earnings: trip.earnings,
      passengersCarried: trip.carried,
      stopsWon: won,
      stopsLost: lost,
      onTimeStops: trip.onTimeStops,
      collisions: state.collisions,
    };
    audio.finishJingle();
    pushHud(true);
  }

  function resetTrip(phase: TripPhase) {
    generatePassengers();
    trip.phase = phase;
    trip.elapsed = 0;
    trip.clockMs = 0;
    trip.earnings = 0;
    trip.onboard = [];
    trip.carried = 0;
    trip.targetStop = startStopIndex;
    trip.servedStops.clear();
    trip.stopOutcome.clear();
    trip.onTimeStops = 0;
    trip.result = null;
    trip.serveJob = null;
    trip.helperText = "";
    trip.departedStop = -1;
    trip.helperShownFor = -1;
    state.collisions = 0;
    state.distanceTravelled = 0;
    toasts = [];
    // rival starts just behind the player at the terminal
    rival.arc = Math.max(0, stopAnchors[startStopIndex].arc - 42);
    rival.speed = 0;
    rival.nextStop = startStopIndex + 1;
    rival.dwellUntil = 40000;
    rival.doorOpen01 = 0;
    rival.doorTarget = 0;
    rival.serveJob = null;
    rival.legFactor = 1;
    rival.finished = false;
    rival.onboard = 0;
    rival.lateral = 2.1;
    placeRival();
    placeAtStop(startStopIndex);
    pushHud(true);
  }

  function placeRival() {
    const at = sampleAtArc(rival.arc);
    const left = doorSideOf(at.tangent);
    rival.pos.copy(at.point).addScaledVector(left, rival.lateral);
    rival.yaw = Math.atan2(at.tangent.x, at.tangent.z);
    rivalBus.group.position.copy(rival.pos);
    rivalBus.group.rotation.y = rival.yaw;
  }

  function startTrip() {
    if (trip.phase === "ready") {
      trip.phase = "running";
      helperCall("আলিপুর! আলিপুর! রাজেন্দ্র কলেজ!");
      toast("যাত্রা শুরু! দরজা খুলে যাত্রী তোলো (E)", "info");
    } else if (trip.phase === "finished") {
      resetTrip("running");
    }
    pushHud(true);
  }
  function restartTrip() {
    resetTrip("running");
    helperCall("আলিপুর! আলিপুর! রাজেন্দ্র কলেজ!");
  }
  function togglePause() {
    if (trip.phase === "running") trip.phase = "paused";
    else if (trip.phase === "paused") trip.phase = "running";
    pushHud(true);
  }

  // stop-zone marker showing where to stop for the target stop
  const zoneMarker = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 15),
    new THREE.MeshBasicMaterial({
      color: 0xf2b705,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  zoneMarker.rotation.x = -Math.PI / 2;
  zoneMarker.position.y = 0.14;
  scene.add(zoneMarker);

  function updateRival(dt: number, now: number) {
    if (trip.phase !== "running" || rival.finished) return;
    const target = stopAnchors[rival.nextStop];
    const distToStop = target.arc - rival.arc;
    const playerDeparted = trip.departedStop >= startStopIndex;
    const dwelling =
      rival.serveJob !== null ||
      (rival.nextStop === startStopIndex + 1 && !playerDeparted && now < rival.dwellUntil) ||
      (rival.nextStop > startStopIndex + 1 && now < rival.dwellUntil);

    if (!dwelling && distToStop < 10 && rival.speed < 2.2) {
      rival.speed = 0;
      rival.doorTarget = 1;
      if (rival.nextStop >= endStopIndex) {
        rival.finished = true;
        rival.doorTarget = 1;
        if (!trip.stopOutcome.has(endStopIndex) && trip.phase === "running") {
          // rival reaching Alipur first does not end the player's trip
          toast("Rival বাস আলিপুর পৌঁছে গেছে — তুমি শেষ করো!", "rival");
        }
      } else if (trip.stopOutcome.get(rival.nextStop) === "won") {
        // player reached this stop first: its passengers are theirs,
        // the rival just pauses and moves on
        rival.nextStop = Math.min(rival.nextStop + 1, endStopIndex);
        rival.dwellUntil = now + 3000;
        rival.doorTarget = 0;
      } else {
        beginServe("rival", rival.nextStop);
      }
    }

    let targetSpeed = 0;
    if (!dwelling && !rival.finished) {
      // base pace near the player's, mild rubber-banding, seeded mistakes
      const gap = state.arc - rival.arc;
      const rubber = THREE.MathUtils.clamp(1 + gap / 2600, 0.9, 1.13);
      targetSpeed = 10.6 * rival.legFactor * rubber;
      if (now < rival.mistakeUntil) targetSpeed *= 0.55;
      if (distToStop < 110) targetSpeed = Math.min(targetSpeed, Math.max(1.6, Math.max(distToStop, 0) / 10));
      const aheadTangent = sampleAtArc(rival.arc + 55).tangent;
      const bend = Math.abs(
        angleWrap(Math.atan2(aheadTangent.x, aheadTangent.z) - rival.yaw),
      );
      if (bend > 0.5) targetSpeed = Math.min(targetSpeed, 6.5);
      // don't rear-end the player; honk when stuck behind
      const playerGap = rival.pos.distanceTo(state.pos);
      if (playerGap < 26 && state.arc > rival.arc - 4) {
        // overtake on the right instead of queueing behind the player
        rival.lateral += (-2.1 - rival.lateral) * Math.min(1, dt * 0.9);
        if (playerGap < 13 && Math.abs(rival.lateral - 2.1) < 1.2) {
          targetSpeed = Math.min(targetSpeed, Math.max(2, Math.abs(state.speed) * 0.92));
        }
        if (now > rival.hornCooldownUntil && Math.abs(state.speed) < 2) {
          audio.rivalHorn();
          rival.hornCooldownUntil = now + 6000;
        }
      }
      // random brief stall (the approved "sometimes makes mistakes")
      if (rivalRnd() < dt * 0.008) rival.mistakeUntil = now + 5000;
    }
    const accel = targetSpeed > rival.speed ? 1.15 : 3.4;
    rival.speed += THREE.MathUtils.clamp(targetSpeed - rival.speed, -accel * dt, accel * dt);
    if (rival.pos.distanceTo(state.pos) > 34) {
      rival.lateral += (2.1 - rival.lateral) * Math.min(1, dt * 0.7);
    }
    rival.arc = Math.min(rival.arc + rival.speed * dt, stopAnchors[endStopIndex].arc + 4);
    placeRival();
    rival.wheelSpin += (rival.speed / BUS.wheelRadius) * dt;
    for (const spinner of rivalBus.wheelSpinners) spinner.rotation.x = rival.wheelSpin;
    const doorStep = dt * 1.7;
    rival.doorOpen01 += THREE.MathUtils.clamp(
      rival.doorTarget - rival.doorOpen01,
      -doorStep,
      doorStep,
    );
    rivalBus.setDoor(rival.doorOpen01);
  }

  function updatePeople(dt: number, now: number) {
    for (const p of passengers) {
      const g = p.person.group;
      if (!g.visible) continue;
      if (p.walkTarget) {
        const to = p.walkTarget.clone().sub(g.position);
        to.y = 0;
        const dist = to.length();
        if (dist < 0.22 || trip.clockMs - p.walkStartedMs > 30000) {
          const cb = p.onArrive;
          p.walkTarget = null;
          p.onArrive = null;
          cb?.();
        } else {
          const step = Math.min(dist, p.walkSpeed * dt);
          g.position.addScaledVector(to.normalize(), step);
          g.rotation.y = Math.atan2(to.x, to.z);
          g.position.y = Math.abs(Math.sin(now * 0.011 + p.person.phase)) * 0.045;
          g.rotation.z = Math.sin(now * 0.011 + p.person.phase) * 0.045;
        }
      } else if (p.state === "waiting") {
        // idle sway + occasional weight shift
        g.position.y = Math.sin(now * 0.0016 + p.person.phase) * 0.012;
        g.rotation.z = Math.sin(now * 0.0011 + p.person.phase) * 0.02;
      }
    }
  }

  function updateTrip(dt: number, now: number) {
    // toast expiry
    const before = toasts.length;
    toasts = toasts.filter((t) => (toastExpiry.get(t.id) ?? 0) > now);
    if (toasts.length !== before) pushHud(true);
    if (trip.helperText && now > trip.helperUntil) trip.helperText = "";

    // zone marker at the target stop
    const anchor = stopAnchors[trip.targetStop];
    const left = doorSideOf(anchor.tangent);
    zoneMarker.position
      .copy(anchor.point)
      .addScaledVector(left, 2.1)
      .setY(0.14);
    zoneMarker.rotation.z = -Math.atan2(anchor.tangent.x, anchor.tangent.z);
    (zoneMarker.material as THREE.MeshBasicMaterial).opacity =
      trip.phase === "running" ? 0.24 + Math.sin(now * 0.006) * 0.1 : 0;
    zoneMarker.visible = trip.phase === "running";

    if (trip.phase !== "running") {
      trip.promptText =
        trip.phase === "ready"
          ? "যাত্রা শুরু করতে Enter চাপো"
          : trip.phase === "paused"
            ? "বিরতি — আবার চালাতে P চাপো"
            : "";
      return;
    }
    trip.elapsed += dt;
    trip.clockMs += dt * 1000;

    const inZone =
      Math.abs(state.arc - anchor.arc) < 25 && state.roadDistance < 14;
    const stopped = Math.abs(state.speed) < 0.5;

    // helper call when approaching the target stop
    const distToTarget = anchor.arc - state.arc;
    if (
      trip.targetStop > startStopIndex &&
      distToTarget < 260 &&
      distToTarget > 30 &&
      trip.helperShownFor !== trip.targetStop
    ) {
      trip.helperShownFor = trip.targetStop;
      helperCall(`${stops[trip.targetStop].nameBn}! ${stops[trip.targetStop].nameBn}!`);
    }

    if (
      !trip.serveJob &&
      !trip.servedStops.has(trip.targetStop) &&
      inZone &&
      stopped &&
      state.doorOpen01 > 0.7
    ) {
      beginServe("player", trip.targetStop);
    }

    // missed stop: drove well past without serving
    if (
      !trip.servedStops.has(trip.targetStop) &&
      state.arc > anchor.arc + 90 &&
      trip.targetStop < endStopIndex
    ) {
      if (!trip.stopOutcome.has(trip.targetStop) && trip.targetStop > startStopIndex) {
        trip.stopOutcome.set(trip.targetStop, "lost");
      }
      toast(`${stops[trip.targetStop].nameBn} স্টপ মিস করলে!`, "warn");
      trip.servedStops.add(trip.targetStop);
      trip.targetStop = Math.min(trip.targetStop + 1, endStopIndex);
    }
    if (state.arc > stopAnchors[endStopIndex].arc + 60 && trip.phase === "running") {
      finishTrip();
    }

    trip.promptText = trip.serveJob
      ? "যাত্রী উঠছে/নামছে…"
      : inZone && stopped && !trip.servedStops.has(trip.targetStop)
        ? `${stops[trip.targetStop].nameBn} — দরজা খোলো (E)`
        : inZone && !stopped
          ? "স্টপে থামো"
          : state.doorOpen01 > 0.05 && trip.departedStop === trip.targetStop - 1
            ? "দরজা বন্ধ করে চলো (E)"
            : "";

    updateRival(dt, trip.clockMs);
    updatePeople(dt, now);
  }

  const keys = new Set<string>();
  const onKeyDown = (ev: KeyboardEvent) => {
    audio.unlock();
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(ev.code)) {
      ev.preventDefault();
    }
    if (ev.repeat) return;
    keys.add(ev.code);
    if (ev.code === "Enter") {
      if (trip.phase === "ready" || trip.phase === "finished") startTrip();
    } else if (ev.code === "KeyP" || ev.code === "Escape") togglePause();
    else if (ev.code === "KeyC") toggleCamera();
    else if (ev.code === "KeyM" || ev.code === "Digit0") goOverview();
    else if (ev.code === "KeyE") toggleDoor();
    else if (ev.code === "KeyH") audio.horn();
    else if (ev.code === "KeyN") toggleMute();
    else if (ev.code === "KeyR") resetToNearestStop();
    else if (debug && /^Digit[1-8]$/.test(ev.code)) placeAtStop(Number(ev.code.slice(5)) - 1);
  };
  const onKeyUp = (ev: KeyboardEvent) => keys.delete(ev.code);
  const onPointerDown = () => audio.unlock();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  renderer.domElement.addEventListener("pointerdown", onPointerDown);

  function toggleDoor() {
    if (Math.abs(state.speed) > 0.5) return;
    if (trip.phase === "ready") startTrip();
    if (trip.phase !== "running") return;
    if (trip.serveJob && state.doorTarget > 0.5) {
      toast("যাত্রী উঠছে — একটু অপেক্ষা করো", "info");
      return;
    }
    state.doorTarget = state.doorTarget > 0.5 ? 0 : 1;
    audio.doorHiss();
  }
  function toggleMute() {
    audio.unlock();
    audio.setMuted(!audio.muted);
    pushHud(true);
  }
  function resetToNearestStop() {
    if (debug) {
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
      return;
    }
    placeAtStop(trip.targetStop);
    toast(`${stops[trip.targetStop].nameBn} স্টপে ফিরে এলে`, "info");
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
    if (trip.phase !== "running") {
      state.speed = 0;
      audio.updateEngine(0, 0, false);
      return { throttle: 0, steerInput: 0, offroad: false };
    }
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
          if (Math.abs(state.speed) > 2.5 && trip.elapsed - trip.lastCollisionAt > 1) {
            state.collisions++;
            trip.lastCollisionAt = trip.elapsed;
          }
          state.speed *= 0.45;
        }
      }
    }
  }

  function autodriveInput(now: number) {
    void now;
    if (trip.phase !== "running") return { throttle: 0, brake: 1, steer: 0 };
    // Serving a stop: hold still with the door open until boarding ends,
    // then close the door and depart.
    if (trip.serveJob) return { throttle: 0, brake: 1, steer: 0 };
    const targetStop = stopAnchors[trip.targetStop];
    const distToStop = targetStop.arc - state.arc;
    const inZone = Math.abs(distToStop) < 25;
    if (inZone && !trip.servedStops.has(trip.targetStop)) {
      if (Math.abs(state.speed) > 0.6) return { throttle: 0, brake: 1, steer: 0 };
      state.speed = 0;
      if (state.doorTarget < 0.5) {
        state.doorTarget = 1;
        audio.doorHiss();
      }
      return { throttle: 0, brake: 1, steer: 0 };
    }
    if (state.doorTarget > 0.5 || state.doorOpen01 > 0.05) {
      state.doorTarget = 0;
      return { throttle: 0, brake: 1, steer: 0 };
    }
    // Stuck recovery (preview only): if route progress stalls with the
    // door closed (scraping a collider on a bend), nudge back onto the
    // route ahead. Manual players reverse out themselves.
    if (state.arc > state.stuckArc + 5) {
      state.stuckArc = state.arc;
      state.stuckSince = trip.clockMs;
    } else if (trip.clockMs - state.stuckSince > 12000) {
      const at = sampleAtArc(state.arc + 130);
      const left = doorSideOf(at.tangent);
      state.pos.copy(at.point).addScaledVector(left, 1.2);
      state.yaw = Math.atan2(at.tangent.x, at.tangent.z);
      state.speed = 0;
      const near = nearestSample(state.pos, null);
      state.sampleIndex = near.index;
      state.arc = near.arc;
      state.stuckArc = state.arc;
      state.stuckSince = trip.clockMs;
    }
    // Generous lookahead: the geometry loops through the bus terminal,
    // and a short aim point would make the bus U-turn around the loop.
    const lookahead =
      state.roadDistance > 6
        ? 16
        : Math.max(17, 8 + Math.abs(state.speed) * 0.65);
    let target = sampleAtArc(state.arc + lookahead);
    let left = new THREE.Vector3(target.tangent.z, 0, -target.tangent.x);
    let aim = target.point.clone().addScaledVector(left, 1.2);
    const fwd = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
    if (aim.clone().sub(state.pos).dot(fwd) < 0) {
      target = sampleAtArc(state.arc + 160);
      left = new THREE.Vector3(target.tangent.z, 0, -target.tangent.x);
      aim = target.point.clone().addScaledVector(left, 1.2);
    }
    const desiredYaw = Math.atan2(aim.x - state.pos.x, aim.z - state.pos.z);
    const steer = THREE.MathUtils.clamp(angleWrap(desiredYaw - state.yaw) * 2.2, -1, 1);

    let targetSpeed = 13.5;
    if (distToStop < 110 && distToStop > -20)
      targetSpeed = Math.max(2.2, (Math.max(distToStop, 0) / 110) * 13.5);
    const hereTangent = sampleAtArc(state.arc).tangent;
    const aheadTangent = sampleAtArc(state.arc + 55).tangent;
    const bend = Math.abs(
      angleWrap(
        Math.atan2(aheadTangent.x, aheadTangent.z) -
          Math.atan2(hereTangent.x, hereTangent.z),
      ),
    );
    if (bend > 0.25) targetSpeed = Math.min(targetSpeed, 6);
    if (bend > 0.6) targetSpeed = Math.min(targetSpeed, 4.2);
    // don't rear-end the rival
    if (state.pos.distanceTo(rival.pos) < 16 && rival.arc > state.arc + 8) {
      targetSpeed = Math.min(targetSpeed, Math.max(0, rival.speed * 0.95));
    }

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
    rivalBus.headlightL.intensity = headlightsOn ? 700 : 0;
    rivalBus.headlightR.intensity = headlightsOn ? 700 : 0;
    rivalBus.lampMat.emissiveIntensity = headlightsOn ? 2.6 : 0.08;
    rivalBus.tailMat.emissiveIntensity = headlightsOn ? 1.9 : 0.25;
    for (const mat of env.buildingMats) mat.emissiveIntensity = night * 1.25;
    stopLampMat.emissiveIntensity = 0.05 + night * 2.4;
    env.lampHeadMat.emissiveIntensity = 0.06 + night * 3.2;
    env.lightPoolMat.opacity = night * 0.16;
    env.cloudMat.uniforms.uOpacity.value = 0.1 + daylight.ambient * 0.5;
    env.cloudMat.uniforms.uTint.value
      .copy(daylight.skyBottom)
      .lerp(new THREE.Color(0xffffff), 0.78 + daylight.ambient * 0.18);
    skyUniforms.sunDirection.value.copy(daylight.sunDirection);
    skyUniforms.sunColor.value.copy(daylight.sunColor);
    skyUniforms.sunGlow.value = 0.15 + daylight.ambient * 0.95;
    scene.environmentIntensity = 0.18 + daylight.ambient * 0.62;
    renderer.toneMappingExposure = 0.94 + daylight.ambient * 0.22;
    starMat.opacity = Math.max(0, night - 0.55) * 1.8;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let lastEnvAmbient = -1;
  function refreshEnvironment() {
    if (Math.abs(daylight.ambient - lastEnvAmbient) < 0.06 && envTarget) return;
    lastEnvAmbient = daylight.ambient;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, `#${daylight.skyTop.getHexString()}`);
    grad.addColorStop(0.52, `#${daylight.skyBottom.getHexString()}`);
    grad.addColorStop(0.56, "#6d7a52");
    grad.addColorStop(1, "#46523a");
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 256);
    const sunX = 256 + daylight.sunDirection.x * 190;
    const sunY = 128 - daylight.sunDirection.y * 105;
    const glow = g.createRadialGradient(sunX, sunY, 0, sunX, sunY, 90);
    glow.addColorStop(0, `rgba(255,244,214,${0.25 + daylight.ambient * 0.7})`);
    glow.addColorStop(1, "rgba(255,244,214,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, 512, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const next = pmrem.fromEquirectangular(tex);
    scene.environment = next.texture;
    envTarget?.dispose();
    envTarget = next;
    tex.dispose();
  }
  const applyAll = () => {
    applyDaylight();
    refreshEnvironment();
  };
  applyAll();
  const clockTimer = window.setInterval(applyAll, 10000);

  // --- HUD ------------------------------------------------------------------
  function nextStop() {
    const i = trip.targetStop;
    return {
      name: stops[i].nameBn,
      index: i,
      distance: Math.max(0, stopAnchors[i].arc - state.arc),
    };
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
      nextStopIndex: next.index,
      quality,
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
      phase: trip.phase,
      earnings: trip.earnings,
      onboard: trip.onboard.length,
      capacity: BUS_CAPACITY,
      waitingAtNext: passengers.filter(
        (p) => p.from === trip.targetStop && p.state === "waiting",
      ).length,
      tripTimeSec: trip.elapsed,
      scheduleDeltaSec:
        trip.phase === "running" || trip.phase === "paused"
          ? trip.elapsed +
            Math.max(0, stopAnchors[trip.targetStop].arc - state.arc) / 7.5 -
            scheduleTargets[trip.targetStop]
          : 0,
      scheduleLabel: (() => {
        const delta =
          trip.elapsed +
          Math.max(0, stopAnchors[trip.targetStop].arc - state.arc) / 7.5 -
          scheduleTargets[trip.targetStop];
        if (trip.targetStop === startStopIndex) return "যাত্রা শুরু";
        const mins = Math.round(Math.abs(delta) / 60);
        if (delta < -30) return `সময়ের আগে ${toBnDigits(mins)} মিনিট`;
        if (delta <= 90) return "সময়মতো চলছে";
        return `দেরি ${toBnDigits(Math.max(1, mins))} মিনিট`;
      })(),
      stopsWon: [...trip.stopOutcome.values()].filter((v) => v === "won").length,
      stopsLost: [...trip.stopOutcome.values()].filter((v) => v === "lost").length,
      rivalGapM: rival.arc - state.arc,
      rivalProgress01: THREE.MathUtils.clamp(
        (rival.arc - stopAnchors[startStopIndex].arc) /
          Math.max(1, stopAnchors[endStopIndex].arc - stopAnchors[startStopIndex].arc),
        0,
        1,
      ),
      helperText: trip.helperText,
      promptText: trip.promptText,
      toasts,
      result: trip.result,
    });
  }

  // --- initial placement ------------------------------------------------------
  const stopParam = Number(params.get("stop"));
  resetTrip(autodrive ? "running" : "ready");
  if (debug && stopParam >= 1 && stopParam <= stops.length) {
    placeAtStop(stopParam - 1);
    trip.targetStop = Math.max(startStopIndex, stopParam - 1);
    trip.phase = "running";
  }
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
      audit: env.audit,
      phase: trip.phase,
      earnings: trip.earnings,
      onboard: trip.onboard.length,
      carried: trip.carried,
      targetStop: trip.targetStop,
      stopsWon: [...trip.stopOutcome.values()].filter((v) => v === "won").length,
      stopsLost: [...trip.stopOutcome.values()].filter((v) => v === "lost").length,
      rivalArcM: rival.arc,
      rivalNextStop: rival.nextStop,
      rivalOnboard: rival.onboard,
      waitingTotal: passengers.filter((p) => p.state === "waiting").length,
      tripTimeSec: trip.elapsed,
      result: trip.result,
      doorTarget: state.doorTarget,
      serveJob: trip.serveJob
        ? {
            stop: trip.serveJob.stopIndex,
            stage: trip.serveJob.stage,
            queue: trip.serveJob.queue.length,
            active: trip.serveJob.active.map((p) => ({
              state: p.state,
              walking: p.walkTarget !== null,
              pos: [Math.round(p.person.group.position.x), Math.round(p.person.group.position.z)],
            })),
          }
        : null,
      prompt: trip.promptText,
      quality,
      drawCalls: lastRender.calls,
      triangles: lastRender.triangles,
    }),
  };
  (window as unknown as { __FBS__: typeof testHook }).__FBS__ = testHook;

  const lastRender = { calls: 0, triangles: 0 };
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

    const gameDt = frameDt * simSpeed;
    accumulator += gameDt;
    let steps = 0;
    const maxSteps = 144 * simSpeed;
    while (accumulator >= FIXED_DT && steps < maxSteps) {
      lastInput = stepPhysics(FIXED_DT, now);
      accumulator -= FIXED_DT;
      steps++;
    }
    if (steps >= maxSteps) accumulator = 0;
    updateTrip(gameDt, now);
    seatedFigures.forEach((fig, i) => {
      fig.visible = i < Math.min(trip.onboard.length, seatedFigures.length);
    });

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
      fog.near = THREE.MathUtils.lerp(160, 620, daylight.ambient);
      fog.far = THREE.MathUtils.lerp(3200, 8200, daylight.ambient);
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
      const eye = new THREE.Vector3(-0.7, 2.22, BUS.length / 2 - 2.85).applyMatrix4(
        bus.group.matrixWorld,
      );
      camera.position.copy(eye);
      const lookLocal = new THREE.Vector3(-0.7 + state.steer * 2.2, 1.72, BUS.length / 2 + 30);
      camera.lookAt(lookLocal.applyMatrix4(bus.group.matrixWorld));
      camera.fov = 62;
      camera.updateProjectionMatrix();
    } else {
      controls.update();
    }

    env.update(frameDt, state.pos);
    renderer.info.reset();
    renderer.render(scene, camera);
    lastRender.calls = renderer.info.render.calls;
    lastRender.triangles = renderer.info.render.triangles;
    pushHud();

    frames++;
    if (now - lastFpsAt >= 500) {
      const fps = Math.round((frames * 1000) / (now - lastFpsAt));
      callbacks.onFps(fps);
      frames = 0;
      lastFpsAt = now;
      // auto quality: if a real GPU still struggles, step pixel ratio down
      if (!qualityParam && fps > 0 && fps < 28 && pixelRatioCap > 1 && now > 9000) {
        pixelRatioCap = Math.max(1, pixelRatioCap - 0.5);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
      }
    }
  };
  loop();

  return {
    goOverview,
    toggleCamera,
    toggleMute,
    startTrip,
    restartTrip,
    togglePause,
    dispose: () => {
      cancelAnimationFrame(raf);
      window.clearInterval(clockTimer);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      controls.dispose();
      envTarget?.dispose();
      pmrem.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      delete (window as unknown as { __FBS__?: unknown }).__FBS__;
    },
  };
}

export { toBnDigits };
