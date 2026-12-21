"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L } = require("./helpers.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("body weight accepts and preserves two decimals", () => {
  assert.equal(L.cleanBodyWeight("72.45"), 72.45);
  assert.equal(L.cleanBodyWeight(72.45), 72.45);
  assert.equal(L.formatBodyWeight(72.45), "72.45");
  assert.equal(L.formatBodyWeight(72.5), "72.5");
  assert.equal(L.formatBodyWeight(72), "72");
});

test("body weight beyond two decimals rounds to the nearest hundredth", () => {
  assert.equal(L.cleanBodyWeight("72.454"), 72.45);
  assert.equal(L.cleanBodyWeight("72.456"), 72.46);
  assert.equal(L.cleanBodyWeight("72.455"), 72.46);
  assert.equal(L.cleanBodyWeight(""), null);
  assert.equal(L.cleanBodyWeight("not-a-weight"), null);
  assert.equal(L.cleanBodyWeight(0), null);
});

test("BMI uses the full two-decimal weight", () => {
  // 72.45 / 1.72^2 = 24.486... -> 24.5; rounding the weight to
  // 72.5 first would give the same here, so also check a boundary
  // where hundredths decide the displayed BMI.
  assert.equal(L.computeBmi(72.45, 172), 24.5);
  assert.equal(L.computeBmi(72.454, 172), L.computeBmi(72.45, 172));
  assert.equal(L.computeBmi(null, 172), null);
  assert.equal(L.computeBmi(72.45, null), null);
});

test("imported/cloud weigh-ins are sanitised to two decimals, BMI rebuilt", () => {
  const state = L.normaliseState({
    profile: { height_cm: 172 },
    body_metrics: [
      { id: "a", date: "2026-12-20", weight_kg: 72.456, bmi: 99 },
      { id: "b", date: "2026-12-21", weight_kg: "72.45", bmi: null },
      { id: "bad", date: "2026-12-21", weight_kg: "heavy" },
      { date: "not-a-date", weight_kg: 70 }
    ]
  });
  assert.deepEqual(state.body_metrics, [
    { id: "a", date: "2026-12-20", weight_kg: 72.46, bmi: 24.5 },
    { id: "b", date: "2026-12-21", weight_kg: 72.45, bmi: 24.5 }
  ]);
});

test("weigh-in input allows hundredths and display paths format weight", () => {
  const index = read("index.html");
  const app = read("js/app.js");
  assert.match(index, /id="weigh-kg"[^>]*step="0\.01"[^>]*inputmode="decimal"/);
  assert.match(index, /id="weigh-form" novalidate/);
  assert.match(app, /cleanBodyWeight\(\$\("weigh-kg"\)\.value\)/);
  assert.match(app, /formatBodyWeight\(latest\.weight_kg\)/);
  assert.match(app, /formatBodyWeight\(m\.weight_kg\)/);
  assert.match(app, /formatBodyWeight\(p\.weight_kg\)/);
  // Profile/onboarding has no body-weight field (height only), so the
  // Stats weigh-in is the single body-weight entry point.
  assert.equal((index.match(/Body weight \(kg\)/g) || []).length, 1);
});
