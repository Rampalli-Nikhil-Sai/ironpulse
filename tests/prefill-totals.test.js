"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L, workout, stateWith } = require("./helpers.js");

function longRun(min, km, over) {
  return Object.assign({
    duration_min: 33, distance_km: 4.7,
    exercises: [{ exercise_name: "Long slow run", category: "run",
      sets: [{ duration_min: min, distance_km: km }] }]
  }, over || {});
}
const prefill = { durationSource: "prefill", distanceSource: "prefill",
  baselineDurationMin: 30, baselineDistanceKm: 4.7 };

test("prefill edit: 4.7 km edited to 3 km records 3 km everywhere", () => {
  const w = L.deriveWorkoutTotals(longRun(30, 3), prefill);
  assert.equal(w.distance_km, 3);
  assert.equal(w.duration_min, 33); // untouched: session total stands
  const clean = L.sanitiseWorkout(Object.assign(
    workout({ session_index: 1 }), w));
  assert.equal(clean.distance_km, 3);
  const s = stateWith([clean]);
  assert.equal(L.distanceSeries(s, "2026-12-21", "weekly").metrics.totalKm, 3);
});

test("prefill edit: minutes edited follow the run entry", () => {
  const w = L.deriveWorkoutTotals(longRun(25, 3), prefill);
  assert.equal(w.duration_min, 25);
  assert.equal(w.distance_km, 3);
});

test("untouched prefill keeps session estimates", () => {
  const w = L.deriveWorkoutTotals(longRun(30, 4.7), prefill);
  assert.equal(w.duration_min, 33);
  assert.equal(w.distance_km, 4.7);
});

test("hand-typed overall total wins over edited entries", () => {
  const w = L.deriveWorkoutTotals(longRun(30, 3, { distance_km: 5 }),
    { durationSource: "prefill", distanceSource: "hand",
      baselineDurationMin: 30, baselineDistanceKm: 4.7 });
  assert.equal(w.distance_km, 5);
  const clean = L.sanitiseWorkout(Object.assign(
    workout({ distance_hand: true }), w));
  assert.equal(clean.distance_km, 5);
});

test("auto totals follow entries; legacy saved log heals to edited set", () => {
  const auto = L.deriveWorkoutTotals(longRun(20, 2.5),
    { durationSource: "auto", distanceSource: "auto" });
  assert.equal(auto.duration_min, 20);
  assert.equal(auto.distance_km, 2.5);
  // Saved before the fix: overall 4.7, edited set 3, no hand flag.
  const legacy = L.sanitiseWorkout(Object.assign(
    workout({ session_index: 1 }), longRun(30, 3)));
  assert.equal(legacy.distance_km, 3);
  assert.equal(legacy.duration_min, 33);
});

test("edited reps survive sanitise unchanged", () => {
  const clean = L.sanitiseWorkout(workout({
    category: "strength", duration_min: 45, distance_km: null,
    exercises: [{ exercise_name: "Squat", category: "strength",
      sets: [{ reps: 6, weight_kg: 60 }] }] }));
  assert.equal(clean.exercises[0].sets[0].reps, 6);
  assert.equal(clean.duration_min, 45);
});
