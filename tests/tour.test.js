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
    assert.ok(step.target && step.title && step.text.length > 20);
  }
  assert.equal(Logic.TOUR_STEPS[0].target, ".bib-identity");
  assert.match(Logic.TOUR_STEPS[0].text, /profile, account and sync/);
  assert.match(Logic.TOUR_STEPS[2].text, /Test Days and deload/);
  assert.match(Logic.TOUR_STEPS[3].text, /shorthand/);
  /* No exercise detail in the tour copy: no exercise names,
   * prescriptions or set/rep breakdowns. */
  for (const step of Logic.TOUR_STEPS) {
    assert.doesNotMatch(step.text,
      /\b(squat|bench press|deadlift|kg|reps|sets)\b|\d+x\d+/i);
  }
  assert.match(Logic.TOUR_STEPS[4].text, /Personal Records/);
  assert.match(Logic.TOUR_STEPS[5].text, /hidden blocks of five/);
  assert.equal(Logic.TOUR_STEPS[1].title, "Today's session");
  assert.equal(Logic.TOUR_KEY, "ironpulse.tourSeen");
});

test("tour keeps the bottom nav on screen, undimmed", () => {
  const fs = require("node:fs");
  const css = fs.readFileSync(__dirname + "/../css/styles.css", "utf8");
  /* Backdrop stops above the nav; nav raised above backdrop;
   * tooltip card bottom clears the nav height. */
  assert.match(css, /\.tour-backdrop \{[^}]*bottom: calc\(76px/);
  assert.match(css, /body\.tour-open \.bottom-nav \{[^}]*z-index: 58/);
  assert.match(css, /\.tour-card \{[^}]*bottom: calc\(92px/);
  /* No extra outline on the active tab: the highlighted element
   * (profile on step 1) is the only emphasis. */
  assert.doesNotMatch(css, /body\.tour-open \.bottom-nav \.nav-btn\.active/);
  const app = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
  assert.match(html, /id="today-heading"[^>]*>Today's session</);
  /* Every tour step settles at the top; no scrollIntoView jumps. */
  assert.match(app, /switchView\(step\.view \|\| "today", true, \{ history: "none" \}\);\s+global\.scrollTo\(\{ top: 0/);
  assert.doesNotMatch(app, /target\.scrollIntoView/);
});
