import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Procedural people for Phase 2 stops: waiting passengers with varied
 * Bangladeshi clothing (shirt/pant, panjabi, sari, salwar-kameez with
 * scarf, student uniform with backpack, lungi). Each person is ONE merged
 * vertex-coloured mesh (one draw call), built from rounded primitives so
 * they read as people at game distance, not placeholder blocks.
 */

const SKIN = [0x8a5a3b, 0x9c6b45, 0x7a4e32, 0xa97a52, 0x6f452c];
const SHIRTS = [0x2e6da4, 0xc0392b, 0x27ae60, 0xf39c12, 0x7d3c98, 0xecf0f1, 0x16a085, 0xd35400, 0x34495e, 0xe91e63];
const PANTS = [0x2c3e50, 0x4a4a4a, 0x6b5b3e, 0x1a3a4a, 0x5d4037];
const SARIS = [0xc2185b, 0x7b1fa2, 0x00838f, 0xe65100, 0x2e7d32, 0xad1457, 0x4527a0];
const SCARVES = [0xf8bbd0, 0xbbdefb, 0xc8e6c9, 0xfff9c4, 0xd1c4e9, 0xffccbc];
const HAIR = [0x14100d, 0x241a12, 0x2e2018, 0x3a3a3a];

export type PersonKind = "man" | "woman" | "student" | "elder";

interface Part {
  geo: THREE.BufferGeometry;
  color: number;
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

function coloured(part: Part): THREE.BufferGeometry {
  const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo;
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(part.x ?? 0, part.y ?? 0, part.z ?? 0),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0),
    ),
    new THREE.Vector3(part.sx ?? 1, part.sy ?? 1, part.sz ?? 1),
  );
  geo.applyMatrix4(m);
  const count = geo.getAttribute("position").count;
  const c = new THREE.Color(part.color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute("uv");
  return geo;
}

const personMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  envMapIntensity: 0.35,
});

export interface Person {
  group: THREE.Group;
  kind: PersonKind;
  height: number;
  phase: number;
}

/**
 * Build one person, feet at y=0, facing +Z. `rand` is a seeded 0..1 source.
 * Height 1.5–1.78 m. Idle sway/walk bob is applied by the caller.
 */
export function buildPerson(rand: () => number): Person {
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
  const roll = rand();
  const kind: PersonKind =
    roll < 0.42 ? "man" : roll < 0.72 ? "woman" : roll < 0.9 ? "student" : "elder";
  const skin = pick(SKIN);
  const hair = kind === "elder" ? 0xb8b8b8 : pick(HAIR);
  const height =
    kind === "student" ? 1.42 + rand() * 0.22 : 1.55 + rand() * 0.23;
  const s = height / 1.7; // scale factor around a 1.7 m reference
  const parts: Part[] = [];

  const legTop = 0.86 * s;
  const hipY = legTop;
  const shoulderY = 1.42 * s;
  const headY = 1.58 * s;

  // --- legs / lower garment ---
  if (kind === "woman") {
    // sari or salwar: a tapered skirt cone to the ankles
    const sari = rand() < 0.55;
    const lower = sari ? pick(SARIS) : pick(SHIRTS);
    parts.push({
      geo: new THREE.CylinderGeometry(0.155 * s, 0.21 * s, legTop, 12),
      color: lower,
      y: legTop / 2,
      sz: 0.82,
    });
    // torso blouse / kameez
    parts.push({
      geo: new THREE.CapsuleGeometry(0.165 * s, 0.34 * s, 4, 12),
      color: sari ? pick(SARIS) : lower,
      y: (hipY + shoulderY) / 2 + 0.02,
      sz: 0.78,
    });
    if (sari) {
      // sari drape over one shoulder
      parts.push({
        geo: new THREE.BoxGeometry(0.13 * s, 0.52 * s, 0.05),
        color: lower,
        x: 0.09 * s,
        y: (hipY + shoulderY) / 2 + 0.08,
        z: 0.13 * s,
        rz: 0.5,
      });
    }
  } else if (kind === "elder" && rand() < 0.6) {
    // lungi + panjabi
    parts.push({
      geo: new THREE.CylinderGeometry(0.17 * s, 0.2 * s, legTop * 0.92, 12),
      color: pick([0x546e7a, 0x6d4c41, 0x455a64, 0x795548]),
      y: (legTop * 0.92) / 2 + 0.06 * s,
      sz: 0.85,
    });
    parts.push({
      geo: new THREE.CapsuleGeometry(0.175 * s, 0.42 * s, 4, 12),
      color: pick([0xf5f0e1, 0xe8e0cc, 0xd7e3d0, 0xf3e5f5]),
      y: (hipY + shoulderY) / 2,
      sz: 0.8,
    });
  } else {
    // trousers: two legs + shoes
    const pant = kind === "student" ? pick([0x243447, 0x37474f, 0x4e342e]) : pick(PANTS);
    for (const side of [-1, 1]) {
      parts.push({
        geo: new THREE.CapsuleGeometry(0.072 * s, legTop - 0.22 * s, 3, 10),
        color: pant,
        x: side * 0.095 * s,
        y: legTop / 2,
      });
      parts.push({
        geo: new THREE.BoxGeometry(0.1 * s, 0.06 * s, 0.24 * s),
        color: 0x26221f,
        x: side * 0.095 * s,
        y: 0.03 * s,
        z: 0.045 * s,
      });
    }
    // shirt / panjabi / uniform torso
    const torso =
      kind === "student"
        ? pick([0xffffff, 0xe3f2fd, 0xe8f5e9])
        : rand() < 0.3
          ? pick([0xf5f0e1, 0xdcedc8, 0xffe0b2])
          : pick(SHIRTS);
    parts.push({
      geo: new THREE.CapsuleGeometry(0.175 * s, 0.36 * s, 4, 12),
      color: torso,
      y: (hipY + shoulderY) / 2 + 0.02,
      sz: 0.8,
    });
    if (kind === "student") {
      // backpack
      parts.push({
        geo: new THREE.BoxGeometry(0.3 * s, 0.42 * s, 0.16 * s),
        color: pick(SHIRTS),
        y: (hipY + shoulderY) / 2 + 0.04,
        z: -0.2 * s,
      });
    }
  }

  // --- arms (slightly angled down, skin forearms) ---
  const sleeve =
    kind === "woman" ? parts[1].color : kind === "elder" ? 0xf5f0e1 : pick(SHIRTS);
  for (const side of [-1, 1]) {
    parts.push({
      geo: new THREE.CapsuleGeometry(0.055 * s, 0.3 * s, 3, 9),
      color: sleeve,
      x: side * 0.225 * s,
      y: shoulderY - 0.2 * s,
      rz: side * 0.16,
    });
    parts.push({
      geo: new THREE.CapsuleGeometry(0.045 * s, 0.24 * s, 3, 9),
      color: skin,
      x: side * 0.27 * s,
      y: shoulderY - 0.52 * s,
      rz: side * 0.1,
    });
  }
  // shopping bag in one hand for some
  if (rand() < 0.35) {
    parts.push({
      geo: new THREE.BoxGeometry(0.24 * s, 0.3 * s, 0.1 * s),
      color: pick([0xf2b705, 0xe0e0e0, 0x8bc34a, 0xff7043]),
      x: 0.31 * s,
      y: shoulderY - 0.78 * s,
    });
  }

  // --- head, hair, scarf/cap ---
  parts.push({
    geo: new THREE.SphereGeometry(0.115 * s, 16, 12),
    color: skin,
    y: headY,
    sy: 1.12,
  });
  if (kind === "woman" && rand() < 0.5) {
    // headscarf: shell over the top/back of the head + fall to shoulders
    const scarf = pick(SCARVES);
    parts.push({
      geo: new THREE.SphereGeometry(0.132 * s, 16, 12),
      color: scarf,
      y: headY + 0.022 * s,
      z: -0.028 * s,
      sy: 1.14,
    });
    parts.push({
      geo: new THREE.CylinderGeometry(0.15 * s, 0.19 * s, 0.3 * s, 12, 1, true),
      color: scarf,
      y: headY - 0.17 * s,
      z: -0.02 * s,
    });
    // face opening: re-add a skin disc at the front
    parts.push({
      geo: new THREE.SphereGeometry(0.104 * s, 14, 10),
      color: skin,
      y: headY - 0.005 * s,
      z: 0.038 * s,
      sy: 1.1,
    });
  } else {
    // hair cap
    parts.push({
      geo: new THREE.SphereGeometry(0.121 * s, 16, 10),
      color: hair,
      y: headY + 0.028 * s,
      z: -0.018 * s,
      sy: 1.05,
      sz: 1.02,
    });
    if (kind === "elder" && rand() < 0.5) {
      // prayer cap (tupi)
      parts.push({
        geo: new THREE.CylinderGeometry(0.105 * s, 0.115 * s, 0.07 * s, 14),
        color: 0xf7f3e8,
        y: headY + 0.115 * s,
      });
    }
    if (kind === "elder") {
      // white beard
      parts.push({
        geo: new THREE.SphereGeometry(0.085 * s, 12, 9),
        color: 0xd8d8d8,
        y: headY - 0.085 * s,
        z: 0.045 * s,
        sy: 1.25,
      });
    }
  }

  const merged = mergeGeometries(parts.map(coloured), false);
  const mesh = new THREE.Mesh(merged, personMat);
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return { group, kind, height, phase: rand() * Math.PI * 2 };
}

/** Simple seated figure (torso + head) for passengers visible in the bus. */
export function buildSeatedPerson(rand: () => number): THREE.Group {
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
  const skin = pick(SKIN);
  const woman = rand() < 0.35;
  const parts: Part[] = [
    {
      geo: new THREE.CapsuleGeometry(0.16, 0.3, 4, 10),
      color: woman ? pick(SARIS) : pick(SHIRTS),
      y: 0.32,
      sz: 0.8,
    },
    { geo: new THREE.SphereGeometry(0.11, 14, 10), color: skin, y: 0.72, sy: 1.12 },
    {
      geo: new THREE.SphereGeometry(0.116, 14, 9),
      color: woman && rand() < 0.5 ? pick(SCARVES) : pick(HAIR),
      y: 0.75,
      z: -0.018,
      sy: 1.05,
    },
  ];
  const mesh = new THREE.Mesh(mergeGeometries(parts.map(coloured), false), personMat);
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}
