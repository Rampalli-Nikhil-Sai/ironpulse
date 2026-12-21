"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L, workout, stateWith, completed } = require("./helpers.js");

function pendingAfter(felt, soreness, gapDays) {
  const s = stateWith([workout({
    session_index: 1, felt, soreness, date: "2026-12-20" })]);
  const today = gapDays === 0 ? "2026-12-20"
    : "2026-12-" + String(20 + gapDays).padStart(2, "0");
  return L.pendingSession(s, today);
}

test("hard + high soreness lightens/swaps next session (recover)", () => {
  const p = pendingAfter("hard", 3, 1);
  assert.equal(p.adaptationType, "recover");
});

test("hard alone trims; easy + low progresses; just right unchanged", () => {
  assert.equal(pendingAfter("hard", 0, 1).adaptationType, "trim");
  assert.equal(pendingAfter("easy", 1, 1).adaptationType, "progress");
  const jr = pendingAfter("just_right", 1, 1);
  assert.ok(!jr.adaptationType || jr.adaptationType === "none");
});

test("stale soreness after long gap becomes gentle return trim", () => {
  const p = pendingAfter("hard", 3, 10);
  assert.notEqual(p.adaptationType, "recover");
});

test("only suggested completion earns full XP; extras 25% cap 30/day", () => {
  const s = stateWith([workout({ session_index: 1 })]);
  assert.equal(L.xpBreakdown(s).awards[0].xp, 100);
  s.workouts.push(workout({ session_index: 0, title: "Gym" }));
  assert.equal(L.xpBreakdown(s).awards[1].xp, 25);
  const many = stateWith(Array.from({ length: 10 },
    () => workout({ session_index: 0 })));
  const extraTotal = L.xpBreakdown(many).awards
    .reduce((a, x) => a + x.xp, 0);
  assert.equal(extraTotal, 30);
});

test("re-logging a completed session_index is an extra, not full", () => {
  const s = stateWith([workout({ session_index: 1 }),
                       workout({ session_index: 1 })]);
  const awards = L.xpBreakdown(s).awards;
  assert.equal(awards[0].xp, 100);
  assert.equal(awards[1].extra, true);
});

test("delete/re-add XP is exact", () => {
  const s = stateWith(completed(2));
  const before = L.totalXp(s);
  const removed = s.workouts.pop();
  assert.ok(L.totalXp(s) < before);
  s.workouts.push(removed);
  assert.equal(L.totalXp(s), before);
});

test("levels: thresholds, hidden blocks, prestige continues numerically", () => {
  assert.equal(L.levelForXp(0).displayLevel, 1);
  assert.equal(L.levelForXp(249).displayLevel, 1);
  assert.equal(L.levelForXp(250).displayLevel, 2);
  assert.equal(L.levelForXp(17200).displayLevel, 16);
  assert.equal(L.levelForXp(23200).displayLevel, 17);
  assert.deepEqual(L.levelReveal(L.levelForXp(0)),
    { visibleThrough: 5, lockedFrom: 6, lockedTo: 10 });
  assert.deepEqual(L.levelReveal(L.levelForXp(6000)),
    { visibleThrough: 10, lockedFrom: 11, lockedTo: 15 });
  assert.equal(L.xpGainedLabel(L.levelForXp(76)),
    "76 XP / 250 XP to Level 2");
});
