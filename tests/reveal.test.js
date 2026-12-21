"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L, workout, stateWith } = require("./helpers.js");

function savedAt(y, mo, d, h, mi) {
  return "w" + new Date(y, mo - 1, d, h, mi || 0).getTime() + "-t";
}
function at(y, mo, d, h, mi, s) {
  return new Date(y, mo - 1, d, h, mi || 0, s || 0);
}

test("no completion: next session shows immediately", () => {
  const r = L.todayReveal(stateWith([]), at(2026, 12, 21, 10));
  assert.equal(r.locked, false);
  assert.equal(r.pendingIndex, 1);
});

test("completed today: blurred until 23:59, revealed at 23:59", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-21",
    id: savedAt(2026, 12, 21, 8, 30)
  })]);
  const before = L.todayReveal(s, at(2026, 12, 21, 23, 58, 59));
  assert.equal(before.locked, true);
  assert.equal(before.completedIndex, 1);
  assert.equal(before.pendingIndex, 2);
  assert.equal(before.unlockAt, at(2026, 12, 21, 23, 59).getTime());
  assert.equal(L.todayReveal(s, at(2026, 12, 21, 23, 59)).locked, false);
  assert.equal(L.todayReveal(s, at(2026, 12, 22, 7)).locked, false);
});

test("saved at/after 23:59 unlocks the following night, not instantly", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-21",
    id: savedAt(2026, 12, 21, 23, 59)
  })]);
  const r = L.todayReveal(s, at(2026, 12, 21, 23, 59, 30));
  assert.equal(r.locked, true);
  assert.equal(r.unlockAt, at(2026, 12, 22, 23, 59).getTime());
  assert.equal(L.todayReveal(s, at(2026, 12, 22, 23, 59)).locked, false);
});

test("extra workouts never trigger the reveal lock", () => {
  const s = stateWith([workout({
    session_index: 0, title: "Gym", category: "strength",
    date: "2026-12-21", id: savedAt(2026, 12, 21, 9)
  })]);
  const r = L.todayReveal(s, at(2026, 12, 21, 10));
  assert.equal(r.locked, false);
  assert.equal(r.pendingIndex, 1);
});

test("deleting the completing log restores the pending session", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-21",
    id: savedAt(2026, 12, 21, 8)
  })]);
  assert.equal(L.todayReveal(s, at(2026, 12, 21, 12)).locked, true);
  s.workouts = [];
  const r = L.todayReveal(s, at(2026, 12, 21, 12));
  assert.equal(r.locked, false);
  assert.equal(r.pendingIndex, 1);
});

test("backdated completing log: unlock is in the past, next shows", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-19",
    id: savedAt(2026, 12, 21, 9) /* saved today, dated two days ago */
  })]);
  const r = L.todayReveal(s, at(2026, 12, 21, 10));
  assert.equal(r.locked, false);
  assert.equal(r.pendingIndex, 2);
  assert.equal(r.unlockAt, at(2026, 12, 19, 23, 59).getTime());
});

test("adaptation for the next session still comes from the completion", () => {
  const s = stateWith([workout({
    session_index: 1, date: "2026-12-21", felt: "hard", soreness: 3,
    id: savedAt(2026, 12, 21, 8)
  })]);
  assert.equal(L.todayReveal(s, at(2026, 12, 21, 12)).locked, true);
  const next = L.pendingSession(s, "2026-12-21");
  assert.equal(next.sessionIndex, 2);
  assert.equal(next.adaptationType, "recover");
});
