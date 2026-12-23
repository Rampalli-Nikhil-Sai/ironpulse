"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L, workout, stateWith } = require("./helpers.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("watch form link is a YouTube search for exercise form", () => {
  assert.equal(
    L.exerciseFormSearchUrl("Single-leg calf raise"),
    "https://www.youtube.com/results?search_query=" +
      "Single-leg%20calf%20raise%20exercise%20form");
  assert.equal(
    L.exerciseFormSearchUrl("  Squat   (pause) "),
    "https://www.youtube.com/results?search_query=" +
      "Squat%20(pause)%20exercise%20form");
  assert.equal(L.exerciseFormSearchUrl(""), null);
  assert.equal(L.exerciseFormSearchUrl(null), null);
  /* Search, never a guessed video id. */
  assert.ok(!L.exerciseFormSearchUrl("Plank").includes("watch?v="));
});

test("watch link renders only inside the Today guide, optional + safe", () => {
  const app = read("js/app.js");
  assert.match(app, /exerciseFormSearchUrl\(ex\.name\)/);
  assert.match(app, /target="_blank"/);
  assert.match(app, /rel="noopener noreferrer"/);
  assert.match(app, /Watch form/);
  assert.match(app, /optional · YouTube/);
  assert.match(app, /opens in a new tab/);
  /* Week stays plain: guides (and the link) are Today-only. */
  assert.match(app, /sessionExercisesHtml\(session, true\)/);
  assert.match(app, /sessionExercisesHtml\(done, false\)/);
  const css = read("css/styles.css");
  assert.match(css, /\.guide-watch a \{[^}]*min-height: 44px/);
});

test("readiness contributors: sleep, soreness, effort, recovery", () => {
  const state = stateWith(
    [workout({ date: "2026-12-22", felt: "hard", soreness: 2 })],
    { health_days: [
      { date: "2026-12-23", sleep_min: 390, sleep_quality: 62 }
    ] });
  const tiles = L.readinessContributors(state, "2026-12-23");
  assert.deepEqual(tiles.map((t) => t.id),
    ["sleep", "soreness", "effort", "recovery"]);
  assert.equal(tiles[0].value, "6.5 h");
  assert.match(tiles[0].detail, /Quality 62%/);
  assert.equal(tiles[0].tone, "steady");
  assert.equal(tiles[1].value, "Moderate");
  assert.equal(tiles[1].tone, "watch");
  assert.equal(tiles[2].value, "Hard");
  assert.equal(tiles[2].tone, "watch");
  assert.equal(tiles[3].value, "1 day");
  assert.equal(tiles[3].tone, "good");
});

test("contributors never invent missing sleep or session data", () => {
  const fresh = L.readinessContributors(stateWith([]), "2026-12-23");
  assert.equal(fresh[0].value, "—");
  assert.match(fresh[0].detail, /No sleep import/);
  assert.equal(fresh[1].value, "—");
  assert.equal(fresh[2].value, "—");
  assert.equal(fresh[3].value, "Fresh");
  /* Stale sleep (older than last night) is not shown as current. */
  const stale = stateWith([], { health_days: [
    { date: "2026-12-20", sleep_min: 480 }
  ] });
  assert.equal(
    L.readinessContributors(stale, "2026-12-23")[0].value, "—");
  /* Future logs do not become "last effort". */
  const future = stateWith(
    [workout({ date: "2026-12-25", felt: "easy", soreness: 0 })]);
  assert.equal(
    L.readinessContributors(future, "2026-12-23")[2].value, "—");
});

test("weekly goal tiles: sessions, km vs profile, tendon", () => {
  /* 2026-12-23 is a Wednesday; week starts Mon 2026-12-21. */
  const state = stateWith([
    workout({ date: "2026-12-21", distance_km: 4.5,
      category: "run" }),
    workout({ date: "2026-12-22", distance_km: 0,
      category: "tendon",
      exercises: [{ name: "Calf raise", category: "tendon" }] }),
    workout({ date: "2026-12-25", distance_km: 9,
      category: "run" }) /* future: never counts early */
  ], { current_weekly_km: 12 });
  const goals = L.weeklyGoalTiles(state, "2026-12-23");
  assert.deepEqual(goals.map((g) => g.id),
    ["sessions", "distance", "tendon"]);
  assert.equal(goals[0].value, 2);
  assert.equal(goals[0].target, 4);
  assert.equal(goals[0].percent, 50);
  assert.equal(goals[0].done, false);
  assert.equal(goals[1].value, 4.5);
  assert.equal(goals[1].target, 12);
  assert.equal(goals[2].value, 1);
  assert.equal(goals[2].done, true);
  /* No profile km: 10 km target, same as the Effort ring. */
  const noProfile = L.weeklyGoalTiles(stateWith([]), "2026-12-23");
  assert.equal(noProfile[1].target, 10);
  assert.match(noProfile[1].detail, /Set weekly km/);
});

test("consistency calendar: 12 Monday weeks, session/extra/rest", () => {
  const state = stateWith([
    workout({ date: "2026-12-21", session_index: 1,
      session_key: "long-slow" }),
    workout({ date: "2026-12-22", session_index: 0,
      title: "Extra gym" }),
    workout({ date: "2026-12-23", session_index: 2,
      session_key: "recovery-tendon" }),
    workout({ date: "2026-12-23", session_index: 0,
      title: "Extra walk" })
  ]);
  const cal = L.consistencyCalendar(state, "2026-12-23", 12);
  assert.equal(cal.weeks.length, 12);
  assert.equal(cal.weeks[0].weekStart, "2026-10-05");
  assert.equal(cal.weeks[11].weekStart, "2026-12-21");
  assert.ok(cal.weeks.every((w) => w.days.length === 7));
  const thisWeek = cal.weeks[11].days;
  assert.deepEqual(thisWeek.map((d) => d.kind),
    ["session", "extra", "both", "future", "future", "future",
     "future"]);
  assert.equal(thisWeek[2].today, true);
  assert.equal(cal.totals.sessionDays, 1);
  assert.equal(cal.totals.extraDays, 1);
  assert.equal(cal.totals.bothDays, 1);
  assert.equal(cal.totals.activeDays, 3);
  /* Rest counts past days only: 11 full weeks + Mon-Wed logged. */
  assert.equal(cal.totals.restDays, 11 * 7);
  assert.match(cal.weeks[11].summaryLabel,
    /Week of 21 Dec: 2 session days, 2 extra days, 0 rest days/);
});

test("calendar: legacy session logs count, duplicates are extras", () => {
  const legacy = stateWith([
    workout({ date: "2026-12-21", title: "Long Slow Run" })
  ]);
  delete legacy.workouts[0].session_index;
  const cal = L.consistencyCalendar(legacy, "2026-12-23", 12);
  assert.equal(cal.weeks[11].days[0].kind, "session");

  const dup = stateWith([
    workout({ date: "2026-12-21", session_index: 1 }),
    workout({ date: "2026-12-22", session_index: 1 })
  ]);
  const dupCal = L.consistencyCalendar(dup, "2026-12-23", 12);
  assert.equal(dupCal.weeks[11].days[0].kind, "session");
  assert.equal(dupCal.weeks[11].days[1].kind, "extra");
  /* Today with no log is "no log yet", future is never rest. */
  assert.equal(dupCal.weeks[11].days[2].label, "No log yet today");
  assert.equal(dupCal.weeks[11].days[3].kind, "future");
});

test("tiles + calendar render on Stats with accessible text", () => {
  const index = read("index.html");
  assert.match(index, /id="contributor-goal-body"/);
  assert.match(index, /id="consistency-body"/);
  assert.match(index, /id="consistency-heading">Consistency</);
  const app = read("js/app.js");
  assert.match(app, /renderContributorGoals\(\)/);
  assert.match(app, /renderConsistency\(\)/);
  assert.match(app, /consistencyCalendar\(state, todayIso, 12\)/);
  assert.match(app, /Week by week \(text\)/);
  assert.match(app, /role="progressbar"/);
  assert.match(app, /role="img" aria-label=/);
  /* Today keeps one filled main action; tiles live on Stats. */
  assert.ok(!app.includes("contributor-goal-body\") && renderToday"));
  const css = read("css/styles.css");
  for (const kind of ["session", "extra", "both", "rest", "future"]) {
    assert.match(css, new RegExp("\\.kind-" + kind + " \\{"));
  }
  /* Theme tokens, not hard-coded scheme colours, for new UI. */
  const tileCss = css.slice(css.indexOf(".tile-subhead"),
    css.indexOf(".bar-row"));
  assert.ok(!/#[0-9a-f]{6}/i.test(tileCss),
    "tile/calendar CSS uses theme tokens only");
});
