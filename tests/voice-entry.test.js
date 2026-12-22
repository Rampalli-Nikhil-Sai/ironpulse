"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L } = require("./helpers.js");

function spoken(text) {
  const converted = L.voiceToQuickEntry(text, []);
  assert.deepEqual(converted.unparsed, [], text);
  const parsed = L.parseQuickEntry(converted.text, []);
  assert.deepEqual(parsed.errors, [], converted.text);
  return { converted, entries: parsed.entries };
}

test("headline example: Chest press 10 reps with 6 kgs fills itself", () => {
  const { converted, entries } = spoken("Chest press 10 reps with 6 kgs");
  assert.equal(converted.text, "Chest Press 6kgx10");
  assert.equal(entries[0].name, "Chest press");
  assert.equal(entries[0].category, "strength");
  assert.equal(entries[0].custom, false);
  assert.deepEqual(entries[0].sets, [{ reps: 10, weight_kg: 6 }]);
});

test("weight-first, failure, run and hold variants", () => {
  assert.deepEqual(spoken("squat 60 kilos 8 reps 3 sets").entries[0].sets,
    [{ reps: 8, weight_kg: 60 }, { reps: 8, weight_kg: 60 },
     { reps: 8, weight_kg: 60 }]);
  const failure = spoken("bicep curl 7.5 kg to failure three sets");
  assert.equal(failure.entries[0].sets.length, 3);
  assert.deepEqual(failure.entries[0].sets[0],
    { weight_kg: 7.5, failure: true });
  assert.deepEqual(
    spoken("easy run 30 minutes 4.6 kilometres").entries[0].sets,
    [{ duration_min: 30, distance_km: 4.6 }]);
  assert.deepEqual(spoken("plank 40 seconds three sets").entries[0].sets,
    [{ duration_sec: 40 }, { duration_sec: 40 }, { duration_sec: 40 }]);
});

test("number words, including decimals", () => {
  assert.equal(L.voiceNumberWords("sixty"), "60");
  assert.equal(L.voiceNumberWords("forty five"), "45");
  assert.equal(L.voiceNumberWords("seven point five"), "7.5");
  assert.deepEqual(
    spoken("chest press ten reps with six kilos").entries[0].sets,
    [{ reps: 10, weight_kg: 6 }]);
  assert.deepEqual(
    spoken("easy run thirty minutes four point six kilometres")
      .entries[0].sets,
    [{ duration_min: 30, distance_km: 4.6 }]);
});

test("multiple exercises split on then / and / comma pauses", () => {
  const then = spoken(
    "cable fly 12 reps 12.5 kg then hammer curl 10 reps 7.5 kg");
  assert.equal(then.entries.length, 2);
  assert.equal(then.entries[0].name, "Cable Fly");
  assert.equal(then.entries[0].custom, true);
  const and = spoken(
    "squat 60 kilos 8 reps and bench press 40 kg 10 reps");
  assert.deepEqual(and.entries.map((e) => e.name),
    ["Squat", "Bench press"]);
  const comma = spoken(
    "chest press 10 reps with 6 kgs, squat 8 reps 60 kg");
  assert.deepEqual(comma.entries.map((e) => e.name),
    ["Chest press", "Squat"]);
});

test("reps lists, each-side, paired sets and weight-only", () => {
  assert.deepEqual(spoken("push up 15, 12, 10 reps").entries[0].sets,
    [{ reps: 15 }, { reps: 12 }, { reps: 10 }]);
  assert.deepEqual(
    spoken("seated pull 20 kg each side 10 reps 3 sets").entries[0].sets[0],
    { reps: 10, weight_kg: 20, each_side: true });
  assert.deepEqual(
    spoken("bench press 40 kg 10 reps, 50 kg 8 reps").entries[0].sets,
    [{ reps: 10, weight_kg: 40 }, { reps: 8, weight_kg: 50 }]);
  assert.equal(spoken("lat pulldown 40 kg three sets").entries[0].sets.length, 3);
});

test("unparsed speech is kept verbatim and flagged, never dropped", () => {
  const converted = L.voiceToQuickEntry("gibberish words here", []);
  assert.deepEqual(converted.unparsed, ["gibberish words here"]);
  assert.equal(converted.text, "gibberish words here");
  assert.equal(L.parseQuickEntry(converted.text, []).errors.length, 1);
});

test("Chest press is in the library with a specific guide", () => {
  const chest = L.EXERCISES.find((e) => e.name === "Chest press");
  assert.ok(chest);
  assert.equal(chest.category, "strength");
  const guides = fs.readFileSync(
    path.join(__dirname, "..", "js", "guides.js"), "utf8");
  assert.match(guides, /"Chest press": \["push"/);
});

test("mic wiring: runtime support check, interim, graceful fallback", () => {
  const root = path.join(__dirname, "..");
  const app = fs.readFileSync(path.join(root, "js", "app.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "css", "styles.css"), "utf8");
  assert.match(html, /id="voice-entry"[^>]*aria-pressed="false"/);
  assert.match(html, /id="voice-status" aria-live="polite"/);
  assert.match(app, /global\.SpeechRecognition \|\| global\.webkitSpeechRecognition/);
  assert.match(app, /recognition\.lang = "en-IN"/);
  assert.match(app, /recognition\.interimResults = true/);
  assert.match(app, /recognition\.maxAlternatives = 5/);
  assert.match(app, /appendVoiceAlternatives\(alternatives\)/);
  assert.match(app, /corrected /);
  assert.match(app, /isn't supported in this browser/);
  assert.match(app, /keyboard's mic/);
  assert.match(app, /not-allowed/);
  assert.match(css, /\.voice-btn \{[^}]*min-height: 44px/);
  assert.match(css, /\.voice-btn\.listening/);
});

test("Indian-accent mishearings correct to canonical exercises", () => {
  const cases = [
    ["chess press 10 reps with 6 kgs", "Chest press", { reps: 10, weight_kg: 6 }],
    ["squad 60 kilo 8 reps 3 sets", "Squat", { reps: 8, weight_kg: 60 }],
    ["dead lift 60 kilo 8 reps", "Deadlift", { reps: 8, weight_kg: 60 }],
    ["banch press 40 kilo 10 reps", "Bench press", { reps: 10, weight_kg: 40 }],
    ["lat pull down 40 kilo 12 reps", "Lat pulldown", { reps: 12, weight_kg: 40 }],
    ["solder press 10 kilo 10 reps", "Shoulder press", { reps: 10, weight_kg: 10 }],
    ["lag press 80 kilo 10 reps", "Leg press", { reps: 10, weight_kg: 80 }],
    ["calf raises 12 reps 3 sets", "Calf raise", { reps: 12 }],
    ["plan 40 seconds 3 sets", "Plank", { duration_sec: 40 }],
    ["push ups 15, 12, 10 reps", "Push-up", { reps: 15 }],
    ["pull ups 8, 6 reps", "Pull-up / assisted pull-up", { reps: 8 }],
    ["dumb bell curl 7.5 kilo 10 reps", "Dumbbell Curl", { reps: 10, weight_kg: 7.5 }],
    ["kettle bell swing 16 kilo 15 reps", "Kettlebell Swing", { reps: 15, weight_kg: 16 }],
    ["tread mill 20 minutes 3 kilometres", "Treadmill", { duration_min: 20, distance_km: 3 }],
    ["cycling 30 minutes", "Cycling", { duration_min: 30 }],
    ["goblet squad 16 kilo 8 reps", "Goblet squat", { reps: 8, weight_kg: 16 }]
  ];
  for (const [text, name, firstSet] of cases) {
    const { entries } = spoken(text);
    assert.equal(entries[0].name, name, text);
    assert.deepEqual(entries[0].sets[0], firstSet, text);
  }
  const corrected = L.voiceToQuickEntry(
    "chess press dus raps chhe kilo teen sits", []);
  assert.equal(corrected.text, "Chest press 6kgx10x3");
  assert.deepEqual(corrected.corrections.map((c) => [c.from, c.name]),
    [["Chess Press", "Chest press"]]);
});

test("Hinglish numbers, misheard units, fillers and dozen/half-kilo", () => {
  assert.deepEqual(
    spoken("please add karo biceps curl saat point paanch kilo dus reps")
      .entries[0].sets,
    [{ reps: 10, weight_kg: 7.5 }]);
  assert.deepEqual(
    spoken("easy run tees minutes chaar point chhe kilometres")
      .entries[0].sets,
    [{ duration_min: 30, distance_km: 4.6 }]);
  assert.deepEqual(
    spoken("actually chest press 10 wraps 6 kilo 3 sex").entries[0].sets,
    [{ reps: 10, weight_kg: 6 }, { reps: 10, weight_kg: 6 },
     { reps: 10, weight_kg: 6 }]);
  assert.deepEqual(
    spoken("bench press half dozen reps 40 kilo").entries[0].sets,
    [{ reps: 6, weight_kg: 40 }]);
  assert.deepEqual(
    spoken("chest press 10 reps aadha kilo").entries[0].sets,
    [{ reps: 10, weight_kg: 0.5 }]);
  assert.deepEqual(
    spoken("chest press ten ten").entries[0].sets,
    [{ reps: 10, weight_kg: 10 }]);
  /* English "do" is a verb, not Hinglish two. */
  assert.deepEqual(
    spoken("do chest press 10 reps 6 kilo").entries[0].sets,
    [{ reps: 10, weight_kg: 6 }]);
  const multi = spoken(
    "squad 60 kilo 8 reps phir chess press dus reps chhe kilo");
  assert.deepEqual(multi.entries.map((e) => e.name),
    ["Squat", "Chest press"]);
});

test("alternatives scored by parse quality, not recogniser order", () => {
  const best = L.voiceBestAlternative([
    { transcript: "chess dress ten raps", confidence: 0.95 },
    { transcript: "chest press 10 reps with 6 kgs", confidence: 0.4 },
    { transcript: "gibberish words", confidence: 0.9 }
  ], []);
  assert.equal(best.index, 1);
  assert.equal(best.converted.text, "Chest Press 6kgx10");
  /* A corrected near-miss still wins when every alternative is one. */
  const corrected = L.voiceBestAlternative([
    "gibberish words here",
    "chess press 10 reps 6 kilo"
  ], []);
  assert.equal(corrected.index, 1);
  assert.equal(corrected.converted.text, "Chest press 6kgx10");
  assert.equal(corrected.converted.corrections.length, 1);
  assert.equal(L.voiceBestAlternative([], []), null);
  assert.equal(L.voiceBestAlternative(["", "  "], []), null);
});

test("correction is conservative: known and genuine names untouched", () => {
  assert.equal(L.voiceCorrectExerciseName("Chest press", []), null);
  assert.equal(L.voiceCorrectExerciseName("Cable fly", []), null);
  assert.equal(L.voiceCorrectExerciseName("Plan", [], { timed: false }), null);
  assert.equal(
    L.voiceCorrectExerciseName("Plan", [], { timed: true }).name, "Plank");
  const custom = [{ name: "Chess press special", category: "strength" }];
  assert.equal(
    L.voiceCorrectExerciseName("Chess press special", custom), null);
});

test("new spoken staples are library exercises with guides", () => {
  const guides = fs.readFileSync(
    path.join(__dirname, "..", "js", "guides.js"), "utf8");
  for (const name of ["Treadmill", "Deadlift", "Shoulder press",
      "Bicep curl", "Calf raise", "Cycling"]) {
    assert.ok(L.EXERCISES.some((e) => e.name === name), name);
    assert.match(guides, new RegExp('"' + name + '": \\["'), name);
  }
  assert.equal(L.EXERCISES.length, 68);
});
