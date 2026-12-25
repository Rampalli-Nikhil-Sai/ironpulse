"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { L, workout, stateWith } = require("./helpers.js");
const at = (day, h, m) => new Date(2026, 11, day, h, m || 0);

test("briefing merges insight + yesterday, no chips or workout detail", () => {
  const state = stateWith([
    workout({ date: "2026-12-23", title: "Recovery + Tendon",
      session_index: 1, distance_km: 3, duration_min: 25 })
  ]);
  const session = L.pendingSession(state, "2026-12-24");
  const rings = L.todayRings(state, "2026-12-24");
  const b = L.todayBriefing(state, "2026-12-24", session, rings,
    { locked: false }, at(24, 8));
  assert.ok(b.sentence.length > 0);
  assert.equal(b.yesterday, "Recovery + Tendon · 3 km");
  assert.ok(b.why.length > 0);
  assert.ok(!("readinessScore" in b) && !("streak" in b));
  assert.ok(!/\b\d+\s*(min|km|reps|sets)\b/.test(b.sentence),
    "briefing sentence carries no duration/distance/prescription");
  for (const ex of session.exercises || []) {
    assert.ok(!b.sentence.includes(ex.name),
      "briefing must not name exercise " + ex.name);
  }
});

test("briefing is morning-only and honours either legacy clear", () => {
  const state = stateWith([]);
  const session = L.pendingSession(state, "2026-12-24");
  const rings = L.todayRings(state, "2026-12-24");
  const b = L.todayBriefing(state, "2026-12-24", session, rings,
    { locked: false }, at(24, 8));
  assert.equal(L.shouldShowTodayBriefing("", "", b, at(24, 11, 59)), true);
  assert.equal(L.shouldShowTodayBriefing("", "", b, at(24, 12, 0)), false);
  assert.equal(L.shouldShowTodayBriefing("2026-12-24", "", b, at(24, 8)), false);
  assert.equal(L.shouldShowTodayBriefing("", b.identity, b, at(24, 8)), false);
  assert.equal(L.shouldShowTodayBriefing("2026-12-23", "", b, at(24, 8)), true);
});

test("locked briefing celebrates completion without next-session detail", () => {
  const state = stateWith([
    workout({ date: "2026-12-24", title: "Long Slow Run",
      session_index: 1, distance_km: 3, duration_min: 30 })
  ]);
  const reveal = L.todayReveal(state, at(24, 9));
  assert.equal(reveal.locked, true);
  const session = L.pendingSession(state, "2026-12-24");
  const rings = L.todayRings(state, "2026-12-24");
  const b = L.todayBriefing(state, "2026-12-24", session, rings,
    reveal, at(24, 9));
  assert.match(b.sentence, /Session 1 logged/);
  assert.match(b.sentence, /11:59 pm/);
  assert.ok(!b.sentence.includes(session.title));
});

test("Today order is briefing, rings, session; strip and chips gone", () => {
  const app = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  const css = fs.readFileSync(__dirname + "/../css/styles.css", "utf8");
  const logic = fs.readFileSync(__dirname + "/../js/logic.js", "utf8");
  for (const src of [app, css, logic]) {
    assert.ok(!src.includes("athlete-strip"));
    assert.ok(!src.includes("athleteStrip"));
    assert.ok(!src.includes("athlete-chip"));
    assert.ok(!src.includes("morning-chip"));
    assert.ok(!src.includes("insight-card"));
    assert.ok(!src.includes("morning-summary\""));
  }
  assert.equal((app.match(/todayBriefingCardHtml\(session, rings, reveal\) \+/g) || []).length, 1);
  const dash = app.slice(app.indexOf("function todayDashboardHtml"),
    app.indexOf("/* Auto-reveal timer:"));
  assert.ok(dash.indexOf("todayBriefingCardHtml") <
    dash.indexOf('class="rings"'));
  assert.ok(!dash.includes("Readiness ") && !dash.includes("streakLabel"));
});
