import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { route, stops, startStopIndex, endStopIndex } from "@fbs/game-data";

/**
 * Phase 1b scene: the real Faridpur route standing up in 3D.
 * 1 unit = 1 metre. Lat/lon are projected equirectangularly around the
 * route centroid, so distances and road shape stay true to the map.
 * No driving yet — that is Phase 1c.
 */

const ROAD_WIDTH = 10; // metres, plausible two-lane city/highway carriageway
const SHOULDER_WIDTH = 13.5;

export interface SceneCallbacks {
  onViewChange: (label: string) => void;
  onFps: (fps: number) => void;
}

export interface GameScene {
  dispose: () => void;
  goToStop: (index: number) => void;
  goOverview: () => void;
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

// --- seeded random (stable scatter between loads) -------------------------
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
  // asphalt noise
  const rnd = mulberry32(7);
  for (let i = 0; i < 2600; i++) {
    const v = 42 + Math.floor(rnd() * 26);
    g.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  // edge lines
  g.fillStyle = "#e8e6da";
  g.fillRect(10, 0, 6, 256);
  g.fillRect(240, 0, 6, 256);
  // centre dash (one dash per tile; tile = 12 m of road)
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
  // number badge
  g.fillStyle = "#f2b705";
  g.beginPath();
  g.arc(118, 192, 78, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#102a24";
  g.font = "800 96px Inter, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(order), 118, 198);
  // stop name, shrunk to fit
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

// --- geometry helpers -----------------------------------------------------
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

function nearestOnCurve(curve: THREE.CatmullRomCurve3, target: THREE.Vector3) {
  const samples = curve.getSpacedPoints(1600);
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = samples[i].distanceToSquared(target);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  const t = best / (samples.length - 1);
  return { point: samples[best], tangent: curve.getTangentAt(t), t };
}

// --- main -----------------------------------------------------------------
export async function createScene(
  container: HTMLElement,
  callbacks: SceneCallbacks,
): Promise<GameScene> {
  await document.fonts.load('800 100px "Noto Sans Bengali"').catch(() => undefined);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfd9e8);
  scene.fog = new THREE.Fog(0xbfd9e8, 900, 11000);

  const camera = new THREE.PerspectiveCamera(
    55,
    container.clientWidth / container.clientHeight,
    0.5,
    30000,
  );

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.maxDistance = 9000;

  // lights (fixed daylight for 1b; real Bangladesh time arrives in 1c)
  scene.add(new THREE.HemisphereLight(0xdff2ff, 0x5c6b52, 1.15));
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.4);
  sun.position.set(900, 1400, 500);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -260;
  sun.shadow.camera.right = 260;
  sun.shadow.camera.top = 260;
  sun.shadow.camera.bottom = -260;
  sun.shadow.camera.far = 4000;
  scene.add(sun);
  scene.add(sun.target);

  // ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(14000, 14000),
    new THREE.MeshStandardMaterial({ color: 0x7d8f6a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.25;
  ground.receiveShadow = true;
  scene.add(ground);

  // route curve + road
  const routePoints = route.geometry.map(([lat, lon]) => project(lat, lon));
  const curve = new THREE.CatmullRomCurve3(routePoints, false, "catmullrom", 0.1);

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

  // gold route highlight, shown only in overview so the shape reads from above
  const routeHighlight = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 700, 7, 6, false),
    new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.9 }),
  );
  routeHighlight.position.y = 3;
  routeHighlight.visible = false;
  scene.add(routeHighlight);

  // --- stops: shelter + Bangla sign board --------------------------------
  const stopAnchors: { point: THREE.Vector3; tangent: THREE.Vector3 }[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3a34, roughness: 0.6, metalness: 0.4 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x0b6e4f, roughness: 0.7 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x8a6b45, roughness: 0.9 });

  stops.forEach((stop, i) => {
    const { point, tangent } = nearestOnCurve(curve, project(stop.lat, stop.lon));
    stopAnchors.push({ point, tangent });
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize(); // left of travel
    const base = point.clone().addScaledVector(side, ROAD_WIDTH / 2 + 3.2);
    const group = new THREE.Group();
    group.position.copy(base);
    group.rotation.y = Math.atan2(tangent.x, tangent.z) + Math.PI / 2;

    const isStart = i === startStopIndex;
    const isEnd = i === endStopIndex;
    const tag = isStart ? "যাত্রা শুরু" : isEnd ? "শেষ স্টপ" : null;

    // sign board facing the road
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
    // shelter behind the board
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
    // gold ring marker on the road edge for start/end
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
  });

  // --- context: instanced buildings + trees along the corridor ------------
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
  const buildings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.95 }),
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
    // keep stop views clear: no building looming over a stop board
    for (let tries = 0; tries < 8 && stopAnchors.some((a) => a.point.distanceTo(p) < 70); tries++) {
      p = scatterPoint(48, 300);
    }
    const w = 8 + rnd() * 16;
    const d = 8 + rnd() * 16;
    const h = 5 + Math.pow(rnd(), 1.6) * 26;
    e.set(0, rnd() * Math.PI, 0);
    q.setFromEuler(e);
    m.compose(
      new THREE.Vector3(p.x, h / 2, p.z),
      q,
      new THREE.Vector3(w, h, d),
    );
    buildings.setMatrixAt(i, m);
    buildings.setColorAt(i, palette[Math.floor(rnd() * palette.length)]);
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
  }
  crowns.castShadow = true;
  scene.add(trunks, crowns);

  // --- camera views --------------------------------------------------------
  const bounds = new THREE.Box3().setFromPoints(routePoints);
  const center = bounds.getCenter(new THREE.Vector3());

  function goToStop(index: number) {
    routeHighlight.visible = false;
    scene.fog = new THREE.Fog(0xbfd9e8, 900, 11000);
    const { point, tangent } = stopAnchors[index];
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const camPos = point
      .clone()
      .addScaledVector(tangent, -26)
      .addScaledVector(side, -7)
      .add(new THREE.Vector3(0, 6.5, 0));
    const look = point.clone().addScaledVector(tangent, 34).add(new THREE.Vector3(0, 2.2, 0));
    camera.position.copy(camPos);
    controls.target.copy(look);
    controls.update();
    sun.position.copy(point).add(new THREE.Vector3(500, 800, 300));
    sun.target.position.copy(point);
    callbacks.onViewChange(`${stops[index].order}. ${stops[index].nameBn}`);
  }

  function goOverview() {
    routeHighlight.visible = true;
    scene.fog = new THREE.Fog(0xbfd9e8, 6000, 26000);
    const size = bounds.getSize(new THREE.Vector3());
    const dist = Math.max(size.x, size.z) * 0.78;
    camera.position.set(center.x, dist * 0.92, center.z + dist * 0.5);
    controls.target.copy(center);
    controls.update();
    sun.position.copy(center).add(new THREE.Vector3(1500, 2400, 900));
    sun.target.position.copy(center);
    callbacks.onViewChange("পুরো রুট");
  }

  // initial view: start stop, driver-ish height looking down the road
  goToStop(startStopIndex);

  // URL params for screenshots / deep links: ?view=overview or ?stop=6
  const params = new URLSearchParams(window.location.search);
  if (params.get("view") === "overview") goOverview();
  const stopParam = Number(params.get("stop"));
  if (stopParam >= 1 && stopParam <= stops.length) goToStop(stopParam - 1);

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key >= "1" && ev.key <= "8") goToStop(Number(ev.key) - 1);
    else if (ev.key === "0" || ev.key.toLowerCase() === "m") goOverview();
  };
  window.addEventListener("keydown", onKey);

  const onResize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener("resize", onResize);

  let raf = 0;
  let frames = 0;
  let lastFpsAt = performance.now();
  const loop = () => {
    raf = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
    frames++;
    const now = performance.now();
    if (now - lastFpsAt >= 500) {
      callbacks.onFps(Math.round((frames * 1000) / (now - lastFpsAt)));
      frames = 0;
      lastFpsAt = now;
    }
  };
  loop();

  return {
    goToStop,
    goOverview,
    dispose: () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      controls.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
    },
  };
}
