// Unit tests for Phase 2 fare/schedule rules. Run: node scripts/test-rules.mjs
import assert from "node:assert";
import {
  fareForDistanceKm,
  fareBetweenStops,
  cumulativeKm,
  passengerCountForHour,
  scheduleTargetsSec,
  scheduleStatus,
  onTimeBonus,
  passengersWhoLeave,
} from "../apps/game/src/gameRules.ts";

// fare: 10 min, rises with distance, 40 cap for full route
assert.equal(fareForDistanceKm(0), 0);
assert.equal(fareForDistanceKm(0.93), 10);
assert.equal(fareForDistanceKm(1.6), 15);
assert.equal(fareForDistanceKm(3.38), 20);
assert.equal(fareForDistanceKm(6), 25);
assert.equal(fareForDistanceKm(8), 30);
assert.equal(fareForDistanceKm(12.3), 40);
assert.equal(fareForDistanceKm(13.25), 40);
for (let d = 0.1; d < 14; d += 0.37) {
  const f = fareForDistanceKm(d);
  assert.ok(f >= 10 && f <= 40 && f % 5 === 0, `fare ${f} at ${d}km`);
}

// cumulative + between stops (real leg distances)
const legs = [0.95, 1.6, 1.64, 0.93, 1.97, 2.78, 3.38];
const cum = cumulativeKm(legs);
assert.equal(cum.length, 8);
assert.ok(Math.abs(cum[7] - 13.25) < 0.001);
assert.equal(fareBetweenStops(cum, 1, 7), 40); // New Bus Stand -> Alipur full trip
assert.equal(fareBetweenStops(cum, 1, 2), 15);
assert.equal(fareBetweenStops(cum, 4, 5), 15);
assert.equal(fareBetweenStops(cum, 3, 4), 10);

// passenger counts by hour: 3-12, peaks higher
for (const [hour, lo, hi] of [[8, 8, 12], [16, 8, 12], [12, 5, 9], [20, 4, 8], [2, 3, 5]]) {
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    const n = passengerCountForHour(hour, r);
    assert.ok(n >= lo && n <= hi, `hour ${hour} rand ${r} -> ${n}`);
  }
}
assert.equal(passengerCountForHour(8, 0), 8);
assert.equal(passengerCountForHour(8, 0.999), 12);
assert.equal(passengerCountForHour(2, 0.999), 5);

// schedule: monotonic, full trip ~30 min at city pace + dwell
const targets = scheduleTargetsSec(legs, 1);
assert.equal(targets[1], 0);
for (let i = 2; i < 8; i++) assert.ok(targets[i] > targets[i - 1]);
const totalMin = targets[7] / 60;
assert.ok(totalMin > 27 && totalMin < 34, `schedule total ${totalMin} min`);

// status / bonus / leaving
assert.equal(scheduleStatus(-120), "early");
assert.equal(scheduleStatus(0), "ontime");
assert.equal(scheduleStatus(90), "ontime");
assert.equal(scheduleStatus(120), "late");
assert.equal(scheduleStatus(300), "verylate");
assert.equal(onTimeBonus(0), 20);
assert.equal(onTimeBonus(200), 0);
assert.equal(passengersWhoLeave(60, 10), 0);
assert.equal(passengersWhoLeave(300, 12), 3);
assert.equal(passengersWhoLeave(300, 2), 0);

console.log("gameRules: all assertions passed");
console.log(`schedule targets (min): ${targets.map((t) => (t / 60).toFixed(1)).join(", ")}`);
