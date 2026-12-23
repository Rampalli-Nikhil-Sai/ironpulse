"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L, workout, stateWith } = require("./helpers.js");

function savedAt(y, mo, d, h, mi) {
  return "w" + new Date(y, mo - 1, d, h, mi || 0).getTime() + "-t";
}
function at(y, mo, d, h, mi) {
  return new Date(y, mo - 1, d, h, mi || 0);
}
function indexes(sessions) {
  return sessions.map((s) => s.sessionIndex);
}

test("new user: Week excludes Session 1, Session 2 is Next up", () => {
  const week = L.weekSchedule(stateWith([]), "2026-12-23",
    at(2026, 12, 23, 9), 7);
  assert.deepEqual(indexes(week), [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(week[0].weekLabel, "Next up");
  assert.equal(week[0].title, "Recovery + Tendon Top-Up");
  assert.equal(week[0].previewMayAdapt, true);
  assert.equal(week[0].unlocksAt, null);
  assert.equal(week[0].adaptationType, null);
  assert.ok(week.slice(1).every((s) => s.weekLabel === null));
});

test("pending today excluded; next-up preview is not pre-adapted", () => {
  /* Session 1 completed days ago (hard + high soreness): Session 2
   * is today's pending session, so Week starts at Session 3. Its
   * feedback does not exist yet, so no adaptation may be claimed. */
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-21", felt: "hard", soreness: 3,
    id: savedAt(2026, 12, 21, 8)
  })]);
  assert.equal(L.pendingSessionIndex(s), 2);
  const week = L.weekSchedule(s, "2026-12-23", at(2026, 12, 23, 9), 7);
  assert.deepEqual(indexes(week), [3, 4, 5, 6, 7, 8, 9]);
  assert.equal(week[0].weekLabel, "Next up");
  assert.equal(week[0].previewMayAdapt, true);
  assert.equal(week[0].adaptationType, null);
  assert.equal(week[0].adaptationNote, null);
});

test("reveal lock: Week Next up is tonight's revealing session", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-23", felt: "hard", soreness: 3,
    id: savedAt(2026, 12, 23, 8)
  })]);
  const week = L.weekSchedule(s, "2026-12-23", at(2026, 12, 23, 12), 7);
  assert.deepEqual(indexes(week), [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(week[0].weekLabel, "Next up");
  assert.equal(week[0].previewMayAdapt, false);
  assert.equal(week[0].unlocksAt, at(2026, 12, 23, 23, 59).getTime());
  /* Feedback is known, so the real adaptation rides along. */
  assert.equal(week[0].adaptationType, "recover");
});

test("after the 11:59 pm reveal, that session is today's and excluded", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-23",
    id: savedAt(2026, 12, 23, 8)
  })]);
  const week = L.weekSchedule(s, "2026-12-24", at(2026, 12, 24, 7), 7);
  assert.deepEqual(indexes(week), [3, 4, 5, 6, 7, 8, 9]);
  assert.equal(week[0].previewMayAdapt, true);
  assert.equal(week[0].unlocksAt, null);
});

test("Week rendering wires Next up, preview and unlock copy", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "js", "app.js"), "utf8");
  assert.match(app, /weekSchedule\(state, todayIso, new Date\(\), 7\)/);
  assert.match(app, /"Next up · Session " \+ session\.sessionIndex/);
  assert.match(app, /Preview — may adapt after /);
  assert.match(app, /Unlocks on Today at /);
  const weekStep = L.TOUR_STEPS.find((s) => s.id === "week");
  assert.match(weekStep.text, /after today/);
});
