/**
 * Phase 2 game rules (approved by the creator on 2026-12-27):
 * - Fare ৳10–৳30 by distance between stops, ৳40 for the full route.
 * - 3–12 passengers waiting per stop, more in the morning/afternoon
 *   (driven by the real Bangladesh clock).
 * - The rival bus runs near the player's pace and sometimes makes
 *   mistakes, so the race is winnable but not easy.
 *
 * Pure functions only — unit-tested by scripts/test-rules.mjs.
 */

export const BUS_CAPACITY = 45;
export const ON_TIME_BONUS_TAKA = 20;
/** Forgiving schedule: arriving up to this late still counts on time. */
export const ON_TIME_GRACE_SEC = 90;
/** Beyond this late, some waiting passengers give up and leave. */
export const VERY_LATE_SEC = 240;
/** Assumed city pace for the schedule, m/s (~27 km/h). */
export const SCHEDULE_PACE_MS = 7.5;
/** Scheduled dwell allowance at each intermediate stop, seconds. */
export const SCHEDULE_DWELL_SEC = 25;

/**
 * Fare for a ride of `distanceKm`: ৳10 minimum, rising with distance,
 * ৳30 around 8 km, capped at ৳40 (the full 13.25 km route).
 * Rounded to the nearest ৳5, like real city-bus fares.
 */
export function fareForDistanceKm(distanceKm: number): number {
  if (distanceKm <= 0) return 0;
  const raw = 10 + distanceKm * 2.6;
  const rounded = Math.round(raw / 5) * 5;
  return Math.min(40, Math.max(10, rounded));
}

/** Cumulative route distance (km) of each stop, from leg distances. */
export function cumulativeKm(legDistancesKm: readonly number[]): number[] {
  const out = [0];
  for (const leg of legDistancesKm) out.push(out[out.length - 1] + leg);
  return out;
}

/** Fare between two stop indices using cumulative distances. */
export function fareBetweenStops(
  cumulative: readonly number[],
  fromIndex: number,
  toIndex: number,
): number {
  return fareForDistanceKm(Math.abs(cumulative[toIndex] - cumulative[fromIndex]));
}

/**
 * How many passengers wait at a stop, by Bangladesh hour of day.
 * Morning (7–10) and afternoon/evening (15–19) peaks: 8–12.
 * Midday: 5–9. Night: 3–5. `rand` is a 0..1 random value.
 */
export function passengerCountForHour(hour: number, rand: number): number {
  const r = Math.min(0.999, Math.max(0, rand));
  let min: number;
  let max: number;
  if ((hour >= 7 && hour < 10) || (hour >= 15 && hour < 19)) {
    min = 8;
    max = 12;
  } else if (hour >= 10 && hour < 15) {
    min = 5;
    max = 9;
  } else if (hour >= 19 && hour < 22) {
    min = 4;
    max = 8;
  } else if (hour >= 5 && hour < 7) {
    min = 4;
    max = 7;
  } else {
    min = 3;
    max = 5;
  }
  return min + Math.floor(r * (max - min + 1));
}

/**
 * Scheduled arrival offset (seconds after trip start) for each stop.
 * `legDistancesKm[i]` is the leg from stop i to stop i+1; the trip
 * starts at `startIndex`. Stops before the start get 0.
 */
export function scheduleTargetsSec(
  legDistancesKm: readonly number[],
  startIndex: number,
): number[] {
  const targets = new Array<number>(legDistancesKm.length + 1).fill(0);
  let t = 0;
  for (let i = startIndex; i < legDistancesKm.length; i++) {
    t += (legDistancesKm[i] * 1000) / SCHEDULE_PACE_MS;
    targets[i + 1] = t;
    t += SCHEDULE_DWELL_SEC;
  }
  return targets;
}

export type ScheduleStatus = "early" | "ontime" | "late" | "verylate";

export function scheduleStatus(deltaSec: number): ScheduleStatus {
  if (deltaSec < -30) return "early";
  if (deltaSec <= ON_TIME_GRACE_SEC) return "ontime";
  if (deltaSec <= VERY_LATE_SEC) return "late";
  return "verylate";
}

/** On-time bonus for arriving at a stop with this schedule delta. */
export function onTimeBonus(deltaSec: number): number {
  const s = scheduleStatus(deltaSec);
  return s === "early" || s === "ontime" ? ON_TIME_BONUS_TAKA : 0;
}

/** How many waiting passengers give up when the bus is this late. */
export function passengersWhoLeave(deltaSec: number, waiting: number): number {
  if (scheduleStatus(deltaSec) !== "verylate" || waiting <= 2) return 0;
  return Math.min(3, Math.floor(waiting / 4));
}
