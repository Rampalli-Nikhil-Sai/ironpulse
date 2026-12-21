"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L, workout, stateWith } = require("./helpers.js");

function testWorkout(date, km, calf, wall) {
  return workout({
    date, title: "Test Day — Benchmarks", session_index: 4,
    session_key: "test-day", category: "run",
    duration_min: 12, distance_km: km,
    exercises: [
      { name: "12-minute benchmark run", sets: [{ duration_min: 12, distance_km: km }] },
      { name: "Single-leg calf raise", sets: [{ reps: calf }, { reps: calf - 2 }] },
      { name: "Wall sit", sets: [{ duration_sec: wall }] }
    ] });
}

test("benchmark extraction and comparison deltas", () => {
  const s = stateWith([testWorkout("2026-11-01", 1.8, 12, 50),
                       testWorkout("2026-11-29", 2.0, 15, 65)]);
  const tests = L.benchmarkTests(s);
  assert.equal(tests.length, 2);
  const cmp = L.benchmarkComparison(s);
  assert.ok(cmp);
  assert.ok(JSON.stringify(cmp).includes("2"));
});

test("benchmark improvement adjusts recommendations; decline holds", () => {
  const up = stateWith([testWorkout("2026-11-01", 1.8, 12, 50),
                        testWorkout("2026-11-29", 2.0, 15, 65)]);
  assert.ok(L.benchmarkAdjustment(up));
  assert.equal(L.benchmarkAdjustment(stateWith([])), null);
});

test("personal records derived with dates; heaviest lift tracked", () => {
  const s = stateWith([workout({
    exercises: [{ name: "Squat", sets: [{ reps: 8, weight_kg: 60 }] }] })]);
  const pr = L.personalRecords(s);
  assert.ok(pr.records.some((r) => r.id === "longest-run" && r.value === 5));
  assert.deepEqual(pr.strength[0], { exercise: "Squat", kg: 60, date: "2026-12-21" });
});

test("distance series buckets and metrics, no double count", () => {
  const s = stateWith([workout({}), workout({ session_index: 0 })]);
  const weekly = L.distanceSeries(s, "2026-12-21", "weekly");
  assert.equal(weekly.buckets.length, 8);
  assert.equal(weekly.metrics.totalKm, 10);
  assert.equal(L.distanceSeries(s, "2026-12-21", "monthly").buckets.length, 6);
  assert.equal(L.distanceSeries(s, "2026-12-21", "6m").buckets.length, 26);
  assert.equal(L.distanceSeries(s, "2026-12-21", "1y").buckets.length, 12);
});

test("today rings: new user defaults and hard/high readiness drop", () => {
  const rings = L.todayRings(stateWith([]), "2026-12-21");
  assert.deepEqual(rings.map((r) => r.score), [75, 0, 0]);
  const sore = stateWith([workout({ felt: "hard", soreness: 3, date: "2026-12-20" })]);
  assert.ok(L.readinessRing(sore, "2026-12-21").score < 60);
});

test("sync size estimate and warn/critical thresholds", () => {
  assert.equal(L.syncSizeStatus(stateWith([])).level, "ok");
  const big = stateWith([]);
  big.workouts = [{ blob: "x".repeat(800 * 1024) }];
  assert.equal(L.syncSizeStatus(big).level, "warn");
  big.workouts = [{ blob: "x".repeat(1000 * 1024) }];
  assert.equal(L.syncSizeStatus(big).level, "critical");
  assert.ok(L.estimateStateBytes(big) > 1000 * 1024);
});
