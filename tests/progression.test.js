"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L, workout, stateWith, completed } = require("./helpers.js");

test("new user stays on Session 1 regardless of date", () => {
  const s = stateWith([]);
  assert.equal(L.pendingSessionIndex(s), 1);
  assert.equal(L.pendingSession(s, "2027-06-01").sessionIndex, 1);
  assert.equal(L.pendingSession(s, "2027-06-01").title, "Long Slow Run");
});

test("extra/manual workouts never advance the plan", () => {
  const s = stateWith([workout({ session_index: 0, title: "Gym", category: "strength" })]);
  assert.equal(L.pendingSessionIndex(s), 1);
});

test("completing advances; deleting the log moves back", () => {
  const s = stateWith(completed(1));
  assert.equal(L.pendingSessionIndex(s), 2);
  s.workouts = [];
  assert.equal(L.pendingSessionIndex(s), 1);
});

test("baseline Test Day is Session 4, gated by completions", () => {
  assert.equal(L.scheduledSessionInfo(4).testDay, true);
  assert.equal(L.scheduledSessionInfo(4).baseline, true);
  assert.equal(L.pendingSession(stateWith(completed(2)), "2026-12-21").testDay, false);
  assert.equal(L.pendingSession(stateWith(completed(3)), "2026-12-21").testDay, true);
});

test("deload cycle is sessions 22-28 with Test Day at 25", () => {
  assert.equal(L.scheduledSessionInfo(21).deload, false);
  assert.equal(L.scheduledSessionInfo(22).deload, true);
  assert.equal(L.scheduledSessionInfo(25).testDay, true);
  assert.equal(L.scheduledSessionInfo(25).baseline, false);
  assert.equal(L.scheduledSessionInfo(28).deload, true);
  assert.equal(L.scheduledSessionInfo(29).deload, false);
  assert.equal(L.scheduledSessionInfo(53).testDay, true);
});

test("schedule previews upcoming sequence from pending", () => {
  const titles = L.schedule(stateWith(completed(1)), "2026-12-21", 3)
    .map((s) => s.title);
  assert.deepEqual(titles,
    ["Recovery + Tendon Top-Up", "Strength A — Runner's Legs", "Test Day — Benchmarks"]);
});
