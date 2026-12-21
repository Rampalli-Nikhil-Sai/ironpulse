"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Logic = require("../js/logic.js");

test("tour auto-starts only for genuinely new athletes", () => {
  assert.equal(Logic.shouldShowTour(false, false, 0), true);
  assert.equal(Logic.shouldShowTour(true, false, 0), false);
  assert.equal(Logic.shouldShowTour(false, true, 0), false);
  assert.equal(Logic.shouldShowTour(false, false, 1), false);
  assert.equal(Logic.shouldShowTour(false, false, 25), false);
});

test("tour covers profile then each tab in order, no rings step", () => {
  assert.equal(Logic.TOUR_STEPS.length, 6);
  assert.deepEqual(Logic.TOUR_STEPS.map(s => s.id),
    ["profile", "today", "week", "log", "stats", "rewards"]);
  assert.deepEqual(Logic.TOUR_STEPS.map(s => s.view),
    ["today", "today", "week", "log", "stats", "rewards"]);
  assert.ok(!Logic.TOUR_STEPS.some(s => s.id === "rings" ||
    /rings/.test(s.target)));
  for (const step of Logic.TOUR_STEPS) {
    assert.ok(step.target && step.title && step.text.length > 30);
  }
  assert.match(Logic.TOUR_STEPS[0].text, /profile, account and sync/);
  assert.match(Logic.TOUR_STEPS[2].text, /Test Days and deload/);
  assert.match(Logic.TOUR_STEPS[3].text, /Squat 60x8x3/);
  assert.match(Logic.TOUR_STEPS[3].text, /weight first, then reps/);
  assert.match(Logic.TOUR_STEPS[4].text, /Personal Records/);
  assert.match(Logic.TOUR_STEPS[5].text, /hidden blocks of five/);
  assert.equal(Logic.TOUR_KEY, "ironpulse.tourSeen");
});
