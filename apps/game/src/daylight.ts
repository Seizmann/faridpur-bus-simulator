import * as THREE from "three";

/**
 * Real Bangladesh time lighting. The in-game sun follows the actual
 * Asia/Dhaka clock wherever the player is: morning gold, bright noon,
 * warm afternoon, orange dusk, dark blue night with headlights.
 *
 * A `?time=HH:MM` URL override exists for testing/screenshots only;
 * without it the game always uses real Bangladesh time.
 */

export interface DhakaClock {
  hours: number; // fractional, 0..24
  label: string; // "১১:৩৮" style 24h label in Bangla digits
  daypart: string; // সকাল / দুপুর / বিকেল / সন্ধ্যা / রাত
  overridden: boolean;
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
export function toBnDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function daypartFor(hours: number): string {
  if (hours >= 5 && hours < 11) return "সকাল";
  if (hours >= 11 && hours < 15) return "দুপুর";
  if (hours >= 15 && hours < 17.5) return "বিকেল";
  if (hours >= 17.5 && hours < 19) return "সন্ধ্যা";
  return "রাত";
}

export function dhakaClock(override: string | null): DhakaClock {
  let hours: number;
  let overridden = false;
  const match = override?.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (match) {
    hours = Number(match[1]) + Number(match[2]) / 60;
    overridden = true;
  } else {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    hours = (get("hour") % 24) + get("minute") / 60 + get("second") / 3600;
  }
  const hh = Math.floor(hours);
  const mm = Math.floor((hours - hh) * 60);
  return {
    hours,
    label: toBnDigits(`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`),
    daypart: daypartFor(hours),
    overridden,
  };
}

interface Keyframe {
  hour: number;
  skyTop: THREE.Color;
  skyBottom: THREE.Color;
  fog: THREE.Color;
  sun: THREE.Color;
  sunIntensity: number;
  hemiIntensity: number;
  ambient: number; // 0 night .. 1 day, drives lamps/windows/stars
}

const kf = (
  hour: number,
  skyTop: string,
  skyBottom: string,
  fog: string,
  sun: string,
  sunIntensity: number,
  hemiIntensity: number,
  ambient: number,
): Keyframe => ({
  hour,
  skyTop: new THREE.Color(skyTop),
  skyBottom: new THREE.Color(skyBottom),
  fog: new THREE.Color(fog),
  sun: new THREE.Color(sun),
  sunIntensity,
  hemiIntensity,
  ambient,
});

// Faridpur, roughly: sunrise ~06:00, sunset ~18:00 (seasonal drift ignored
// for now; keyframes give believable light at every hour).
const KEYFRAMES: Keyframe[] = [
  kf(0, "#060b1e", "#101a33", "#0c1426", "#8fb0e8", 0.06, 0.22, 0),
  kf(4.8, "#060b1e", "#141d38", "#0e1628", "#8fb0e8", 0.06, 0.24, 0),
  kf(6, "#3d5a8a", "#f2a65a", "#c9a37e", "#ffb066", 0.9, 0.5, 0.25),
  kf(7.5, "#5f97c4", "#f7d9a8", "#d8cdb4", "#ffd9a0", 1.9, 0.85, 0.75),
  kf(10, "#6fb3dd", "#dceef5", "#cfe0e4", "#fff3da", 2.5, 1.1, 1),
  kf(13, "#5ea9dc", "#e4f2f7", "#d3e4e8", "#fff6e0", 2.6, 1.15, 1),
  kf(16, "#5f9fd0", "#f2dcb2", "#d9cfb2", "#ffe3ae", 2.1, 0.95, 0.9),
  kf(17.6, "#4a6fa5", "#f6b26b", "#d9a97c", "#ff9e4f", 1.25, 0.62, 0.45),
  kf(18.6, "#26355e", "#c96f4a", "#8a5f52", "#ff7e3d", 0.35, 0.38, 0.12),
  kf(19.6, "#0a1128", "#1a2440", "#111a30", "#8fb0e8", 0.08, 0.26, 0),
  kf(24, "#060b1e", "#101a33", "#0c1426", "#8fb0e8", 0.06, 0.22, 0),
];

export interface Daylight {
  skyTop: THREE.Color;
  skyBottom: THREE.Color;
  fog: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiIntensity: number;
  /** 0 = deep night, 1 = full day */
  ambient: number;
  /** unit vector pointing from ground toward the sun (or moon at night) */
  sunDirection: THREE.Vector3;
  isNight: boolean;
}

export function daylightAt(hours: number): Daylight {
  let a = KEYFRAMES[0];
  let b = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hours >= KEYFRAMES[i].hour && hours <= KEYFRAMES[i + 1].hour) {
      a = KEYFRAMES[i];
      b = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.hour - a.hour);
  const t = THREE.MathUtils.clamp((hours - a.hour) / span, 0, 1);
  const mix = (ca: THREE.Color, cb: THREE.Color) => ca.clone().lerp(cb, t);
  const lerp = (x: number, y: number) => x + (y - x) * t;

  // Sun path: rises in the east (+X), sets in the west, tilted south (-Z is
  // north in scene space, so a southern tilt is +Z).
  const dayT = (hours - 6) / 12; // 0 sunrise, 0.5 noon, 1 sunset
  const elevation = Math.sin(dayT * Math.PI) * THREE.MathUtils.degToRad(64);
  const azimuth = THREE.MathUtils.lerp(
    THREE.MathUtils.degToRad(78),
    THREE.MathUtils.degToRad(-78),
    THREE.MathUtils.clamp(dayT, -0.25, 1.25),
  );
  const sunDirection = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.max(Math.sin(elevation), -0.25),
    0.42 * Math.cos(elevation),
  ).normalize();
  if (hours < 5.2 || hours > 19.4) {
    // moonlight from a fixed high angle
    sunDirection.set(-0.45, 0.78, 0.35).normalize();
  }

  const ambient = lerp(a.ambient, b.ambient);
  return {
    skyTop: mix(a.skyTop, b.skyTop),
    skyBottom: mix(a.skyBottom, b.skyBottom),
    fog: mix(a.fog, b.fog),
    sunColor: mix(a.sun, b.sun),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity),
    hemiIntensity: lerp(a.hemiIntensity, b.hemiIntensity),
    ambient,
    sunDirection,
    isNight: ambient < 0.35,
  };
}
