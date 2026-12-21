"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { L } = require("./helpers.js");

test("weight x reps: 10x15 = 15 reps at 10 kg", () => {
  const r = L.parseQuickEntry("T-bar row 10x15, 15x15", []);
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.entries[0].sets,
    [{ reps: 15, weight_kg: 10 }, { reps: 15, weight_kg: 15 }]);
});

test("60x8x3 = three sets of 8 at 60 kg; run minutes/km", () => {
  const r = L.parseQuickEntry("Squat 60x8x3\nEasy run 30min 4.6km", []);
  assert.equal(r.entries[0].sets.length, 3);
  assert.deepEqual(r.entries[0].sets[0], { reps: 8, weight_kg: 60 });
  assert.deepEqual(r.entries[1].sets[0], { duration_min: 30, distance_km: 4.6 });
});

test("failure, each-side, holds and bodyweight reps parse", () => {
  const r = L.parseQuickEntry(
    "Bicep curl 7.5xF x3\nSeated pull 20 each side 10,8,8\nPlank 40s x3\nPush-up 15,12,10", []);
  assert.equal(r.errors.length, 0);
  assert.equal(r.entries[0].sets[0].failure, true);
  assert.equal(r.entries[1].sets[0].each_side, true);
  assert.equal(r.entries[2].sets[0].duration_sec, 40);
  assert.deepEqual(r.entries[3].sets.map((s) => s.reps), [15, 12, 10]);
});

test("unparsed lines are flagged, never dropped", () => {
  const r = L.parseQuickEntry("Gibberish here", []);
  assert.equal(r.entries.length + r.errors.length, 1);
});

test("autocomplete ranks Squat first for 'squ'", () => {
  const s = L.quickSuggestions("squ", []);
  assert.equal(s[0].name, "Squat");
  assert.ok(s.length <= 6);
});

test("duplicate guard: plurals/punctuation blocked, variations allowed", () => {
  assert.equal(L.duplicateExercise("Squats!", []).name, "Squat");
  assert.equal(L.duplicateExercise("Squat (pause)", []), null);
});
