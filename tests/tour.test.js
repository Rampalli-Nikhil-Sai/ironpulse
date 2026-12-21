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

test("tour has five steps covering the app", () => {
  assert.equal(Logic.TOUR_STEPS.length, 5);
  assert.deepEqual(Logic.TOUR_STEPS.map(s => s.id),
    ["rings", "session", "nav", "stats", "rewards"]);
  for (const step of Logic.TOUR_STEPS) {
    assert.ok(step.target && step.title && step.text.length > 30);
  }
  assert.match(Logic.TOUR_STEPS[2].text, /Squat 60x8x3/);
  assert.equal(Logic.TOUR_KEY, "ironpulse.tourSeen");
});
