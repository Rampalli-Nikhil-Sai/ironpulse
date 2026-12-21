"use strict";
const L = require("../js/logic.js");
let seq = 0;
function workout(over) {
  seq += 1;
  return Object.assign({
    id: "w" + (1700000000000 + seq * 1000) + "-t" + seq,
    date: "2026-12-21", title: "Session", category: "run",
    duration_min: 30, distance_km: 5, exercises: [],
    felt: "just_right", soreness: 1, xp_awarded: 100
  }, over || {});
}
function stateWith(workouts, profile) {
  const s = L.emptyState();
  s.workouts = workouts || [];
  if (profile) s.profile = profile;
  return s;
}
function completed(n, over) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push(workout(Object.assign(
      { session_index: i, date: "2026-12-" + String(Math.min(28, i)).padStart(2, "0") },
      over || {})));
  }
  return out;
}
module.exports = { L, workout, stateWith, completed };
