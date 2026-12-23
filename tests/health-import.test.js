"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L, workout, stateWith } = require("./helpers.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const TODAY = "2026-12-23";

test("health JSON: all major parameters, aliases and units", () => {
  const parsed = L.parseHealthImport(JSON.stringify({
    source: "apple-health",
    days: [{
      date: "2026-12-23", steps: "8,432", sleep: "7h 32m",
      sleep_quality: 0.86, weight_lb: 160, body_fat: 0.182,
      resting_hr: 58, hrv: 62, avg_hr: 72, max_hr: 151,
      vo2max: 38.2, active_energy_kj: 1883, distance_mi: 3.1,
      respiratory_rate: 14.2, spo2: 0.98,
      blood_pressure: "118/76", glucose_mmol_l: 5.4
    }]
  }), { todayIso: TODAY });
  assert.equal(parsed.format, "JSON");
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.records.length, 1);
  const r = parsed.records[0];
  assert.equal(r.source, "apple-health");
  assert.equal(r.steps, 8432);
  assert.equal(r.sleep_min, 452);
  assert.equal(r.sleep_quality, 86);
  assert.equal(r.weight_kg, 72.57);
  assert.equal(r.body_fat_pct, 18.2);
  assert.equal(r.resting_hr_bpm, 58);
  assert.equal(r.hrv_ms, 62);
  assert.equal(r.avg_hr_bpm, 72);
  assert.equal(r.max_hr_bpm, 151);
  assert.equal(r.vo2max, 38.2);
  assert.equal(r.active_energy_kcal, 450);
  assert.equal(r.distance_km, 4.99);
  assert.equal(r.respiratory_rate, 14.2);
  assert.equal(r.spo2_pct, 98);
  assert.equal(r.bp_systolic, 118);
  assert.equal(r.bp_diastolic, 76);
  assert.equal(r.glucose_mg_dl, 97);
  // Every canonical field is covered by the sample above.
  for (const f of L.HEALTH_FIELDS) assert.ok(r[f.id] != null, f.id);
});

test("health JSON shapes: array, single day, IronPulse export", () => {
  const arr = L.parseHealthImport(
    '[{"date":"2026-12-23","steps":100}]', { todayIso: TODAY });
  assert.equal(arr.records.length, 1);
  const single = L.parseHealthImport(
    '{"date":"2026-12-23","steps":100,"source":"Apple Health"}',
    { todayIso: TODAY });
  assert.equal(single.records[0].source, "apple-health");
  const exported = L.parseHealthImport(JSON.stringify({
    app: "ironpulse",
    data: { profile: { health_days: [
      { date: "2026-12-22", steps: 9000, source: "apple-health" }] } }
  }), { todayIso: TODAY });
  assert.equal(exported.records.length, 1);
  assert.equal(exported.records[0].steps, 9000);
});

test("health CSV: header aliases, quoted cells, day-first dates", () => {
  const csv = "date,steps,sleep_hours,weight,note\n" +
    '2026-12-22,"9,104",7.75,72.6,"felt, good"\n' +
    "23/12/2026,8432,7.5,72.45,\n";
  const parsed = L.parseHealthImport(csv, { todayIso: TODAY });
  assert.equal(parsed.format, "CSV");
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].steps, 9104);
  assert.equal(parsed.records[0].sleep_min, 465);
  assert.equal(parsed.records[1].date, "2026-12-23");
  assert.deepEqual(parsed.ignoredFields, ["note"]);
  const noHeader = L.parseHealthImport("dayx,steps\n2026-12-23,8432",
    { todayIso: TODAY });
  assert.equal(noHeader.records.length, 0);
  assert.match(noHeader.errors.join(" "), /no date column/);
});

test("health validation: ranges, future, impossible dates, BP/HR sanity", () => {
  const parsed = L.parseHealthImport(JSON.stringify([
    { date: "2026-12-23", steps: 5000, spo2_pct: 140,
      glucose: 5.4, bp_systolic: 80, bp_diastolic: 120,
      avg_hr_bpm: 180, max_hr_bpm: 120 },
    { date: "2026-12-24", steps: 100 },
    { date: "2026-02-31", steps: 100 },
    { steps: 100 },
    { date: "2026-12-22" }
  ]), { todayIso: TODAY });
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.skippedRows, 4);
  const r = parsed.records[0];
  assert.equal(r.steps, 5000);
  assert.equal(r.spo2_pct, undefined);
  assert.equal(r.glucose_mg_dl, undefined);
  assert.equal(r.bp_systolic, undefined);
  assert.equal(r.max_hr_bpm, undefined);
  const errors = parsed.errors.join("\n");
  assert.match(errors, /SpO2 140 is outside the sane range/);
  assert.match(errors, /glucose_mmol_l/);
  assert.match(errors, /not above diastolic/);
  assert.match(errors, /max HR 120 is below average HR/);
  assert.match(errors, /in the future/);
  assert.match(errors, /missing or invalid date/);
  assert.match(errors, /no recognised health values/);
});

test("health dedupe/merge by date+source, field-wise, preview counts", () => {
  const state = stateWith([], { name: "A", health_days: [
    { date: "2026-12-23", source: "apple-health", steps: 8000,
      sleep_min: 450 },
    { date: "2026-12-23", source: "watch", steps: 8100 }
  ] });
  const incoming = [
    { date: "2026-12-23", source: "apple-health", steps: 8432 },
    { date: "2026-12-23", source: "apple-health", hrv_ms: 62 },
    { date: "2026-12-22", source: "apple-health", steps: 9000 }
  ];
  const result = L.applyHealthImport(state, incoming, {});
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.unchanged, 0);
  assert.equal(result.duplicates, 1);
  assert.equal(result.totalDays, 3);
  const day = result.profile.health_days.find(
    (d) => d.date === "2026-12-23" && d.source === "apple-health");
  assert.equal(day.steps, 8432);      // later value wins
  assert.equal(day.sleep_min, 450);   // absent field preserved
  assert.equal(day.hrv_ms, 62);       // duplicate row merged in
  // Re-applying the same import is a no-op (idempotent preview).
  const again = L.applyHealthImport(
    { profile: result.profile, body_metrics: [] }, incoming, {});
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.equal(again.unchanged, 2);
  // Original state untouched (preview safety).
  assert.equal(state.profile.health_days[0].steps, 8000);
});

test("health weight sync: adds missing weigh-ins, never overwrites", () => {
  const state = stateWith([], { height_cm: 172 });
  state.body_metrics = [
    { id: "m1", date: "2026-12-22", weight_kg: 73, bmi: 24.7 }];
  const records = [
    { date: "2026-12-22", source: "apple-health", weight_kg: 72.6 },
    { date: "2026-12-23", source: "apple-health", weight_kg: 72.45 },
    { date: "2026-12-23", source: "watch", weight_kg: 72.5 }
  ];
  const result = L.applyHealthImport(state, records,
    { syncWeight: true });
  assert.equal(result.weightAdded, 1);
  assert.equal(result.weightSkipped, 1);
  const added = result.body_metrics.find((m) => m.date === "2026-12-23");
  assert.equal(added.id, "m-health-2026-12-23");
  assert.equal(added.weight_kg, 72.5); // last value for the date wins
  assert.ok(added.bmi > 24 && added.bmi < 25);
  assert.equal(result.body_metrics.find(
    (m) => m.date === "2026-12-22").weight_kg, 73);
  const off = L.applyHealthImport(state, records, { syncWeight: false });
  assert.equal(off.weightAdded, 0);
  assert.equal(off.body_metrics.length, 1);
});

test("health storage: nested in profile, sanitised, no new top-level key", () => {
  const state = L.normaliseState({
    profile: { name: "A", health_days: [
      { date: "2026-12-23", source: "apple-health", steps: 8432,
        spo2_pct: 140, evil: "<script>" },
      { date: "2026-12-23", source: "apple-health", hrv_ms: 62 },
      { date: "not-a-date", steps: 1 }
    ] },
    workouts: [], body_metrics: [], custom_exercises: []
  });
  assert.deepEqual(Object.keys(state).sort(),
    ["body_metrics", "custom_exercises", "plan_start", "profile",
     "updated_at", "workouts"]);
  assert.equal(state.profile.health_days.length, 1);
  assert.equal(state.profile.health_days[0].steps, 8432);
  assert.equal(state.profile.health_days[0].hrv_ms, 62);
  assert.equal(state.profile.health_days[0].spo2_pct, undefined);
  assert.equal(state.profile.health_days[0].evil, undefined);
  assert.ok(L.stateHasData(state));
  // Saving the profile form (merge) must not wipe health days.
  const merged = L.mergeProfileFields(state.profile, { goal: "Marathon" });
  assert.equal(merged.health_days.length, 1);
  // Firestore rules still allow exactly the old top-level state keys,
  // so no owner republish is needed for health import.
  const rules = read("firestore.rules");
  assert.match(rules,
    /hasOnly\(\s*\['profile', 'plan_start', 'workouts',\s*'custom_exercises', 'body_metrics', 'updated_at'\]\)/);
  assert.ok(!rules.includes("health_days"));
});

test("health summary: latest, 7/28-day averages, change", () => {
  const days = [];
  for (let i = 27; i >= 0; i--) {
    days.push({ date: L.addDays(TODAY, -i), source: "apple-health",
      steps: i < 7 ? 10000 : 8000, sleep_min: 450,
      resting_hr_bpm: 58 });
  }
  const summary = L.healthSummary(
    stateWith([], { health_days: days }), TODAY);
  assert.equal(summary.dayCount, 28);
  assert.equal(summary.latestDate, TODAY);
  const steps = summary.metrics.find((m) => m.id === "steps");
  assert.equal(steps.latestText, "10,000");
  assert.equal(steps.avg7, 10000);
  assert.equal(steps.avg7Count, 7);
  assert.equal(Math.round(steps.avg28), 8500);
  assert.equal(steps.changePct, 25);
  const sleep = summary.metrics.find((m) => m.id === "sleep_min");
  assert.equal(sleep.latestText, "7.5 h");
  assert.equal(L.formatHealthValue("spo2_pct", 100), "100 %");
});

test("readiness: health adjustment bounded, explained, baseline-gated", () => {
  // Poor sleep + elevated resting HR + suppressed HRV vs baseline.
  const days = [];
  for (let i = 10; i >= 1; i--) {
    days.push({ date: L.addDays(TODAY, -i), source: "apple-health",
      resting_hr_bpm: 55, hrv_ms: 70, sleep_min: 480 });
  }
  days.push({ date: TODAY, source: "apple-health", sleep_min: 270,
    sleep_quality: 40, resting_hr_bpm: 64, hrv_ms: 45 });
  const state = stateWith(
    [workout({ date: "2026-12-22", felt: "just_right", soreness: 1 })],
    { health_days: days });
  const adj = L.healthReadinessAdjustment(state, TODAY);
  assert.ok(adj.used);
  assert.equal(adj.delta, -12); // raw -20, bounded
  const ring = L.readinessRing(state, TODAY);
  const withoutHealth = L.readinessRing(stateWith(
    [workout({ date: "2026-12-22", felt: "just_right", soreness: 1 })]),
    TODAY);
  assert.equal(ring.score, withoutHealth.score - 12);
  assert.match(ring.detail, /imported health, bounded -12 to \+6/);
  assert.match(ring.detail, /sleep 4\.5h/);
  assert.match(ring.detail, /resting HR 64 vs 28-day baseline 55/);
  assert.match(ring.detail, /never overrides soreness/);

  // Good sleep alone: small positive, capped.
  const fresh = stateWith([], { health_days: [
    { date: TODAY, source: "apple-health", sleep_min: 510,
      sleep_quality: 90 }] });
  assert.equal(L.healthReadinessAdjustment(fresh, TODAY).delta, 4);
  assert.equal(L.readinessRing(fresh, TODAY).score, 79);

  // No baseline yet: resting HR/HRV do not move readiness.
  const noBaseline = stateWith([], { health_days: [
    { date: TODAY, source: "apple-health", resting_hr_bpm: 90,
      hrv_ms: 10 }] });
  assert.equal(L.healthReadinessAdjustment(noBaseline, TODAY).used,
    false);
  assert.equal(L.readinessRing(noBaseline, TODAY).score, 75);

  // Stale sleep (3 days old) is ignored.
  const stale = stateWith([], { health_days: [
    { date: "2026-12-20", source: "apple-health", sleep_min: 240 }] });
  assert.equal(L.healthReadinessAdjustment(stale, TODAY).used, false);
});

test("health UI: Stats card, profile entry, preview/apply/undo, recipe", () => {
  const html = read("index.html");
  const app = read("js/app.js");
  for (const id of ["health-card", "health-body", "health-summary",
      "health-import-file", "health-import-text", "health-sync-weight",
      "health-preview-btn", "health-apply-btn", "health-clear-btn",
      "health-preview", "profile-health-open"]) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /accept="application\/json,text\/csv/);
  assert.match(html, /build the Apple Health Shortcut/);
  assert.match(html, /Find Health Samples/);
  assert.match(html, /Copy to Clipboard/);
  assert.match(html, /Sample JSON/);
  assert.match(html, /Sample CSV/);
  assert.match(html, /Health data you choose to import/);
  assert.match(app, /function previewHealthImport/);
  assert.match(app, /function applyPendingHealthImport/);
  assert.match(app, /"Undo import"/);
  assert.match(app, /renderHealth\(\)/);
  // Preview must not save: only apply touches saveState.
  const previewFn = app.slice(app.indexOf("function previewHealthImport"),
    app.indexOf("function applyPendingHealthImport"));
  assert.ok(!previewFn.includes("saveState"));
});
