import * as THREE from "three";

/**
 * Procedural city bus matching the final logo (ধারণা ১ক): cream body,
 * green/gold livery, gold "ফরিদপুর" name board above a split windshield,
 * "আলিপুর" route board below it. No external assets — canvas textures.
 *
 * Local axes: +Z is forward, +X is the passenger/door side (left in
 * Bangladesh traffic), -X is the driver's side (right-hand drive).
 * Real dimensions: 11 m long, 2.5 m wide, 3.2 m tall.
 */

export const BUS = {
  length: 11,
  width: 2.5,
  height: 3.2,
  wheelbase: 6.4,
  wheelRadius: 0.48,
};

export interface BusModel {
  group: THREE.Group;
  /** body shell that rolls/pitches slightly; wheels stay planted */
  body: THREE.Group;
  frontWheelL: THREE.Group;
  frontWheelR: THREE.Group;
  wheelSpinners: THREE.Object3D[];
  doorPivot: THREE.Group;
  steeringWheel: THREE.Group;
  speedNeedle: THREE.Object3D;
  headlightL: THREE.SpotLight;
  headlightR: THREE.SpotLight;
  lampMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  indicatorMatL: THREE.MeshStandardMaterial;
  indicatorMatR: THREE.MeshStandardMaterial;
  setDoor: (open01: number) => void;
}

const CREAM = "#fffbf0";
const GREEN = "#0b6e4f";
const DARK = "#102a24";
const GOLD = "#f2b705";
const GLASS = "#7fa8b5";

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Header panel above the windshield: the gold ফরিদপুর name board. */
function headerTexture() {
  return canvasTex(1024, 220, (g) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, 1024, 220);
    g.fillStyle = DARK;
    roundRect(g, 212, 28, 600, 164, 26);
    g.fill();
    g.strokeStyle = GOLD;
    g.lineWidth = 8;
    roundRect(g, 212, 28, 600, 164, 26);
    g.stroke();
    g.fillStyle = GOLD;
    g.font = '800 118px "Noto Sans Bengali", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("ফরিদপুর", 512, 118);
    // small marker lights
    g.fillStyle = "#e8862e";
    for (const x of [70, 130, 894, 954]) {
      g.beginPath();
      g.arc(x, 110, 22, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Lower front panel: আলিপুর route board, grille, plate, livery bands. */
function frontLowerTexture(primary: string) {
  return canvasTex(1024, 760, (g) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, 1024, 760);
    // route board
    g.fillStyle = DARK;
    roundRect(g, 262, 26, 500, 128, 20);
    g.fill();
    g.fillStyle = GOLD;
    g.font = '800 92px "Noto Sans Bengali", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("আলিপুর", 512, 96);
    // green band
    g.fillStyle = primary;
    g.fillRect(0, 196, 1024, 120);
    g.fillStyle = GOLD;
    g.fillRect(0, 316, 1024, 26);
    // grille
    g.fillStyle = "#22302a";
    roundRect(g, 372, 400, 280, 150, 18);
    g.fill();
    g.fillStyle = "#4a5a52";
    for (let i = 0; i < 5; i++) g.fillRect(396, 424 + i * 26, 232, 10);
    // number plate
    g.fillStyle = "#ffffff";
    roundRect(g, 402, 586, 220, 96, 12);
    g.fill();
    g.strokeStyle = DARK;
    g.lineWidth = 6;
    roundRect(g, 402, 586, 220, 96, 12);
    g.stroke();
    g.fillStyle = DARK;
    g.font = '800 58px "Noto Sans Bengali", sans-serif';
    g.fillText("ফরিদপুর-ব", 512, 638);
    // bumper
    g.fillStyle = "#2c3a34";
    g.fillRect(0, 706, 1024, 54);
  });
}

function sideTexture(withDoorGap: boolean, primary: string) {
  return canvasTex(2048, 560, (g) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, 2048, 560);
    // window band
    const winY = 56;
    const winH = 196;
    const wins = 9;
    const margin = 90;
    const gap = 26;
    const ww = (2048 - margin * 2 - gap * (wins - 1)) / wins;
    for (let i = 0; i < wins; i++) {
      const x = margin + i * (ww + gap);
      // leave the front-most window out on the door side: the door sits there
      if (withDoorGap && i === wins - 1) continue;
      const grad = g.createLinearGradient(x, winY, x, winY + winH);
      grad.addColorStop(0, "#a8c8d2");
      grad.addColorStop(0.45, GLASS);
      grad.addColorStop(1, "#5d8896");
      g.fillStyle = grad;
      roundRect(g, x, winY, ww, winH, 16);
      g.fill();
      g.strokeStyle = "#31423a";
      g.lineWidth = 7;
      roundRect(g, x, winY, ww, winH, 16);
      g.stroke();
      // passenger silhouettes in a few windows
      if (i % 3 === 1) {
        g.fillStyle = "rgba(16,42,36,0.55)";
        g.beginPath();
        g.arc(x + ww / 2, winY + winH - 62, 34, 0, Math.PI * 2);
        g.fill();
        g.fillRect(x + ww / 2 - 44, winY + winH - 34, 88, 34);
      }
    }
    // livery: green band + gold stripe
    g.fillStyle = primary;
    g.fillRect(0, 300, 2048, 132);
    g.fillStyle = GOLD;
    g.fillRect(0, 432, 2048, 30);
    g.fillStyle = CREAM;
    g.font = '800 84px "Noto Sans Bengali", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("ফরিদপুর বাস সিমুলেটর", 1024, 370);
    // skirt
    g.fillStyle = "#e9e2cf";
    g.fillRect(0, 462, 2048, 98);
    // wheel arches (dark cut-outs drawn over the skirt)
    g.fillStyle = "#1d2521";
    for (const cx of [330, 1718]) {
      g.beginPath();
      g.arc(cx, 560, 128, Math.PI, 0);
      g.fill();
    }
  });
}

function rearTexture(primary: string) {
  return canvasTex(1024, 1280, (g) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, 1024, 1280);
    // rear window
    const grad = g.createLinearGradient(0, 90, 0, 430);
    grad.addColorStop(0, "#a8c8d2");
    grad.addColorStop(1, "#5d8896");
    g.fillStyle = grad;
    roundRect(g, 120, 90, 784, 340, 24);
    g.fill();
    g.strokeStyle = "#31423a";
    g.lineWidth = 10;
    roundRect(g, 120, 90, 784, 340, 24);
    g.stroke();
    g.fillStyle = DARK;
    g.font = '800 84px "Noto Sans Bengali", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("ফরিদপুর", 512, 560);
    g.fillStyle = primary;
    g.fillRect(0, 660, 1024, 170);
    g.fillStyle = GOLD;
    g.fillRect(0, 830, 1024, 34);
    g.fillStyle = CREAM;
    g.font = '700 62px "Noto Sans Bengali", sans-serif';
    g.fillText("নতুন বাস স্ট্যান্ড — আলিপুর", 512, 748);
    // plate
    g.fillStyle = "#ffffff";
    roundRect(g, 402, 930, 220, 96, 12);
    g.fill();
    g.strokeStyle = DARK;
    g.lineWidth = 6;
    roundRect(g, 402, 930, 220, 96, 12);
    g.stroke();
    g.fillStyle = DARK;
    g.font = '800 58px "Noto Sans Bengali", sans-serif';
    g.fillText("ফরিদপুর-ব", 512, 982);
    g.fillStyle = "#2c3a34";
    g.fillRect(0, 1196, 1024, 84);
  });
}

function doorTexture(primary: string) {
  return canvasTex(384, 1024, (g) => {
    g.fillStyle = CREAM;
    g.fillRect(0, 0, 384, 1024);
    // two glass leaves
    for (const x of [22, 202]) {
      const grad = g.createLinearGradient(0, 40, 0, 470);
      grad.addColorStop(0, "#a8c8d2");
      grad.addColorStop(1, "#5d8896");
      g.fillStyle = grad;
      roundRect(g, x, 40, 160, 430, 14);
      g.fill();
      g.strokeStyle = "#31423a";
      g.lineWidth = 8;
      roundRect(g, x, 40, 160, 430, 14);
      g.stroke();
    }
    g.fillStyle = primary;
    g.fillRect(0, 540, 384, 240);
    g.fillStyle = GOLD;
    g.fillRect(0, 780, 384, 30);
    g.fillStyle = "#e9e2cf";
    g.fillRect(0, 810, 384, 214);
    g.strokeStyle = "#31423a";
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(192, 0);
    g.lineTo(192, 1024);
    g.stroke();
    g.strokeRect(6, 6, 372, 1012);
  });
}

function dashTexture() {
  return canvasTex(1024, 256, (g) => {
    g.fillStyle = "#1c2420";
    g.fillRect(0, 0, 1024, 256);
    // instrument cluster (driver side, drawn left in texture space)
    g.fillStyle = "#0d120f";
    roundRect(g, 564, 28, 420, 200, 28);
    g.fill();
    // speedometer dial
    const cx = 847;
    const cy = 128;
    g.strokeStyle = "#e8e6da";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 82, Math.PI * 0.75, Math.PI * 2.25);
    g.stroke();
    g.fillStyle = "#e8e6da";
    g.font = "700 30px Inter, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let v = 0; v <= 100; v += 20) {
      const a = Math.PI * 0.75 + (v / 100) * Math.PI * 1.5;
      g.fillText(String(v), cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
    }
    g.font = "600 22px Inter, sans-serif";
    g.fillStyle = GOLD;
    g.fillText("km/h", cx, cy + 44);
    // fuel + temp mini dials
    for (const [x, label] of [
      [684, "FUEL"],
      [604, "TEMP"],
    ] as const) {
      g.strokeStyle = "#9fc4b2";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x, 128, 40, Math.PI * 0.8, Math.PI * 2.2);
      g.stroke();
      g.fillStyle = "#9fc4b2";
      g.font = "600 18px Inter, sans-serif";
      g.fillText(label, x, 190);
    }
    // centre stack: route sign + switches
    g.fillStyle = DARK;
    roundRect(g, 184, 40, 300, 84, 14);
    g.fill();
    g.fillStyle = GOLD;
    g.font = '800 52px "Noto Sans Bengali", sans-serif';
    g.fillText("আলিপুর", 334, 86);
    const cols = ["#c0392b", GOLD, GREEN, "#e8e6da", "#e8862e"];
    cols.forEach((col, i) => {
      g.fillStyle = col;
      roundRect(g, 204 + i * 56, 160, 40, 40, 8);
      g.fill();
    });
    // glove box line
    g.strokeStyle = "#39463f";
    g.lineWidth = 4;
    roundRect(g, 24, 48, 120, 160, 12);
    g.stroke();
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function plane(w: number, h: number, tex: THREE.Texture): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.9,
    }),
  );
  return mesh;
}

function treadTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = "#191d1b";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#262b28";
    for (let y = 0; y < 256; y += 22) {
      for (const x of [18, 74, 130, 186]) {
        g.save();
        g.translate(x + 22, y + 11);
        g.rotate(0.5);
        g.fillRect(-24, -6, 48, 12);
        g.restore();
      }
    }
    g.fillStyle = "rgba(0,0,0,0.55)";
    for (let y = 10; y < 256; y += 22) g.fillRect(0, y, 256, 4);
  });
}

function fabricTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = "#14532d";
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        g.fillStyle = (x + y) % 64 ? "rgba(242,183,5,0.16)" : "rgba(255,251,240,0.10)";
        g.beginPath();
        g.arc(x + 16, y + 16, 7, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  });
}

export function buildBus(primary = GREEN): BusModel {
  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  const body = new THREE.Group();
  group.add(body);

  const creamMat = new THREE.MeshPhysicalMaterial({
    color: 0xfffbf0,
    roughness: 0.34,
    clearcoat: 0.65,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.9,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x22302a, roughness: 0.72, envMapIntensity: 0.5 });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9dee2,
    metalness: 0.95,
    roughness: 0.22,
    envMapIntensity: 1.4,
  });
  const interiorMat = new THREE.MeshStandardMaterial({ color: 0x2a332e, roughness: 0.95 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9cdd8,
    roughness: 0.06,
    metalness: 0,
    transparent: true,
    opacity: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.6,
    side: THREE.DoubleSide,
  });

  const { length: L, width: W, height: H } = BUS;
  const floorY = 0.55;

  // No solid shell: the textured outer planes are backface-culled from
  // inside, so the cockpit sees out through the windshield and the driver
  // is visible through the glass from outside. Interior lining panels
  // (facing inward) close the cabin sides.
  const liningTex = canvasTex(1024, 256, (g) => {
    g.fillStyle = "#e8e2d0";
    g.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 9; i++) {
      const grad = g.createLinearGradient(0, 26, 0, 130);
      grad.addColorStop(0, "#bcd9e2");
      grad.addColorStop(1, "#7fa8b5");
      g.fillStyle = grad;
      roundRect(g, 34 + i * 108, 26, 84, 104, 10);
      g.fill();
      g.strokeStyle = "#31423a";
      g.lineWidth = 5;
      roundRect(g, 34 + i * 108, 26, 84, 104, 10);
      g.stroke();
    }
    g.fillStyle = primary;
    g.fillRect(0, 168, 1024, 40);
    g.fillStyle = "#f2b705";
    g.fillRect(0, 208, 1024, 10);
  });
  const liningMat = new THREE.MeshStandardMaterial({ map: liningTex, roughness: 0.9 });
  for (const sideSign of [-1, 1]) {
    const lining = new THREE.Mesh(
      new THREE.PlaneGeometry(L - 0.3, H - floorY - 0.15),
      liningMat,
    );
    lining.rotation.y = sideSign < 0 ? Math.PI / 2 : -Math.PI / 2;
    lining.position.set(sideSign * (W / 2 - 0.04), floorY + (H - floorY) / 2, 0);
    body.add(lining);
  }
  const rearLining = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - floorY), interiorMat);
  rearLining.position.set(0, floorY + (H - floorY) / 2, -L / 2 + 0.04);
  body.add(rearLining);
  // interior floor + ceiling so the cockpit is not hollow-looking
  const floor = box(W - 0.2, 0.08, L - 0.4, interiorMat, 0, floorY + 0.02, 0);
  floor.castShadow = false;
  body.add(floor);
  const ceiling = box(W - 0.2, 0.06, L - 0.4, interiorMat, 0, H - 0.12, 0);
  ceiling.castShadow = false;
  body.add(ceiling);
  // passenger seats hint (rows behind the driver)
  const seatTex = fabricTexture();
  seatTex.wrapS = seatTex.wrapT = THREE.RepeatWrapping;
  const seatMat = new THREE.MeshStandardMaterial({ map: seatTex, roughness: 0.94 });
  for (let row = 0; row < 7; row++) {
    for (const x of [-0.72, 0.72]) {
      const seat = box(0.95, 0.95, 0.55, seatMat, x, floorY + 0.55, 2.6 - row * 1.15);
      seat.castShadow = false;
      body.add(seat);
    }
  }

  // --- front ---------------------------------------------------------------
  const header = plane(W, 0.54, headerTexture());
  header.position.set(0, H - 0.27, L / 2 + 0.005);
  body.add(header);

  const frontLower = plane(W, 1.86, frontLowerTexture(primary));
  frontLower.position.set(0, 0.93, L / 2 + 0.005);
  body.add(frontLower);

  // split windshield (glass) between header and lower panel
  const shieldY = 2.26;
  const shieldH = 0.8;
  for (const x of [-W / 4 - 0.015, W / 4 + 0.015]) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W / 2 - 0.09, shieldH), glassMat);
    glass.position.set(x, shieldY, L / 2 + 0.01);
    body.add(glass);
  }
  // centre pillar + A pillars
  body.add(box(0.07, shieldH + 0.1, 0.07, darkMat, 0, shieldY, L / 2));
  for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) {
    const pillar = box(0.1, shieldH + 0.16, 0.1, darkMat, x, shieldY, L / 2 - 0.02);
    pillar.rotation.x = 0.06;
    body.add(pillar);
  }
  // wipers resting on the glass
  for (const x of [-0.62, 0.62]) {
    const wiper = box(0.025, 0.62, 0.02, darkMat, x, shieldY - 0.22, L / 2 + 0.035);
    wiper.rotation.z = x < 0 ? 0.16 : -0.16;
    body.add(wiper);
  }

  // headlights + indicators (3D lamps over the painted panel)
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xf5efcf,
    roughness: 0.25,
    emissive: 0xffe9a8,
    emissiveIntensity: 0.08,
  });
  const indicatorMatL = new THREE.MeshStandardMaterial({
    color: 0xe8862e,
    emissive: 0xe8862e,
    emissiveIntensity: 0.15,
  });
  const indicatorMatR = indicatorMatL.clone();
  for (const s of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.07, 24), lampMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(s * 0.86, 1.02, L / 2 + 0.03);
    body.add(lamp);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.03, 8, 24),
      chromeMat,
    );
    ring.position.set(s * 0.86, 1.02, L / 2 + 0.05);
    body.add(ring);
    const ind = box(0.3, 0.14, 0.05, s < 0 ? indicatorMatR : indicatorMatL, s * 1.08, 1.34, L / 2 + 0.03);
    body.add(ind);
  }

  // mirrors on arms
  const mirrorMat = new THREE.MeshStandardMaterial({
    color: 0xe8f2f6,
    metalness: 0.92,
    roughness: 0.08,
    envMapIntensity: 1.7,
    emissive: 0x22333c,
    emissiveIntensity: 0.35,
  });
  for (const s of [-1, 1]) {
    const arm = box(0.05, 0.05, 0.55, darkMat, s * (W / 2 + 0.18), 2.62, L / 2 - 0.1);
    arm.rotation.y = s * 0.5;
    body.add(arm);
    const housing = box(0.07, 0.44, 0.24, darkMat, s * (W / 2 + 0.42), 2.42, L / 2 + 0.06);
    body.add(housing);
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.46), mirrorMat);
    mirror.position.set(s * (W / 2 + 0.42), 2.42, L / 2 - 0.07);
    mirror.rotation.y = Math.PI; // faces the driver
    body.add(mirror);
  }

  // --- sides ---------------------------------------------------------------
  const sideH = H - 0.42;
  const sideY = 0.42 + sideH / 2;
  const rightSide = plane(L, sideH, sideTexture(false, primary));
  rightSide.rotation.y = -Math.PI / 2; // faces -X (driver side)
  rightSide.position.set(-W / 2 - 0.005, sideY, 0);
  body.add(rightSide);

  const leftSide = plane(L, sideH, sideTexture(true, primary));
  leftSide.rotation.y = Math.PI / 2; // faces +X (door side)
  leftSide.position.set(W / 2 + 0.005, sideY, 0);
  body.add(leftSide);

  // door: front leaf on the +X side, hinged at its front edge
  const doorPivot = new THREE.Group();
  doorPivot.position.set(W / 2 + 0.02, 0, L / 2 - 0.55);
  const door = plane(1.15, 2.35, doorTexture(primary));
  door.rotation.y = Math.PI / 2;
  door.position.set(0, 1.62, -0.575);
  door.castShadow = true;
  doorPivot.add(door);
  body.add(doorPivot);
  // dark doorway revealed when open
  const doorway = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 2.35),
    new THREE.MeshStandardMaterial({ color: 0x141a17, roughness: 1 }),
  );
  doorway.rotation.y = Math.PI / 2;
  doorway.position.set(W / 2 - 0.04, 1.62, L / 2 - 1.125);
  body.add(doorway);
  // entry steps
  body.add(box(0.34, 0.09, 1.1, darkMat, W / 2 + 0.1, 0.32, L / 2 - 1.125));
  body.add(box(0.24, 0.09, 1.1, darkMat, W / 2 + 0.05, 0.52, L / 2 - 1.125));

  // --- rear ----------------------------------------------------------------
  const rear = plane(W, H - 0.1, rearTexture(primary));
  rear.rotation.y = Math.PI;
  rear.position.set(0, H / 2 + 0.05, -L / 2 - 0.005);
  body.add(rear);
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb02020,
    emissive: 0xd42a2a,
    emissiveIntensity: 0.25,
  });
  for (const s of [-1, 1]) {
    body.add(box(0.2, 0.55, 0.06, tailMat, s * (W / 2 - 0.22), 1.05, -L / 2 - 0.03));
  }

  // roof + AC pod
  body.add(box(W - 0.16, 0.1, L - 0.3, creamMat, 0, H + 0.03, 0));
  const ac = box(1.5, 0.26, 4.6, new THREE.MeshStandardMaterial({ color: 0xe6e0cd, roughness: 0.7 }), 0, H + 0.2, -0.4);
  body.add(ac);
  for (let i = 0; i < 6; i++) {
    body.add(box(1.34, 0.05, 0.3, darkMat, 0, H + 0.34, -2.3 + i * 0.76));
  }

  // --- wheels --------------------------------------------------------------
  const treadTex = treadTexture();
  treadTex.wrapS = treadTex.wrapT = THREE.RepeatWrapping;
  treadTex.repeat.set(6, 1);
  const tyreMat = new THREE.MeshStandardMaterial({
    map: treadTex,
    bumpMap: treadTex,
    bumpScale: 0.8,
    roughness: 0.96,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0xd6d0ba,
    metalness: 0.85,
    roughness: 0.3,
    envMapIntensity: 1.2,
  });
  const wheelSpinners: THREE.Object3D[] = [];
  function wheel(width: number): THREE.Group {
    const spinner = new THREE.Group();
    const tyre = new THREE.Mesh(
      new THREE.CylinderGeometry(BUS.wheelRadius, BUS.wheelRadius, width, 28),
      tyreMat,
    );
    tyre.rotation.z = Math.PI / 2;
    tyre.castShadow = true;
    spinner.add(tyre);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, width + 0.03, 18), hubMat);
    hub.rotation.z = Math.PI / 2;
    spinner.add(hub);
    for (let i = 0; i < 6; i++) {
      const spoke = box(width + 0.04, 0.09, 0.8, hubMat);
      spoke.rotation.x = (i / 6) * Math.PI;
      spinner.add(spoke);
    }
    wheelSpinners.push(spinner);
    return spinner;
  }
  const frontZ = BUS.wheelbase / 2 + 0.4;
  const rearZ = -BUS.wheelbase / 2 + 0.4;
  const frontWheelR = new THREE.Group(); // driver side (-X)
  frontWheelR.position.set(-W / 2 + 0.16, BUS.wheelRadius, frontZ);
  frontWheelR.add(wheel(0.34));
  group.add(frontWheelR);
  const frontWheelL = new THREE.Group(); // door side (+X)
  frontWheelL.position.set(W / 2 - 0.16, BUS.wheelRadius, frontZ);
  frontWheelL.add(wheel(0.34));
  group.add(frontWheelL);
  for (const s of [-1, 1]) {
    const rearWheel = wheel(0.52);
    rearWheel.position.set(s * (W / 2 - 0.2), BUS.wheelRadius, rearZ);
    group.add(rearWheel);
  }
  // mudguards hint: dark boxes above wheels
  for (const [x, z] of [
    [-W / 2 + 0.1, frontZ],
    [W / 2 - 0.1, frontZ],
    [-W / 2 + 0.1, rearZ],
    [W / 2 - 0.1, rearZ],
  ] as const) {
    body.add(box(0.24, 0.5, 1.3, darkMat, x, 0.72, z));
  }

  // 3D bumpers + wheel-arch trims + exhaust + mudflaps
  body.add(box(W - 0.1, 0.34, 0.22, darkMat, 0, 0.42, L / 2 + 0.1));
  body.add(box(W - 0.1, 0.34, 0.22, darkMat, 0, 0.42, -L / 2 - 0.1));
  body.add(box(W - 0.3, 0.07, 0.05, chromeMat, 0, 0.6, L / 2 + 0.2));
  for (const [x, z] of [
    [-W / 2 - 0.02, frontZ],
    [W / 2 + 0.02, frontZ],
    [-W / 2 - 0.02, rearZ],
    [W / 2 + 0.02, rearZ],
  ] as const) {
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.055, 8, 22, Math.PI),
      darkMat,
    );
    arch.position.set(x, 0.5, z);
    arch.rotation.y = Math.PI / 2;
    arch.castShadow = true;
    body.add(arch);
    body.add(box(0.05, 0.5, 0.55, darkMat, x, 0.28, z - 0.72));
  }
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.7, 12), chromeMat);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(-0.85, 0.32, -L / 2 - 0.3);
  body.add(exhaust);

  // --- cockpit -------------------------------------------------------------
  const dashTopTex = canvasTex(512, 128, (g) => {
    g.fillStyle = "#232b26";
    g.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 4200; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * 512, Math.random() * 128, 2, 2);
    }
    g.fillStyle = "#121714";
    for (const x of [52, 150, 330, 428]) {
      for (let s = 0; s < 4; s++) g.fillRect(x, 34 + s * 15, 58, 6);
    }
  });
  const dash = box(
    W - 0.24,
    0.5,
    0.62,
    new THREE.MeshStandardMaterial({ map: dashTopTex, roughness: 0.92 }),
    0,
    1.48,
    L / 2 - 0.62,
  );
  dash.castShadow = false;
  body.add(dash);
  const dashFace = plane(W - 0.3, 0.55, dashTexture());
  dashFace.rotation.y = Math.PI; // faces the driver
  dashFace.position.set(0, 1.52, L / 2 - 0.94);
  body.add(dashFace);
  // engine hump beside driver (typical BD city bus)
  body.add(box(0.85, 0.62, 1.5, interiorMat, 0.45, floorY + 0.31, L / 2 - 1.35));
  // driver seat
  const driverSeat = box(0.62, 1.05, 0.6, seatMat, -0.72, floorY + 0.62, L / 2 - 2.6);
  driverSeat.castShadow = false;
  body.add(driverSeat);

  // steering column + wheel (right-hand drive)
  const steeringTilt = new THREE.Group();
  steeringTilt.position.set(-0.7, 1.62, L / 2 - 1.18);
  steeringTilt.rotation.x = -0.42;
  const steeringWheel = new THREE.Group();
  steeringTilt.add(steeringWheel);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.235, 0.025, 10, 36),
    new THREE.MeshStandardMaterial({ color: 0x1a201d, roughness: 0.48, envMapIntensity: 0.7 }),
  );
  steeringWheel.add(rim);
  for (const a of [Math.PI / 2, Math.PI / 2 + 2.2, Math.PI / 2 - 2.2]) {
    const spoke = box(0.045, 0.22, 0.03, darkMat, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0);
    spoke.rotation.z = a - Math.PI / 2;
    steeringWheel.add(spoke);
  }
  const hornPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.05, 20),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(primary), roughness: 0.6 }),
  );
  hornPad.rotation.x = Math.PI / 2;
  steeringWheel.add(hornPad);
  body.add(steeringTilt);
  const column = box(0.07, 0.07, 0.55, darkMat, -0.7, 1.52, L / 2 - 0.98);
  column.rotation.x = 0.42;
  body.add(column);

  // speedometer needle over the dial drawn in the dash texture.
  // Dash face spans x [-1.1, 1.1]; dial centre in texture u=180/1024.
  const needlePivot = new THREE.Group();
  needlePivot.position.set(-0.72, 1.52, L / 2 - 0.96);
  const needle = box(0.016, 0.15, 0.01, new THREE.MeshBasicMaterial({ color: 0xf2b705 }), 0, 0.06, 0);
  needle.castShadow = false;
  needlePivot.add(needle);
  body.add(needlePivot);

  // interior route board above windshield, readable from the seat
  const innerBoard = plane(0.62, 0.17, canvasTex(640, 168, (g) => {
    g.fillStyle = DARK;
    g.fillRect(0, 0, 640, 168);
    g.fillStyle = GOLD;
    g.font = '800 104px "Noto Sans Bengali", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("আলিপুর", 320, 90);
  }));
  innerBoard.rotation.y = Math.PI;
  innerBoard.position.set(0.86, 2.94, L / 2 - 0.22);
  body.add(innerBoard);

  // --- headlights (real spotlights, toggled by daylight) -------------------
  function headlight(x: number): THREE.SpotLight {
    const spot = new THREE.SpotLight(0xffe6b0, 0, 90, 0.42, 0.55, 1.1);
    spot.position.set(x, 1.05, L / 2 + 0.1);
    spot.target.position.set(x * 1.6, 0, L / 2 + 42);
    body.add(spot);
    body.add(spot.target);
    return spot;
  }
  const headlightR = headlight(-0.86);
  const headlightL = headlight(0.86);

  return {
    group,
    body,
    frontWheelL,
    frontWheelR,
    wheelSpinners,
    doorPivot,
    steeringWheel,
    speedNeedle: needlePivot,
    headlightL,
    headlightR,
    lampMat,
    tailMat,
    indicatorMatL,
    indicatorMatR,
    setDoor: (open01: number) => {
      // swing outward-forward like a folding city-bus door
      doorPivot.rotation.y = -open01 * 1.85;
    },
  };
}
