"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../js/logic.js");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("quests keep only unique goals; sessions/tendon live in Stats tiles", () => {
  const state = {
    profile: { current_weekly_km: 10 },
    workouts: [
      { date: "2026-12-21", category: "run", duration_min: 45, distance_km: 6, exercises: [] },
      { date: "2026-12-22", category: "tendon", duration_min: 20, exercises: [] }
    ],
    body_metrics: [{ date: "2026-12-22", weight_kg: 72.45 }],
    custom_exercises: []
  };
  const quests = Logic.weeklyQuests(state, "2026-12-23");
  assert.deepEqual(quests.map((q) => q.id), ["long", "weigh"]);
  assert.ok(quests.every((q) => q.done));
  const tiles = Logic.weeklyGoalTiles(state, "2026-12-23");
  assert.deepEqual(tiles.map((t) => t.id), ["sessions", "distance", "tendon"]);
  // No overlap between quest ids and weekly-goal tile ids.
  assert.ok(!quests.some((q) => tiles.some((t) => t.id === q.id)));
});

test("Rewards summary card removed; How XP/quests/badges/ladder stay", () => {
  const app = read("js/app.js");
  const render = app.slice(app.indexOf("function renderRewards()"),
    app.indexOf("function renderSyncSize()"));
  assert.doesNotMatch(render, /chip-xp/);
  assert.doesNotMatch(render, /-day streak/);
  assert.doesNotMatch(render, /<h3>Level /);
  assert.match(render, /How XP works/);
  assert.match(render, /quest-list/);
  assert.match(render, /badge-list/);
  assert.match(render, /renderLevelLadder\(level\)/);
  const html = read("index.html");
  assert.match(html, /Weekly quests/);
  assert.match(html, /id="level-list"/);
  // Not chosen, so untouched: Stats tiles and both sync-size lines.
  assert.match(html, /id="sync-size-line"/);
  assert.match(html, /id="data-size-line"/);
});
