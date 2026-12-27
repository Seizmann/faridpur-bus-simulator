import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Procedural Faridpur roadside environment: buildings with shopfronts,
 * trees, streetlights, electric poles + wires, signs, billboards, tea
 * stalls, rickshaws, fields and ponds. No external assets — every texture
 * is drawn on a canvas at load.
 *
 * Placement rule (the "buildings in the middle of the road" fix): every
 * object is checked against the ENTIRE route polyline, not just the
 * segment it was scattered from. The route loops near itself (bus
 * terminal, Alipur return leg), so an offset from one leg can land on
 * another. Buildings use exact footprint (OBB) to polyline distance;
 * the audit counts violations and the scene exposes it for tests.
 */

export type Quality = "high" | "medium" | "low";

export interface EnvCollider {
  x: number;
  z: number;
  r: number;
}

export interface EnvAudit {
  checked: number;
  violations: number;
  minClearanceM: number;
  buildings: number;
  trees: number;
  props: number;
}

export interface StopAnchor {
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  arc: number;
}

export interface Environment {
  group: THREE.Group;
  colliders: EnvCollider[];
  audit: EnvAudit;
  buildingMats: THREE.MeshStandardMaterial[];
  lampHeadMat: THREE.MeshStandardMaterial;
  lightPoolMat: THREE.MeshBasicMaterial;
  cloudMat: THREE.ShaderMaterial;
  update: (dt: number, focus: THREE.Vector3) => void;
}

interface EnvArgs {
  curve: THREE.CatmullRomCurve3;
  samplePoints: THREE.Vector3[];
  sampleArc: number[];
  routeLength: number;
  stopAnchors: StopAnchor[];
  sampleAtArc: (arc: number) => { point: THREE.Vector3; tangent: THREE.Vector3 };
  quality: Quality;
  roadWidth: number;
  shoulderWidth: number;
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

let rnd = mulberry32(20261227);
const rr = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];

function canvasTex(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  repeat = false,
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function noiseSpeckle(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  alpha: number,
  seed: number,
) {
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const v = Math.floor(r() * 255);
    g.fillStyle = `rgba(${v},${v},${v},${alpha * (0.4 + r() * 0.6)})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2.4, 1 + r() * 2.4);
  }
}

// --- road / verge / ground textures ---------------------------------------

export function roadTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const S = 512;
  const draw = (g: CanvasRenderingContext2D, bumpOnly: boolean) => {
    const r = mulberry32(11);
    g.fillStyle = bumpOnly ? "#808080" : "#34383c";
    g.fillRect(0, 0, S, S);
    // large tonal patches (repairs, tar seams)
    for (let i = 0; i < 26; i++) {
      const x = r() * S;
      const y = r() * S;
      const w = 40 + r() * 190;
      const h = 26 + r() * 120;
      g.fillStyle = bumpOnly
        ? `rgba(${100 + r() * 60},${100 + r() * 60},${100 + r() * 60},0.35)`
        : r() < 0.5
          ? "rgba(24,26,29,0.28)"
          : "rgba(84,88,92,0.20)";
      g.fillRect(x, y, w, h);
    }
    // aggregate speckle, multi-scale
    for (let i = 0; i < 15000; i++) {
      const v = 34 + Math.floor(r() * 62);
      g.fillStyle = bumpOnly
        ? `rgb(${90 + r() * 90},${90 + r() * 90},${90 + r() * 90})`
        : `rgb(${v},${v + 3},${v + 6})`;
      g.fillRect(r() * S, r() * S, 1.6, 1.6);
    }
    for (let i = 0; i < 900; i++) {
      const v = 70 + Math.floor(r() * 70);
      g.fillStyle = bumpOnly ? "#a8a8a8" : `rgb(${v},${v},${v - 4})`;
      g.fillRect(r() * S, r() * S, 2.6, 2.2);
    }
    // tyre-polished wheel tracks (two lanes, left-hand traffic)
    if (!bumpOnly) {
      for (const cx of [S * 0.27, S * 0.4, S * 0.6, S * 0.73]) {
        const grad = g.createLinearGradient(cx - 26, 0, cx + 26, 0);
        grad.addColorStop(0, "rgba(18,19,21,0)");
        grad.addColorStop(0.5, "rgba(18,19,21,0.34)");
        grad.addColorStop(1, "rgba(18,19,21,0)");
        g.fillStyle = grad;
        g.fillRect(cx - 26, 0, 52, S);
      }
    }
    // cracks
    g.strokeStyle = bumpOnly ? "rgba(40,40,40,0.8)" : "rgba(16,17,19,0.55)";
    for (let i = 0; i < 14; i++) {
      g.lineWidth = 0.8 + r() * 1.4;
      g.beginPath();
      let x = r() * S;
      let y = r() * S;
      g.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (r() - 0.5) * 70;
        y += r() * 46;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    if (!bumpOnly) {
      // worn white edge lines
      for (const x of [16, S - 26]) {
        g.fillStyle = "rgba(232,230,218,0.92)";
        g.fillRect(x, 0, 10, S);
        for (let i = 0; i < 260; i++) {
          g.fillStyle = `rgba(52,56,60,${0.25 + r() * 0.6})`;
          g.fillRect(x + r() * 10, r() * S, 2.4, 3.4);
        }
      }
      // worn gold centre dash (one dash per tile length)
      g.fillStyle = "rgba(242,183,5,0.95)";
      g.fillRect(S / 2 - 6, 34, 12, 190);
      for (let i = 0; i < 320; i++) {
        g.fillStyle = `rgba(52,56,60,${0.2 + r() * 0.65})`;
        g.fillRect(S / 2 - 6 + r() * 12, 34 + r() * 190, 2.6, 3.6);
      }
      // dust / dirt creeping in from the edges
      for (const [x0, dir] of [
        [0, 1],
        [S, -1],
      ] as const) {
        const grad = g.createLinearGradient(x0, 0, x0 + dir * 74, 0);
        grad.addColorStop(0, "rgba(122,104,76,0.5)");
        grad.addColorStop(1, "rgba(122,104,76,0)");
        g.fillStyle = grad;
        g.fillRect(Math.min(x0, x0 + dir * 74), 0, 74, S);
      }
    }
  };
  const map = canvasTex(S, S, (g) => draw(g, false), true);
  const bump = canvasTex(S, S, (g) => draw(g, true), true);
  bump.colorSpace = THREE.NoColorSpace;
  return { map, bump };
}

/** Paved shoulder + sidewalk slabs at the edges, dirt/grass verge outside. */
export function vergeTexture(): THREE.CanvasTexture {
  const S = 512;
  return canvasTex(
    S,
    S,
    (g) => {
      const r = mulberry32(23);
      g.fillStyle = "#6d7a52"; // grass verge base
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 9000; i++) {
        const greens = ["#5c6e44", "#7d8f5c", "#67784c", "#8a9a64", "#77683f"];
        g.fillStyle = greens[Math.floor(r() * greens.length)];
        g.fillRect(r() * S, r() * S, 2.2, 3.2);
      }
      // dirt band next to the asphalt (centre of the ribbon is under road)
      const dirt = g.createLinearGradient(S * 0.16, 0, S * 0.84, 0);
      dirt.addColorStop(0, "rgba(133,112,80,0)");
      dirt.addColorStop(0.24, "rgba(133,112,80,0.95)");
      dirt.addColorStop(0.76, "rgba(133,112,80,0.95)");
      dirt.addColorStop(1, "rgba(133,112,80,0)");
      g.fillStyle = dirt;
      g.fillRect(S * 0.16, 0, S * 0.68, S);
      for (let i = 0; i < 5000; i++) {
        const v = 96 + Math.floor(r() * 70);
        g.fillStyle = `rgba(${v + 26},${v},${v - 34},0.8)`;
        g.fillRect(S * 0.2 + r() * S * 0.6, r() * S, 2.4, 2.4);
      }
      // concrete sidewalk slabs just outside the asphalt edge line
      for (const x0 of [S * 0.185, S * 0.755]) {
        g.fillStyle = "#9a978c";
        g.fillRect(x0, 0, S * 0.06, S);
        for (let i = 0; i < 2600; i++) {
          const v = 128 + Math.floor(r() * 56);
          g.fillStyle = `rgb(${v},${v - 2},${v - 10})`;
          g.fillRect(x0 + r() * S * 0.06, r() * S, 2, 2);
        }
        g.fillStyle = "rgba(52,50,44,0.85)";
        for (let y = 0; y < S; y += 64) g.fillRect(x0, y, S * 0.06, 3);
        // kerb face highlight
        g.fillStyle = "rgba(226,222,206,0.9)";
        g.fillRect(x0 + (x0 < S / 2 ? S * 0.06 - 4 : 0), 0, 4, S);
      }
    },
    true,
  );
}

export function groundTexture(): THREE.CanvasTexture {
  const S = 1024;
  return canvasTex(
    S,
    S,
    (g) => {
      const r = mulberry32(37);
      g.fillStyle = "#71835a";
      g.fillRect(0, 0, S, S);
      // big soft tonal blobs so the plain never reads as flat colour
      for (let i = 0; i < 240; i++) {
        const x = r() * S;
        const y = r() * S;
        const rad = 30 + r() * 150;
        const cols = ["#7f955f", "#64784e", "#86985e", "#75875a", "#6b7d4b", "#8b9a5f"];
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        const col = cols[Math.floor(r() * cols.length)];
        grad.addColorStop(0, col + "cc");
        grad.addColorStop(1, col + "00");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
      }
      // dry / dirt patches
      for (let i = 0; i < 70; i++) {
        const x = r() * S;
        const y = r() * S;
        const rad = 14 + r() * 70;
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, "rgba(150,128,84,0.5)");
        grad.addColorStop(1, "rgba(150,128,84,0)");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 26000; i++) {
        const greens = ["#5c6e44", "#7d8f5c", "#67784c", "#93a56b", "#55663e"];
        g.fillStyle = greens[Math.floor(r() * greens.length)];
        g.fillRect(r() * S, r() * S, 2, 3.4);
      }
    },
    true,
  );
}

function barkTexture(): THREE.CanvasTexture {
  return canvasTex(
    128,
    256,
    (g) => {
      const r = mulberry32(41);
      g.fillStyle = "#5a4632";
      g.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 90; i++) {
        const x = r() * 128;
        g.strokeStyle = r() < 0.5 ? "rgba(38,28,18,0.7)" : "rgba(122,98,70,0.6)";
        g.lineWidth = 1 + r() * 3;
        g.beginPath();
        g.moveTo(x, -6);
        g.bezierCurveTo(x + (r() - 0.5) * 16, 80, x + (r() - 0.5) * 16, 170, x + (r() - 0.5) * 10, 262);
        g.stroke();
      }
      noiseSpeckle(g, 128, 256, 900, 0.16, 43);
    },
    true,
  );
}

function puffTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    const r = mulberry32(53);
    for (let i = 0; i < 46; i++) {
      const x = 128 + (r() - 0.5) * 130;
      const y = 138 + (r() - 0.5) * 74;
      const rad = 22 + r() * 52;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, "rgba(255,255,255,0.16)");
      grad.addColorStop(0.7, "rgba(255,255,255,0.07)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// --- building facades -------------------------------------------------------

const SHOP_NAMES: [string, string][] = [
  ["মা স্টোর", "MA STORE"],
  ["ভাই ভাই টি স্টল", "TEA STALL"],
  ["রহিম মোবাইল সার্ভিসিং", "MOBILE SERVICE"],
  ["ফরিদপুর ফার্মেসি", "PHARMACY"],
  ["আল-আমিন হোটেল", "HOTEL"],
  ["সিটি কনফেকশনারি", "CONFECTIONERY"],
  ["জুয়েল গার্মেন্টস", "GARMENTS"],
  ["নিউ স্টার ইলেকট্রনিক্স", "ELECTRONICS"],
];

interface FacadeVariant {
  wall: string;
  trim: string;
  signBg: string;
  shop: number;
  seed: number;
}

const FACADE_VARIANTS: FacadeVariant[] = [
  { wall: "#e6dcc4", trim: "#0b6e4f", signBg: "#0b6e4f", shop: 0, seed: 101 },
  { wall: "#d9c8ae", trim: "#8a4b2a", signBg: "#b03a2e", shop: 2, seed: 202 },
  { wall: "#cfd8c8", trim: "#31556b", signBg: "#1d4e6b", shop: 4, seed: 303 },
  { wall: "#e8e2d2", trim: "#7a5a1e", signBg: "#102a24", shop: 6, seed: 404 },
];

function facadeTextures(v: FacadeVariant): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 1024;
  const FW = 768; // facade region; roof atlas strip on the right
  const shopH = 190;
  const drawInto = (g: CanvasRenderingContext2D, emissive: boolean) => {
    const r = mulberry32(v.seed);
    g.fillStyle = emissive ? "#000000" : v.wall;
    g.fillRect(0, 0, W, H);
    if (!emissive) {
      // plaster variation + rain streaks + grime at the base
      for (let i = 0; i < 130; i++) {
        g.fillStyle = `rgba(${120 + r() * 90},${105 + r() * 80},${80 + r() * 60},${0.05 + r() * 0.09})`;
        g.fillRect(r() * FW, r() * H, 30 + r() * 190, 20 + r() * 130);
      }
      for (let i = 0; i < 46; i++) {
        const x = r() * FW;
        const grad = g.createLinearGradient(0, r() * 300, 0, 500 + r() * 480);
        grad.addColorStop(0, "rgba(70,66,54,0.20)");
        grad.addColorStop(1, "rgba(70,66,54,0)");
        g.fillStyle = grad;
        g.fillRect(x, 0, 3 + r() * 9, H);
      }
      noiseSpeckle(g, FW, H, 7000, 0.07, v.seed + 1);
      const base = g.createLinearGradient(0, H - 260, 0, H);
      base.addColorStop(0, "rgba(60,56,44,0)");
      base.addColorStop(1, "rgba(60,56,44,0.34)");
      g.fillStyle = base;
      g.fillRect(0, H - 260, FW, 260);
    }
    // upper floors: window grid with frames, glass, AC units, balconies
    const floors = 6;
    const cols = 6;
    const topY = 44;
    const floorH = (H - shopH - topY) / floors;
    for (let f = 0; f < floors; f++) {
      const y0 = topY + f * floorH;
      if (!emissive) {
        g.fillStyle = "rgba(0,0,0,0.13)";
        g.fillRect(0, y0 + floorH - 7, FW, 7); // floor slab shadow line
        g.fillStyle = v.trim;
        g.fillRect(0, y0, FW, 5);
      }
      for (let cix = 0; cix < cols; cix++) {
        const cx = ((cix + 0.5) / cols) * FW;
        const ww = 68;
        const wh = floorH * 0.58;
        const x = cx - ww / 2;
        const y = y0 + floorH * 0.16;
        const lit = r() < 0.42;
        if (emissive) {
          if (lit) {
            g.fillStyle = r() < 0.8 ? "#ffc978" : "#cfe4ff";
            g.fillRect(x + 5, y + 5, ww - 10, wh - 10);
          }
          continue;
        }
        // frame + sill
        g.fillStyle = "#f2eee0";
        g.fillRect(x - 6, y - 6, ww + 12, wh + 12);
        g.fillStyle = "#8f8a7a";
        g.fillRect(x - 9, y + wh + 6, ww + 18, 8);
        // glass with sky reflection variation
        const grad = g.createLinearGradient(x, y, x + ww, y + wh);
        const tone = r();
        grad.addColorStop(0, lit ? "#7d7460" : tone < 0.5 ? "#9db8c2" : "#7d9aa8");
        grad.addColorStop(0.45, lit ? "#5f5a4c" : "#5d7d8c");
        grad.addColorStop(1, lit ? "#49463c" : "#49626f");
        g.fillStyle = grad;
        g.fillRect(x, y, ww, wh);
        g.fillStyle = "rgba(255,255,255,0.20)";
        g.beginPath();
        g.moveTo(x + 8, y + wh);
        g.lineTo(x + ww * 0.52, y);
        g.lineTo(x + ww * 0.78, y);
        g.lineTo(x + ww * 0.34, y + wh);
        g.closePath();
        g.fill();
        // mullions + curtain hint
        g.fillStyle = "rgba(30,38,34,0.85)";
        g.fillRect(cx - 3, y, 6, wh);
        g.fillRect(x, y + wh * 0.42, ww, 5);
        if (r() < 0.4) {
          g.fillStyle = "rgba(240,234,216,0.5)";
          g.fillRect(x + 4, y + 4, ww * 0.34, wh - 8);
        }
        // AC unit under some windows
        if (r() < 0.34) {
          g.fillStyle = "#cfd0c8";
          g.fillRect(cx - 30, y + wh + 16, 60, 34);
          g.fillStyle = "#9a9c92";
          for (let s = 0; s < 4; s++) g.fillRect(cx - 24, y + wh + 22 + s * 7, 48, 3);
          g.strokeStyle = "rgba(0,0,0,0.25)";
          g.strokeRect(cx - 30, y + wh + 16, 60, 34);
        }
        // balcony rail on some
        if (r() < 0.3) {
          g.strokeStyle = "rgba(36,44,40,0.9)";
          g.lineWidth = 3;
          const by = y + wh + 14;
          g.strokeRect(x - 14, by, ww + 28, 40);
          for (let bx = x - 14; bx <= x + ww + 14; bx += 13) {
            g.beginPath();
            g.moveTo(bx, by);
            g.lineTo(bx, by + 40);
            g.stroke();
          }
        }
      }
    }
    // ground floor shopfront
    const sy = H - shopH;
    if (emissive) {
      g.fillStyle = "#7a5a28";
      g.fillRect(26, sy + 66, FW - 52, shopH - 80);
    } else {
      g.fillStyle = v.signBg;
      g.fillRect(0, sy, FW, 62);
      g.fillStyle = "#f2b705";
      g.fillRect(0, sy + 62, FW, 6);
      const [bn, en] = SHOP_NAMES[v.shop % SHOP_NAMES.length];
      g.fillStyle = "#fffbf0";
      g.font = '800 44px "Noto Sans Bengali", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(bn, FW / 2, sy + 30);
      g.font = "700 19px Inter, sans-serif";
      g.fillStyle = "rgba(255,251,240,0.75)";
      g.fillText(en, FW / 2, sy + 56);
      // shutter + glass shopfronts
      for (let i = 0; i < 3; i++) {
        const x = 26 + i * ((FW - 52) / 3);
        const w = (FW - 52) / 3 - 14;
        if (i === 1) {
          const grad = g.createLinearGradient(0, sy + 74, 0, H);
          grad.addColorStop(0, "#a8c4cc");
          grad.addColorStop(1, "#4d666e");
          g.fillStyle = grad;
          g.fillRect(x, sy + 74, w, shopH - 84);
          g.fillStyle = "rgba(255,214,140,0.35)";
          g.fillRect(x + 12, sy + 92, w - 24, 44);
        } else {
          g.fillStyle = "#7e8a8c";
          g.fillRect(x, sy + 74, w, shopH - 84);
          g.fillStyle = "rgba(40,48,50,0.55)";
          for (let yy = sy + 80; yy < H - 14; yy += 11) g.fillRect(x, yy, w, 3);
        }
        g.strokeStyle = "#2c3532";
        g.lineWidth = 5;
        g.strokeRect(x, sy + 74, w, shopH - 84);
      }
      // awning stripes
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 ? v.trim : "#f2eee0";
        g.fillRect(14 + i * ((FW - 28) / 16), sy + 68, (FW - 28) / 16, 12);
      }
    }
    // roof strip of the atlas
    if (!emissive) {
      g.fillStyle = "#8d8a7e";
      g.fillRect(FW, 0, W - FW, H);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(${90 + r() * 70},${88 + r() * 64},${76 + r() * 50},0.25)`;
        g.fillRect(FW + r() * (W - FW), r() * H, 20 + r() * 80, 16 + r() * 60);
      }
      noiseSpeckle(g, W, H, 2600, 0.08, v.seed + 2);
      g.strokeStyle = "rgba(52,50,42,0.8)";
      g.lineWidth = 14;
      g.strokeRect(FW + 8, 8, W - FW - 16, H - 16);
    }
  };
  const map = canvasTex(W, H, (g) => drawInto(g, false));
  const emissiveMap = canvasTex(W, H, (g) => drawInto(g, true));
  return { map, emissiveMap };
}

/** Box with UVs remapped into the facade atlas (sides = facade, top = roof). */
function buildingGeometry(): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const uv = geo.getAttribute("uv");
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  for (let face = 0; face < 6; face++) {
    const isRoof = face === 2 || face === 3;
    for (let i = 0; i < 4; i++) {
      const idx = face * 4 + i;
      const u = uv.getX(idx);
      const v = uv.getY(idx);
      uv.setXY(idx, isRoof ? 0.75 + u * 0.25 : u * 0.75, v);
    }
  }
  return geo;
}

// --- tree geometry ----------------------------------------------------------

function withColor(geo: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  const count = geo.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

function blob(r: number, seed: number): THREE.BufferGeometry {
  // mergeVertices welds the polyhedron so normals shade smoothly
  const geo = mergeVertices(new THREE.IcosahedronGeometry(r, 1));
  const pos = geo.getAttribute("position");
  const r2 = mulberry32(seed);
  const seen = new Map<string, number>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.78 + r2() * 0.45);
    v.multiplyScalar(seen.get(key)!);
    pos.setXYZ(i, v.x, v.y * 0.82, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Broadleaf canopy: clustered displaced blobs, never a single lollipop. */
function broadleafCanopy(wide: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs = wide ? 8 : 7;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + rnd() * 0.7;
    const ring = i === 0 ? 0 : rr(0.9, wide ? 2.1 : 1.5);
    const g = blob(rr(1.15, 1.85), 700 + i * 13);
    g.translate(
      Math.cos(a) * ring,
      (i === 0 ? 1.15 : rr(0.1, 0.85)) + (wide ? 0.55 : 0),
      Math.sin(a) * ring,
    );
    parts.push(withColor(g, rr(0.62, 1.12)));
  }
  return mergeGeometries(parts)!;
}

function trunkGeometry(height: number, branches: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.14, 0.3, height, 7);
  main.translate(0, height / 2, 0);
  parts.push(main);
  for (let i = 0; i < branches; i++) {
    const len = rr(1.1, 1.9);
    const b = new THREE.CylinderGeometry(0.05, 0.11, len, 6);
    b.translate(0, len / 2, 0);
    const a = (i / branches) * Math.PI * 2 + rnd();
    b.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationY(a)
        .multiply(new THREE.Matrix4().makeRotationZ(rr(0.55, 0.95))),
    );
    b.translate(0, height * rr(0.72, 0.92), 0);
    parts.push(b);
  }
  return mergeGeometries(parts)!;
}

function palmTrunk(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let x = 0;
  let y = 0;
  let lean = 0.16;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.CylinderGeometry(0.13 - i * 0.008, 0.16 - i * 0.008, 1.25, 7);
    seg.translate(0, 0.62, 0);
    seg.applyMatrix4(new THREE.Matrix4().makeRotationZ(lean));
    seg.translate(x, y, 0);
    parts.push(seg);
    x -= Math.sin(lean) * 1.2;
    y += Math.cos(lean) * 1.2;
    lean += 0.045;
  }
  return mergeGeometries(parts)!;
}

/** One drooping frond / banana leaf: tapered, bent plane strip. */
function frondGeometry(length: number, width: number, droop: number): THREE.BufferGeometry {
  const segs = 6;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = t * length;
    const y = Math.sin(t * Math.PI * 0.62) * length * 0.34 - t * t * droop;
    const w = width * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t * 0.75);
    positions.push(x, y, -w, x, y + 0.05, 0, x, y, w);
    const shade = 0.7 + t * 0.45;
    for (let k = 0; k < 3; k++) colors.push(shade, shade, shade);
    if (i < segs) {
      const a = i * 3;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((segs + 1) * 6), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // PolyhedronGeometry (canopy blobs) is non-indexed; mergeGeometries
  // requires all parts to agree, so fronds are non-indexed too.
  return geo.toNonIndexed();
}

function palmCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const f = frondGeometry(rr(2.6, 3.4), 0.34, rr(1.2, 1.9));
    f.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationY((i / 11) * Math.PI * 2 + rnd() * 0.4)
        .multiply(new THREE.Matrix4().makeRotationZ(rr(-0.12, 0.22))),
    );
    parts.push(f);
  }
  // coconut cluster
  const nuts = blob(0.34, 909).toNonIndexed();
  nuts.translate(0, -0.22, 0);
  parts.push(withColor(nuts, 0.55));
  return mergeGeometries(parts)!;
}

function bananaCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const f = frondGeometry(rr(1.9, 2.6), 0.5, rr(0.7, 1.2));
    f.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationY((i / 8) * Math.PI * 2 + rnd() * 0.5)
        .multiply(new THREE.Matrix4().makeRotationZ(rr(0.25, 0.6))),
    );
    f.translate(0, 0.4, 0);
    parts.push(f);
  }
  return mergeGeometries(parts)!;
}

// --- signs / billboards -----------------------------------------------------

function directionSignTexture(lines: [string, string][]): THREE.CanvasTexture {
  return canvasTex(1024, 512, (g) => {
    g.fillStyle = "#0b6e4f";
    g.fillRect(0, 0, 1024, 512);
    g.strokeStyle = "#fffbf0";
    g.lineWidth = 12;
    g.strokeRect(16, 16, 992, 480);
    g.fillStyle = "#fffbf0";
    g.textBaseline = "middle";
    lines.forEach(([name, arrow], i) => {
      const y = 128 + i * 256;
      g.font = '800 104px "Noto Sans Bengali", sans-serif';
      g.textAlign = "left";
      g.fillText(name, 64, y);
      g.font = "800 120px Inter, sans-serif";
      g.textAlign = "right";
      g.fillText(arrow, 960, y);
    });
    noiseSpeckle(g, 1024, 512, 1600, 0.06, 61);
  });
}

function billboardTexture(kind: number): THREE.CanvasTexture {
  return canvasTex(1024, 512, (g) => {
    const r = mulberry32(70 + kind);
    if (kind === 0) {
      g.fillStyle = "#102a24";
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = "#f2b705";
      g.beginPath();
      g.arc(512, 168, 104, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#102a24";
      g.font = '800 92px "Noto Sans Bengali", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("ফরিদপুর", 512, 176);
      g.fillStyle = "#fffbf0";
      g.font = '800 96px "Noto Sans Bengali", sans-serif';
      g.fillText("ফরিদপুর বাস সিমুলেটর", 512, 356);
      g.fillStyle = "#f2b705";
      g.font = "700 40px Inter, sans-serif";
      g.fillText("faridpurbussimulator.vabobd.top", 512, 448);
    } else if (kind === 1) {
      g.fillStyle = "#f6ead2";
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = "#b03a2e";
      g.fillRect(0, 0, 1024, 150);
      g.fillStyle = "#fffbf0";
      g.font = '800 92px "Noto Sans Bengali", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("মা হোটেল এন্ড রেস্টুরেন্ট", 512, 78);
      g.fillStyle = "#5a3a1e";
      g.font = '700 84px "Noto Sans Bengali", sans-serif';
      g.fillText("ভাত · মাছ · মাংস · চা", 512, 268);
      g.font = '600 56px "Noto Sans Bengali", sans-serif';
      g.fillText("সকাল ৭টা — রাত ১১টা", 512, 392);
    } else {
      g.fillStyle = "#1d4e6b";
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = "#f2b705";
      g.font = '800 108px "Noto Sans Bengali", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("রহিম মোবাইল সার্ভিসিং", 512, 150);
      g.fillStyle = "#fffbf0";
      g.font = '700 72px "Noto Sans Bengali", sans-serif';
      g.fillText("সব ধরনের মোবাইল মেরামত", 512, 292);
      g.font = "700 54px Inter, sans-serif";
      g.fillText("01700-000000", 512, 412);
    }
    for (let i = 0; i < 24; i++) {
      g.fillStyle = `rgba(60,54,40,${0.04 + r() * 0.08})`;
      g.fillRect(r() * 1024, r() * 512, 20 + r() * 120, 8 + r() * 40);
    }
  });
}

function zebraTexture(): THREE.CanvasTexture {
  return canvasTex(512, 256, (g) => {
    const r = mulberry32(83);
    g.clearRect(0, 0, 512, 256);
    for (let i = 0; i < 7; i++) {
      g.fillStyle = "rgba(238,236,226,0.92)";
      g.fillRect(18 + i * 70, 14, 44, 228);
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(52,56,60,${0.2 + r() * 0.65})`;
      g.fillRect(r() * 512, r() * 256, 3, 3);
    }
  });
}

// --- merged prop geometry helpers -------------------------------------------

function coloredBox(
  w: number,
  h: number,
  d: number,
  color: string,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (ry) g.applyMatrix4(new THREE.Matrix4().makeRotationY(ry));
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const count = g.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

function coloredCyl(
  rTop: number,
  rBottom: number,
  h: number,
  color: string,
  x = 0,
  y = 0,
  z = 0,
  rz = 0,
  rx = 0,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, 10).toNonIndexed();
  if (rz) g.applyMatrix4(new THREE.Matrix4().makeRotationZ(rz));
  if (rx) g.applyMatrix4(new THREE.Matrix4().makeRotationX(rx));
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const count = g.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

const vertexColorMat = () =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.04 });

function teaStallGeometry(): THREE.BufferGeometry {
  const parts = [
    coloredBox(3.4, 1.05, 1.7, "#7a5a38", 0, 0.55, 0), // counter
    coloredBox(3.6, 0.08, 1.9, "#9a7648", 0, 1.12, 0),
    coloredBox(0.09, 2.5, 0.09, "#4c3a26", -1.65, 1.25, 0.95),
    coloredBox(0.09, 2.5, 0.09, "#4c3a26", 1.65, 1.25, 0.95),
    coloredBox(0.09, 2.5, 0.09, "#4c3a26", -1.65, 1.25, -0.95),
    coloredBox(0.09, 2.5, 0.09, "#4c3a26", 1.65, 1.25, -0.95),
    coloredBox(3.2, 0.75, 0.5, "#5d4630", 0, 1.75, -0.72), // back shelf
    coloredCyl(0.21, 0.24, 0.42, "#b9bcb4", -1.05, 1.37, 0.25), // kettle
    coloredCyl(0.16, 0.18, 0.34, "#8f948e", -0.55, 1.33, 0.3),
    coloredBox(0.5, 0.34, 0.36, "#c0392b", 0.75, 1.33, 0.2), // biscuit tin
    coloredBox(0.44, 0.3, 0.34, "#1d6e8c", 1.28, 1.31, 0.2),
    coloredBox(2.9, 0.09, 0.45, "#8a6b45", 0, 0.48, 1.75), // bench
    coloredBox(0.09, 0.48, 0.4, "#5d4630", -1.3, 0.24, 1.75),
    coloredBox(0.09, 0.48, 0.4, "#5d4630", 1.3, 0.24, 1.75),
  ];
  return mergeGeometries(parts)!;
}

function rickshawGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // wheels: torus-ish via short cylinders + hub discs
  for (const [x, z] of [
    [0, 1.05],
    [-0.62, -0.72],
    [0.62, -0.72],
  ] as const) {
    parts.push(coloredCyl(0.36, 0.36, 0.05, "#1d2120", x, 0.36, z, Math.PI / 2));
    parts.push(coloredCyl(0.1, 0.1, 0.07, "#c8c2ae", x, 0.36, z, Math.PI / 2));
  }
  parts.push(coloredBox(0.06, 0.06, 1.5, "#31556b", 0, 0.52, 0.28)); // frame spine
  parts.push(coloredBox(1.15, 0.1, 0.62, "#7a2e2e", 0, 0.88, -0.62)); // passenger seat
  parts.push(coloredBox(1.15, 0.55, 0.1, "#7a2e2e", 0, 1.18, -0.95)); // backrest
  parts.push(coloredBox(0.42, 0.09, 0.4, "#2c3a34", 0, 0.92, 0.18)); // driver saddle
  parts.push(coloredBox(0.62, 0.05, 0.05, "#9aa5a0", 0, 1.08, 0.86)); // handlebar
  parts.push(coloredBox(0.05, 0.62, 0.05, "#31556b", 0, 0.78, 0.92)); // fork
  // canopy frame + painted back panel (Bangladeshi rickshaw art colours)
  parts.push(coloredBox(0.05, 1.05, 0.05, "#4c3a26", -0.58, 1.45, -0.98));
  parts.push(coloredBox(0.05, 1.05, 0.05, "#4c3a26", 0.58, 1.45, -0.98));
  parts.push(coloredBox(1.24, 0.72, 0.05, "#e8862e", 0, 1.52, -1.0));
  parts.push(coloredBox(1.24, 0.2, 0.06, "#0b6e4f", 0, 1.86, -1.0));
  return mergeGeometries(parts)!;
}

function streetlightGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    coloredCyl(0.07, 0.11, 6.4, "#3a4440", 0, 3.2, 0),
    coloredBox(0.09, 0.09, 2.3, "#3a4440", 0, 6.32, 1.1),
    coloredBox(0.34, 0.16, 0.85, "#2c3532", 0, 6.26, 2.15),
    coloredCyl(0.3, 0.38, 0.5, "#6d6a5e", 0, 0.25, 0),
  ])!;
}

function electricPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    coloredCyl(0.13, 0.19, 9.6, "#6b6257", 0, 4.8, 0),
    coloredBox(2.3, 0.12, 0.12, "#5a5148", 0, 9.15, 0),
    coloredBox(1.7, 0.11, 0.11, "#5a5148", 0, 8.45, 0),
    coloredCyl(0.07, 0.09, 0.22, "#d8d2c2", -1.0, 9.32, 0),
    coloredCyl(0.07, 0.09, 0.22, "#d8d2c2", 0, 9.32, 0),
    coloredCyl(0.07, 0.09, 0.22, "#d8d2c2", 1.0, 9.32, 0),
    coloredCyl(0.07, 0.09, 0.22, "#d8d2c2", -0.72, 8.62, 0),
    coloredCyl(0.07, 0.09, 0.22, "#d8d2c2", 0.72, 8.62, 0),
    coloredBox(0.7, 0.9, 0.45, "#4e5a54", 0.45, 6.4, 0), // transformer can
  ])!;
}

// --- placement audit: exact distance to the whole route polyline -----------

type Pt = { x: number; z: number };

function segPointDist(px: number, pz: number, a: Pt, b: Pt): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz || 1e-9;
  const t = THREE.MathUtils.clamp(((px - a.x) * abx + (pz - a.z) * abz) / len2, 0, 1);
  const dx = px - (a.x + abx * t);
  const dz = pz - (a.z + abz * t);
  return Math.hypot(dx, dz);
}

function segsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) =>
    Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return orient(a, b, c) !== orient(a, b, d) && orient(c, d, a) !== orient(c, d, b);
}

function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segsIntersect(a, b, c, d)) return 0;
  return Math.min(
    segPointDist(a.x, a.z, c, d),
    segPointDist(b.x, b.z, c, d),
    segPointDist(c.x, c.z, a, b),
    segPointDist(d.x, d.z, a, b),
  );
}

class RouteDistance {
  private grid = new Map<string, number[]>();
  private cell = 45;
  constructor(private pts: THREE.Vector3[]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const minX = Math.floor(Math.min(a.x, b.x) / this.cell);
      const maxX = Math.floor(Math.max(a.x, b.x) / this.cell);
      const minZ = Math.floor(Math.min(a.z, b.z) / this.cell);
      const maxZ = Math.floor(Math.max(a.z, b.z) / this.cell);
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cz = minZ; cz <= maxZ; cz++) {
          const key = `${cx},${cz}`;
          const list = this.grid.get(key);
          if (list) list.push(i);
          else this.grid.set(key, [i]);
        }
      }
    }
  }

  private candidates(x: number, z: number, radius: number): number[] {
    const out = new Set<number>();
    const c0x = Math.floor((x - radius) / this.cell);
    const c1x = Math.floor((x + radius) / this.cell);
    const c0z = Math.floor((z - radius) / this.cell);
    const c1z = Math.floor((z + radius) / this.cell);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.grid.get(`${cx},${cz}`);
        if (list) for (const i of list) out.add(i);
      }
    }
    return [...out];
  }

  /** Exact distance to nearest route segment (search radius covers every
   * clearance threshold we audit; farther objects report >= radius). */
  pointDistance(x: number, z: number): number {
    let best = Infinity;
    for (const i of this.candidates(x, z, 95)) {
      const d = segPointDist(x, z, this.pts[i], this.pts[i + 1]);
      if (d < best) best = d;
    }
    return best === Infinity ? 95 : best;
  }

  /** Exact distance from an oriented rectangle footprint to the polyline. */
  obbDistance(
    cx: number,
    cz: number,
    axisAcross: Pt,
    axisAlong: Pt,
    halfAcross: number,
    halfAlong: number,
  ): number {
    const corners: Pt[] = [];
    for (const [sa, sb] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      corners.push({
        x: cx + axisAcross.x * halfAcross * sa + axisAlong.x * halfAlong * sb,
        z: cz + axisAcross.z * halfAcross * sa + axisAlong.z * halfAlong * sb,
      });
    }
    const diag = Math.hypot(halfAcross, halfAlong);
    let best = Infinity;
    for (const i of this.candidates(cx, cz, diag + 95)) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      for (let e = 0; e < 4; e++) {
        const d = segSegDist(corners[e], corners[(e + 1) % 4], a, b);
        if (d < best) best = d;
        if (best === 0) return 0;
      }
      // route segment fully inside the footprint
      const rel = { x: a.x - cx, z: a.z - cz };
      if (
        Math.abs(rel.x * axisAcross.x + rel.z * axisAcross.z) < halfAcross &&
        Math.abs(rel.x * axisAlong.x + rel.z * axisAlong.z) < halfAlong
      ) {
        return 0;
      }
    }
    return best === Infinity ? 95 : best;
  }
}

// --- main builder -------------------------------------------------------------

interface Placement {
  pos: THREE.Vector3;
  yaw: number;
  scale: THREE.Vector3;
  color?: THREE.Color;
}

function instanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  list: Placement[],
  cast = true,
  receive = true,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  list.forEach((p, i) => {
    e.set(0, p.yaw, 0);
    q.setFromEuler(e);
    m.compose(p.pos, q, p.scale);
    mesh.setMatrixAt(i, m);
    if (p.color) mesh.setColorAt(i, p.color);
  });
  mesh.count = list.length;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

export function buildEnvironment(args: EnvArgs): Environment {
  rnd = mulberry32(20261227); // deterministic world on every mount
  const { samplePoints, routeLength, stopAnchors, sampleAtArc, quality } = args;
  const group = new THREE.Group();
  const colliders: EnvCollider[] = [];
  const dist = new RouteDistance(samplePoints);
  const roadClear = args.roadWidth / 2 + (args.shoulderWidth - args.roadWidth) / 2; // asphalt+shoulder edge
  const auditEntries: { clearance: number; required: number }[] = [];
  const density = quality === "high" ? 1 : quality === "medium" ? 0.78 : 0.55;

  const auditPoint = (x: number, z: number, radius: number) => {
    const clearance = dist.pointDistance(x, z) - radius;
    auditEntries.push({ clearance, required: roadClear });
    return clearance;
  };

  // urban factor: dense town near stops and through the middle legs
  const urbanAt = (arc: number) => {
    let u = 0.3;
    for (const s of stopAnchors) {
      const d = Math.abs(s.arc - arc);
      if (d < 420) u = Math.max(u, 1 - (d / 420) * 0.45);
    }
    const townStart = stopAnchors[2].arc;
    const townEnd = stopAnchors[5].arc + 500;
    if (arc > townStart && arc < townEnd) u = Math.max(u, 0.82);
    return u;
  };

  const sideVec = (tangent: THREE.Vector3) =>
    new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

  // spatial hash to keep buildings/trees out of each other
  const occupied = new Map<string, { x: number; z: number; r: number }[]>();
  const occupy = (x: number, z: number, r: number) => {
    const key = `${Math.floor(x / 24)},${Math.floor(z / 24)}`;
    const list = occupied.get(key);
    if (list) list.push({ x, z, r });
    else occupied.set(key, [{ x, z, r }]);
  };
  const overlaps = (x: number, z: number, r: number) => {
    const cx = Math.floor(x / 24);
    const cz = Math.floor(z / 24);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const o of occupied.get(`${cx + i},${cz + j}`) ?? []) {
          if (Math.hypot(x - o.x, z - o.z) < (r + o.r) * 0.82) return true;
        }
      }
    }
    return false;
  };

  // --- buildings -------------------------------------------------------------
  interface BuildingRec {
    pos: THREE.Vector3;
    yaw: number;
    w: number;
    d: number;
    h: number;
    variant: number;
  }
  const buildingRecs: BuildingRec[] = [];
  for (const sideSign of [-1, 1]) {
    for (const row of [0, 1]) {
      let arc = rr(0, 30);
      while (arc < routeLength - 10) {
        const urban = urbanAt(arc);
        const isShop = rnd() < 0.16 + urban * 0.1;
        const w = isShop ? rr(8, 13) : rr(10, 21);
        const d = rr(9, 16);
        const floors = isShop ? 1 : urban > 0.7 ? Math.round(rr(3, 7)) : Math.round(rr(2, 4.4));
        const h = isShop ? rr(3.6, 4.4) : floors * rr(2.95, 3.25);
        arc += w * rr(0.88, 1.04) + rr(1.5, 9);
        const prob = row === 0 ? 0.34 + urban * 0.62 : urban * 0.52;
        if (rnd() > prob * (quality === "low" ? 0.85 : 1)) continue;
        const { point, tangent } = sampleAtArc(Math.min(arc, routeLength));
        const side = sideVec(tangent);
        const offset =
          d / 2 + (row === 0 ? rr(9.6, 15.5) : rr(30, 52));
        const pos = point.clone().addScaledVector(side, sideSign * offset);
        if (stopAnchors.some((s) => s.point.distanceTo(pos) < 34)) continue;
        const across = { x: side.x * sideSign, z: side.z * sideSign };
        const along = { x: tangent.x, z: tangent.z };
        const clearance = dist.obbDistance(pos.x, pos.z, across, along, d / 2, w / 2);
        if (clearance < roadClear + 0.6) continue;
        if (overlaps(pos.x, pos.z, Math.max(w, d) * 0.5)) continue;
        auditEntries.push({ clearance, required: roadClear });
        const yaw = Math.atan2(tangent.x, tangent.z);
        buildingRecs.push({
          pos: new THREE.Vector3(pos.x, 0, pos.z),
          yaw,
          w,
          d,
          h,
          variant: Math.floor(rnd() * FACADE_VARIANTS.length),
        });
        occupy(pos.x, pos.z, Math.max(w, d) * 0.5);
        colliders.push({ x: pos.x, z: pos.z, r: Math.min(7.5, Math.max(w, d) * 0.4) });
      }
    }
  }

  const buildingMats: THREE.MeshStandardMaterial[] = [];
  const buildingGeo = buildingGeometry();
  for (let v = 0; v < FACADE_VARIANTS.length; v++) {
    const tex = facadeTextures(FACADE_VARIANTS[v]);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map,
      emissiveMap: tex.emissiveMap,
      emissive: new THREE.Color(0xffc978),
      emissiveIntensity: 0,
      roughness: 0.92,
      envMapIntensity: 0.35,
    });
    buildingMats.push(mat);
    const list: Placement[] = buildingRecs
      .filter((b) => b.variant === v)
      .map((b) => ({
        pos: new THREE.Vector3(b.pos.x, b.h / 2 - 0.15, b.pos.z),
        yaw: b.yaw,
        scale: new THREE.Vector3(b.d, b.h, b.w),
        color: new THREE.Color().setHSL(0.09 + rnd() * 0.04, rr(0.04, 0.16), rr(0.52, 0.66)),
      }));
    group.add(instanced(buildingGeo, mat, list));
  }

  // roof parapets, water tanks, roof clutter
  const parapets: Placement[] = [];
  const tanks: Placement[] = [];
  const roofBoxes: Placement[] = [];
  for (const b of buildingRecs) {
    parapets.push({
      pos: new THREE.Vector3(b.pos.x, b.h - 0.02, b.pos.z),
      yaw: b.yaw,
      scale: new THREE.Vector3(b.d + 0.35, 0.5, b.w + 0.35),
      color: new THREE.Color().setHSL(0.08, 0.1, rr(0.42, 0.58)),
    });
    if (rnd() < 0.55) {
      const lx = rr(-b.d / 4, b.d / 4);
      const lz = rr(-b.w / 4, b.w / 4);
      const cos = Math.cos(b.yaw);
      const sin = Math.sin(b.yaw);
      tanks.push({
        pos: new THREE.Vector3(
          b.pos.x + lx * cos + lz * sin,
          b.h + 0.75,
          b.pos.z - lx * sin + lz * cos,
        ),
        yaw: rnd() * Math.PI,
        scale: new THREE.Vector3(1, 1, 1),
      });
    }
    if (rnd() < 0.4) {
      roofBoxes.push({
        pos: new THREE.Vector3(b.pos.x + rr(-3, 3), b.h + 0.55, b.pos.z + rr(-3, 3)),
        yaw: b.yaw,
        scale: new THREE.Vector3(rr(1.6, 3), rr(0.8, 1.4), rr(1.6, 3)),
        color: new THREE.Color().setHSL(0.08, 0.12, rr(0.4, 0.55)),
      });
    }
  }
  group.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      parapets,
    ),
  );
  group.add(
    instanced(
      new THREE.CylinderGeometry(0.85, 0.85, 1.5, 14),
      new THREE.MeshStandardMaterial({ color: 0x2e2e2e, roughness: 0.7 }),
      tanks,
    ),
  );
  group.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      roofBoxes,
    ),
  );

  // --- trees -----------------------------------------------------------------
  type Species = "broad" | "rain" | "palm" | "banana";
  const treeSpots: { pos: THREE.Vector3; species: Species; scale: number; yaw: number }[] = [];
  const tryTree = (pos: THREE.Vector3, minStopDist: number) => {
    if (stopAnchors.some((s) => s.point.distanceTo(pos) < minStopDist)) return;
    if (dist.pointDistance(pos.x, pos.z) < roadClear + 1.1) return;
    if (overlaps(pos.x, pos.z, 2.6)) return;
    const roll = rnd();
    const species: Species =
      roll < 0.52 ? "broad" : roll < 0.72 ? "rain" : roll < 0.9 ? "palm" : "banana";
    auditPoint(pos.x, pos.z, 0.45);
    treeSpots.push({
      pos,
      species,
      scale: species === "palm" ? rr(0.85, 1.25) : rr(0.85, 1.5),
      yaw: rnd() * Math.PI * 2,
    });
    occupy(pos.x, pos.z, 2.2);
    colliders.push({ x: pos.x, z: pos.z, r: 0.5 });
  };
  for (const sideSign of [-1, 1]) {
    let arc = rr(0, 20);
    while (arc < routeLength) {
      arc += rr(8, 21) / density;
      if (rnd() > 0.82) continue;
      const { point, tangent } = sampleAtArc(Math.min(arc, routeLength));
      const side = sideVec(tangent);
      const pos = point.clone().addScaledVector(side, sideSign * rr(8.8, 17));
      tryTree(new THREE.Vector3(pos.x, 0, pos.z), 17);
    }
  }
  // field / homestead clusters away from the road
  const clusterCount = Math.round(520 * density);
  for (let i = 0; i < clusterCount; i++) {
    const { point, tangent } = sampleAtArc(rnd() * routeLength);
    const side = sideVec(tangent);
    const pos = point
      .clone()
      .addScaledVector(side, (rnd() < 0.5 ? -1 : 1) * rr(26, 230))
      .addScaledVector(tangent, rr(-40, 40));
    tryTree(new THREE.Vector3(pos.x, 0, pos.z), 10);
  }

  const barkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1 });
  const canopyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    envMapIntensity: 0.25,
  });
  const frondMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const greens = [0x33592b, 0x406631, 0x2c4f2a, 0x4a7038, 0x27492c].map(
    (c) => new THREE.Color(c),
  );
  const speciesGeo: Record<Species, { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; crownY: number; crownMat: THREE.Material }> = {
    broad: { trunk: trunkGeometry(3.1, 4), crown: broadleafCanopy(false), crownY: 3.6, crownMat: canopyMat },
    rain: { trunk: trunkGeometry(3.6, 5), crown: broadleafCanopy(true), crownY: 4.3, crownMat: canopyMat },
    palm: { trunk: palmTrunk(), crown: palmCrown(), crownY: 7.05, crownMat: frondMat },
    banana: { trunk: trunkGeometry(1.7, 0), crown: bananaCrown(), crownY: 1.85, crownMat: frondMat },
  };
  // palm crown sits at the bent trunk tip (leaned toward -X in local space)
  const palmTipX = -1.15;
  for (const species of Object.keys(speciesGeo) as Species[]) {
    const spots = treeSpots.filter((t) => t.species === species);
    if (!spots.length) continue;
    const def = speciesGeo[species];
    group.add(
      instanced(
        def.trunk,
        barkMat,
        spots.map((t) => ({
          pos: t.pos.clone(),
          yaw: t.yaw,
          scale: new THREE.Vector3(t.scale, t.scale, t.scale),
        })),
      ),
    );
    group.add(
      instanced(
        def.crown,
        def.crownMat,
        spots.map((t) => {
          const tip =
            species === "palm"
              ? new THREE.Vector3(
                  t.pos.x + Math.cos(t.yaw) * palmTipX * t.scale,
                  def.crownY * t.scale,
                  t.pos.z - Math.sin(t.yaw) * palmTipX * t.scale,
                )
              : new THREE.Vector3(t.pos.x, def.crownY * t.scale, t.pos.z);
          return {
            pos: tip,
            yaw: t.yaw,
            scale: new THREE.Vector3(t.scale, t.scale, t.scale),
            color: pick(greens).clone().offsetHSL(rr(-0.015, 0.015), 0, rr(-0.03, 0.03)),
          };
        }),
      ),
    );
  }

  // bushes / hedges along the verge
  const bushGeo = blob(0.85, 1234);
  const bushes: Placement[] = [];
  for (let i = 0; i < Math.round(850 * density); i++) {
    const { point, tangent } = sampleAtArc(rnd() * routeLength);
    const side = sideVec(tangent);
    const pos = point.clone().addScaledVector(side, (rnd() < 0.5 ? -1 : 1) * rr(7.9, 12.5));
    if (dist.pointDistance(pos.x, pos.z) < roadClear + 0.75) continue;
    if (stopAnchors.some((s) => s.point.distanceTo(pos) < 13)) continue;
    auditPoint(pos.x, pos.z, 0.7);
    const s = rr(0.6, 1.5);
    bushes.push({
      pos: new THREE.Vector3(pos.x, 0.42 * s, pos.z),
      yaw: rnd() * Math.PI * 2,
      scale: new THREE.Vector3(s * rr(1, 1.7), s * 0.75, s),
      color: pick(greens).clone().offsetHSL(0, 0, rr(-0.04, 0.02)),
    });
  }
  group.add(
    instanced(
      bushGeo,
      new THREE.MeshStandardMaterial({ roughness: 1 }),
      bushes,
    ),
  );

  // grass tufts near the road (alpha-tested crossed blades)
  if (quality !== "low") {
    const bladeTex = canvasTex(128, 128, (g) => {
      g.clearRect(0, 0, 128, 128);
      const r = mulberry32(97);
      for (let i = 0; i < 90; i++) {
        const x = 8 + r() * 112;
        const h = 44 + r() * 80;
        g.strokeStyle = ["#6d9a4e", "#7fae5c", "#5c8a42", "#93bc70"][Math.floor(r() * 4)];
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(x, 128);
        g.quadraticCurveTo(x + (r() - 0.5) * 22, 128 - h * 0.6, x + (r() - 0.5) * 38, 128 - h);
        g.stroke();
      }
    });
    const p1 = new THREE.PlaneGeometry(1.15, 0.75);
    p1.translate(0, 0.36, 0);
    const p2 = p1.clone();
    p2.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    const tuftGeo = mergeGeometries([p1.toNonIndexed(), p2.toNonIndexed()])!;
    const tufts: Placement[] = [];
    for (let i = 0; i < Math.round(2200 * density); i++) {
      const { point, tangent } = sampleAtArc(rnd() * routeLength);
      const side = sideVec(tangent);
      const pos = point.clone().addScaledVector(side, (rnd() < 0.5 ? -1 : 1) * rr(7.2, 15));
      if (dist.pointDistance(pos.x, pos.z) < roadClear + 0.25) continue;
      const s = rr(0.7, 1.6);
      tufts.push({
        pos: new THREE.Vector3(pos.x, 0, pos.z),
        yaw: rnd() * Math.PI,
        scale: new THREE.Vector3(s, s, s),
        color: pick(greens).clone().offsetHSL(0, 0, rr(-0.02, 0.05)),
      });
    }
    const tuftMesh = instanced(
      tuftGeo,
      new THREE.MeshStandardMaterial({
        map: bladeTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 1,
      }),
      tufts,
      false,
      false,
    );
    group.add(tuftMesh);
  }

  // --- fields + ponds ----------------------------------------------------------
  const fieldColors = [0x7d9a52, 0x93a856, 0x6d8a4a, 0xa8a05e, 0x86a04e, 0x9c8a52, 0x5f7f46].map(
    (c) => new THREE.Color(c),
  );
  const fields: Placement[] = [];
  const fieldGeo = new THREE.PlaneGeometry(1, 1);
  fieldGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < Math.round(340 * density); i++) {
    const { point, tangent } = sampleAtArc(rnd() * routeLength);
    const side = sideVec(tangent);
    const pos = point
      .clone()
      .addScaledVector(side, (rnd() < 0.5 ? -1 : 1) * rr(55, 340))
      .addScaledVector(tangent, rr(-90, 90));
    if (dist.pointDistance(pos.x, pos.z) < 48) continue;
    fields.push({
      pos: new THREE.Vector3(pos.x, 0.015 + (i % 7) * 0.004, pos.z),
      yaw: Math.round(rr(0, 3)) * (Math.PI / 6) + rr(-0.1, 0.1),
      scale: new THREE.Vector3(rr(42, 120), 1, rr(30, 90)),
      color: pick(fieldColors).clone().offsetHSL(0, 0, rr(-0.03, 0.03)),
    });
  }
  const fieldMesh = instanced(
    fieldGeo,
    new THREE.MeshStandardMaterial({ roughness: 1 }),
    fields,
    false,
    true,
  );
  group.add(fieldMesh);

  const pondGeo = new THREE.CircleGeometry(1, 26);
  pondGeo.rotateX(-Math.PI / 2);
  const ponds: Placement[] = [];
  for (let i = 0; i < 42; i++) {
    const { point, tangent } = sampleAtArc(rnd() * routeLength);
    const side = sideVec(tangent);
    const pos = point
      .clone()
      .addScaledVector(side, (rnd() < 0.5 ? -1 : 1) * rr(38, 260))
      .addScaledVector(tangent, rr(-70, 70));
    if (dist.pointDistance(pos.x, pos.z) < 30) continue;
    ponds.push({
      pos: new THREE.Vector3(pos.x, 0.05, pos.z),
      yaw: rnd() * Math.PI,
      scale: new THREE.Vector3(rr(9, 26), 1, rr(6, 17)),
    });
  }
  group.add(
    instanced(
      pondGeo,
      new THREE.MeshStandardMaterial({
        color: 0x3d6b74,
        roughness: 0.08,
        metalness: 0.05,
        envMapIntensity: 1.5,
      }),
      ponds,
      false,
      false,
    ),
  );

  // --- streetlights + electric poles + wires ----------------------------------
  const lightSpots: Placement[] = [];
  const lampHeads: Placement[] = [];
  const lightPools: Placement[] = [];
  let lightSide = 1;
  for (let arc = 24; arc < routeLength; arc += 46) {
    lightSide = -lightSide;
    const { point, tangent } = sampleAtArc(arc);
    const side = sideVec(tangent);
    const pos = point.clone().addScaledVector(side, lightSide * 7.05);
    if (dist.pointDistance(pos.x, pos.z) < roadClear + 0.32) continue;
    auditPoint(pos.x, pos.z, 0.3);
    // arm reaches over the road: local +Z points toward the centreline
    const toward = side.clone().multiplyScalar(-lightSide);
    const yaw = Math.atan2(toward.x, toward.z);
    lightSpots.push({ pos: new THREE.Vector3(pos.x, 0, pos.z), yaw, scale: new THREE.Vector3(1, 1, 1) });
    const head = pos.clone().addScaledVector(toward, 2.15);
    lampHeads.push({
      pos: new THREE.Vector3(head.x, 6.18, head.z),
      yaw,
      scale: new THREE.Vector3(1, 1, 1),
    });
    const pool = pos.clone().addScaledVector(toward, 3.4);
    lightPools.push({
      pos: new THREE.Vector3(pool.x, 0.1, pool.z),
      yaw,
      scale: new THREE.Vector3(9.5, 1, 13),
    });
    colliders.push({ x: pos.x, z: pos.z, r: 0.42 });
  }
  group.add(instanced(streetlightGeometry(), vertexColorMat(), lightSpots));
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff2cf,
    emissive: 0xffd98a,
    emissiveIntensity: 0.06,
  });
  group.add(
    instanced(new THREE.BoxGeometry(0.3, 0.09, 0.78), lampHeadMat, lampHeads, false, false),
  );
  const poolGeo = new THREE.CircleGeometry(1, 24);
  poolGeo.rotateX(-Math.PI / 2);
  const lightPoolMat = new THREE.MeshBasicMaterial({
    color: 0xffd98a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(instanced(poolGeo, lightPoolMat, lightPools, false, false));

  const poleSpots: { pos: THREE.Vector3; yaw: number; arc: number }[] = [];
  for (let arc = 14; arc < routeLength; arc += 57) {
    const { point, tangent } = sampleAtArc(arc);
    const side = sideVec(tangent);
    const pos = point.clone().addScaledVector(side, 8.9);
    if (dist.pointDistance(pos.x, pos.z) < roadClear + 0.6) continue;
    if (stopAnchors.some((s) => s.point.distanceTo(pos) < 14)) continue;
    auditPoint(pos.x, pos.z, 0.35);
    poleSpots.push({
      pos: new THREE.Vector3(pos.x, 0, pos.z),
      yaw: Math.atan2(tangent.x, tangent.z),
      arc,
    });
    colliders.push({ x: pos.x, z: pos.z, r: 0.45 });
  }
  group.add(
    instanced(
      electricPoleGeometry(),
      vertexColorMat(),
      poleSpots.map((p) => ({ pos: p.pos, yaw: p.yaw, scale: new THREE.Vector3(1, 1, 1) })),
    ),
  );
  // sagging wires between consecutive poles (3 lines, catenary-ish)
  {
    const wirePts: number[] = [];
    const wireOffsets: [number, number][] = [
      [-1.0, 9.42],
      [0, 9.42],
      [1.0, 9.42],
      [-0.72, 8.72],
      [0.72, 8.72],
    ];
    for (let i = 0; i < poleSpots.length - 1; i++) {
      const a = poleSpots[i];
      const b = poleSpots[i + 1];
      if (b.arc - a.arc > 95) continue;
      const midX = (a.pos.x + b.pos.x) / 2;
      const midZ = (a.pos.z + b.pos.z) / 2;
      if (dist.pointDistance(midX, midZ) < roadClear + 0.4) continue; // chord cuts a bend
      for (const [off, h] of wireOffsets) {
        const pa = new THREE.Vector3(
          a.pos.x + Math.cos(a.yaw) * off,
          h,
          a.pos.z - Math.sin(a.yaw) * off,
        );
        const pb = new THREE.Vector3(
          b.pos.x + Math.cos(b.yaw) * off,
          h,
          b.pos.z - Math.sin(b.yaw) * off,
        );
        const segs = 9;
        let prev = pa;
        for (let s = 1; s <= segs; s++) {
          const t = s / segs;
          const p = pa.clone().lerp(pb, t);
          p.y -= Math.sin(t * Math.PI) * 0.85;
          wirePts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
          prev = p;
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wirePts, 3));
    const wires = new THREE.LineSegments(
      wireGeo,
      new THREE.LineBasicMaterial({ color: 0x1c2220, transparent: true, opacity: 0.72 }),
    );
    group.add(wires);
  }

  // --- road furniture: zebra crossings, manholes, reflectors, km posts -------
  const zebraMat = new THREE.MeshStandardMaterial({
    map: zebraTexture(),
    transparent: true,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  for (const anchor of stopAnchors) {
    const { point, tangent } = sampleAtArc(Math.max(0, anchor.arc - 15));
    const zebra = new THREE.Mesh(new THREE.PlaneGeometry(args.roadWidth - 1.2, 3.6), zebraMat);
    zebra.rotation.x = -Math.PI / 2;
    zebra.rotation.z = -Math.atan2(tangent.x, tangent.z);
    zebra.position.set(point.x, 0.095, point.z);
    zebra.receiveShadow = true;
    group.add(zebra);
  }
  const manholeGeo = new THREE.CircleGeometry(0.46, 18);
  manholeGeo.rotateX(-Math.PI / 2);
  const manholes: Placement[] = [];
  for (let arc = 40; arc < routeLength; arc += rr(55, 95)) {
    const { point, tangent } = sampleAtArc(arc);
    const side = sideVec(tangent);
    const pos = point.clone().addScaledVector(side, pick([-2.6, 2.6, 0.4]));
    manholes.push({
      pos: new THREE.Vector3(pos.x, 0.088, pos.z),
      yaw: rnd() * Math.PI,
      scale: new THREE.Vector3(1, 1, 1),
    });
  }
  group.add(
    instanced(
      manholeGeo,
      new THREE.MeshStandardMaterial({ color: 0x2c3033, roughness: 0.65, metalness: 0.45 }),
      manholes,
      false,
      true,
    ),
  );
  const reflectors: Placement[] = [];
  for (let arc = 12; arc < routeLength; arc += 24) {
    const { point } = sampleAtArc(arc);
    reflectors.push({
      pos: new THREE.Vector3(point.x, 0.1, point.z),
      yaw: 0,
      scale: new THREE.Vector3(1, 1, 1),
    });
  }
  group.add(
    instanced(
      new THREE.BoxGeometry(0.16, 0.07, 0.16),
      new THREE.MeshStandardMaterial({
        color: 0xf2b705,
        emissive: 0xf2b705,
        emissiveIntensity: 0.35,
        roughness: 0.4,
      }),
      reflectors,
      false,
      false,
    ),
  );
  const kmPosts: Placement[] = [];
  for (let arc = 60; arc < routeLength; arc += 100) {
    const { point, tangent } = sampleAtArc(arc);
    const side = sideVec(tangent);
    const pos = point.clone().addScaledVector(side, 6.95);
    if (dist.pointDistance(pos.x, pos.z) < roadClear + 0.25) continue;
    auditPoint(pos.x, pos.z, 0.22);
    kmPosts.push({
      pos: new THREE.Vector3(pos.x, 0.42, pos.z),
      yaw: Math.atan2(tangent.x, tangent.z),
      scale: new THREE.Vector3(1, 1, 1),
    });
  }
  group.add(
    instanced(
      mergeGeometries([
        coloredBox(0.34, 0.62, 0.34, "#e8e4d4", 0, 0, 0),
        coloredBox(0.36, 0.24, 0.36, "#1d2120", 0, 0.32, 0),
      ])!,
      vertexColorMat(),
      kmPosts,
    ),
  );

  // --- stop-side life: signs, billboards, tea stalls, rickshaws ---------------
  const signNames = [
    "নতুন বাস স্ট্যান্ড",
    "ভাঙ্গা রাস্তার মোড়",
    "মেডিকেল",
    "চরকমলাপুর",
    "রাজেন্দ্র কলেজ",
    "টেপাখোলা",
    "আলিপুর",
    "আলিপুর",
  ];
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x3a4440,
    roughness: 0.55,
    metalness: 0.5,
  });
  stopAnchors.forEach((anchor, i) => {
    const side = sideVec(anchor.tangent);
    // direction sign before the stop
    {
      const { point, tangent } = sampleAtArc(Math.max(0, anchor.arc - 46));
      const s = sideVec(tangent);
      const pos = point.clone().addScaledVector(s, 8.7);
      if (dist.pointDistance(pos.x, pos.z) > roadClear + 0.5) {
        auditPoint(pos.x, pos.z, 0.3);
        const gSign = new THREE.Group();
        gSign.position.set(pos.x, 0, pos.z);
        gSign.rotation.y = Math.atan2(-tangent.x, -tangent.z);
        const board = new THREE.Mesh(
          new THREE.BoxGeometry(4.6, 2.3, 0.12),
          [
            postMat, postMat, postMat, postMat,
            new THREE.MeshStandardMaterial({
              map: directionSignTexture([
                [signNames[i], "↑"],
                ["ফরিদপুর", "→"],
              ]),
              roughness: 0.5,
            }),
            postMat,
          ],
        );
        board.position.y = 3.4;
        board.castShadow = true;
        gSign.add(board);
        for (const dx of [-1.7, 1.7]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8), postMat);
          post.position.set(dx, 1.7, 0);
          gSign.add(post);
        }
        group.add(gSign);
        colliders.push({ x: pos.x, z: pos.z, r: 0.4 });
      }
    }
    // billboard near the stop, facing traffic
    {
      const arc = anchor.arc + (i % 2 ? 58 : -58);
      if (arc > 10 && arc < routeLength - 10) {
        const { point, tangent } = sampleAtArc(arc);
        const s = sideVec(tangent);
        const pos = point.clone().addScaledVector(s, -17.5);
        if (dist.pointDistance(pos.x, pos.z) > roadClear + 2.4) {
          auditPoint(pos.x, pos.z, 2.2);
          const bb = new THREE.Group();
          bb.position.set(pos.x, 0, pos.z);
          bb.rotation.y = Math.atan2(-tangent.x, -tangent.z) + rr(-0.14, 0.14);
          const panel = new THREE.Mesh(
            new THREE.BoxGeometry(8.6, 4.3, 0.24),
            [
              postMat, postMat, postMat, postMat,
              new THREE.MeshStandardMaterial({ map: billboardTexture(i % 3), roughness: 0.6 }),
              postMat,
            ],
          );
          panel.position.y = 6.9;
          panel.castShadow = true;
          bb.add(panel);
          for (const dx of [-3.4, 3.4]) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 10), postMat);
            leg.position.set(dx, 2.7, 0);
            leg.castShadow = true;
            bb.add(leg);
          }
          group.add(bb);
          colliders.push({ x: pos.x, z: pos.z, r: 0.6 });
        }
      }
    }
    // tea stall + rickshaw on the shelter side
    {
      const { point, tangent } = sampleAtArc(Math.min(routeLength - 5, anchor.arc + 19));
      const s = sideVec(tangent);
      const pos = point.clone().addScaledVector(s, 11.4);
      if (dist.pointDistance(pos.x, pos.z) > roadClear + 2.6) {
        auditPoint(pos.x, pos.z, 2.3);
        const stall = new THREE.Mesh(teaStallGeometry(), vertexColorMat());
        stall.position.set(pos.x, 0, pos.z);
        stall.rotation.y = Math.atan2(-s.x, -s.z) + Math.PI;
        stall.castShadow = true;
        stall.receiveShadow = true;
        group.add(stall);
        const awningTex = canvasTex(256, 128, (g) => {
          for (let k = 0; k < 10; k++) {
            g.fillStyle = k % 2 ? "#0b6e4f" : "#f2eee0";
            g.fillRect(k * 26, 0, 26, 128);
          }
          noiseSpeckle(g, 256, 128, 700, 0.08, 103);
        });
        const awning = new THREE.Mesh(
          new THREE.PlaneGeometry(4.1, 2.9),
          new THREE.MeshStandardMaterial({ map: awningTex, side: THREE.DoubleSide, roughness: 0.9 }),
        );
        awning.position.set(pos.x, 2.62, pos.z);
        awning.rotation.set(-Math.PI / 2 + 0.24, 0, stall.rotation.y, "YXZ");
        awning.castShadow = true;
        group.add(awning);
        colliders.push({ x: pos.x, z: pos.z, r: 2.1 });
      }
      const rick = sampleAtArc(Math.max(5, anchor.arc - 13));
      const rs = sideVec(rick.tangent);
      const rpos = rick.point.clone().addScaledVector(rs, 8.9);
      if (dist.pointDistance(rpos.x, rpos.z) > roadClear + 1.35) {
        auditPoint(rpos.x, rpos.z, 1.15);
        const rickshaw = new THREE.Mesh(rickshawGeometry(), vertexColorMat());
        rickshaw.position.set(rpos.x, 0, rpos.z);
        rickshaw.rotation.y = Math.atan2(rick.tangent.x, rick.tangent.z) + rr(-0.4, 0.4);
        rickshaw.castShadow = true;
        group.add(rickshaw);
        // canopy over the passenger seat
        const canopy = new THREE.Mesh(
          new THREE.CylinderGeometry(0.78, 0.78, 1.24, 14, 1, true, 0, Math.PI),
          new THREE.MeshStandardMaterial({
            color: 0x14532d,
            roughness: 0.85,
            side: THREE.DoubleSide,
          }),
        );
        canopy.rotation.z = Math.PI / 2;
        canopy.rotation.y = rickshaw.rotation.y;
        const back = new THREE.Vector3(
          Math.sin(rickshaw.rotation.y),
          0,
          Math.cos(rickshaw.rotation.y),
        );
        canopy.position
          .set(rpos.x, 1.72, rpos.z)
          .addScaledVector(back, -0.62);
        canopy.castShadow = true;
        group.add(canopy);
        colliders.push({ x: rpos.x, z: rpos.z, r: 1.1 });
      }
    }
    void side;
  });

  // --- clouds + dust -------------------------------------------------------------
  const cloudCount = quality === "low" ? 90 : 210;
  const cloudPos = new Float32Array(cloudCount * 3);
  const cloudSize = new Float32Array(cloudCount);
  const cloudAlpha = new Float32Array(cloudCount);
  const bounds = new THREE.Box3().setFromPoints(samplePoints);
  const centre = bounds.getCenter(new THREE.Vector3());
  for (let i = 0; i < cloudCount; i++) {
    const cluster = Math.floor(i / 7);
    const cr = mulberry32(500 + cluster);
    const cx = centre.x + (cr() - 0.5) * 11000;
    const cz = centre.z + (cr() - 0.5) * 11000;
    const cy = 680 + cr() * 460;
    cloudPos[i * 3] = cx + rr(-420, 420);
    cloudPos[i * 3 + 1] = cy + rr(-46, 46);
    cloudPos[i * 3 + 2] = cz + rr(-260, 260);
    cloudSize[i] = rr(340, 820);
    cloudAlpha[i] = rr(0.32, 0.72);
  }
  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute("position", new THREE.BufferAttribute(cloudPos, 3));
  cloudGeo.setAttribute("aSize", new THREE.BufferAttribute(cloudSize, 1));
  cloudGeo.setAttribute("aAlpha", new THREE.BufferAttribute(cloudAlpha, 1));
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: puffTexture() },
      uOpacity: { value: 0.85 },
      uTint: { value: new THREE.Color(0xffffff) },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (620.0 / max(1.0, -mv.z)), 4.0, 900.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform vec3 uTint;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(uTint, tex.a * uOpacity * vAlpha);
        if (gl_FragColor.a < 0.003) discard;
      }`,
  });
  const clouds = new THREE.Points(cloudGeo, cloudMat);
  clouds.frustumCulled = false;
  group.add(clouds);

  const dustCount = quality === "low" ? 0 : 520;
  const dustPos = new Float32Array(Math.max(1, dustCount) * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = rr(-55, 55);
    dustPos[i * 3 + 1] = rr(0.3, 9);
    dustPos[i * 3 + 2] = rr(-55, 55);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xffe9bb,
      size: 0.09,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    }),
  );
  dust.frustumCulled = false;
  group.add(dust);

  let elapsed = 0;
  const update = (dt: number, focus: THREE.Vector3) => {
    elapsed += dt;
    clouds.position.x = (elapsed * 7) % 1400;
    dust.position.set(focus.x, 0, focus.z);
    dust.rotation.y = elapsed * 0.014;
  };

  const violations = auditEntries.filter((e) => e.clearance < e.required).length;
  const audit: EnvAudit = {
    checked: auditEntries.length,
    violations,
    minClearanceM: Math.min(...auditEntries.map((e) => e.clearance)),
    buildings: buildingRecs.length,
    trees: treeSpots.length,
    props: lightSpots.length + poleSpots.length + bushes.length + kmPosts.length,
  };
  // eslint-disable-next-line no-console
  console.info(
    `[fbs] placement audit: ${audit.checked} objects checked, ${violations} on-road violations, ` +
      `min clearance ${audit.minClearanceM.toFixed(2)} m (road+shoulder edge ${roadClear.toFixed(2)} m)`,
  );

  return { group, colliders, audit, buildingMats, lampHeadMat, lightPoolMat, cloudMat, update };
}
