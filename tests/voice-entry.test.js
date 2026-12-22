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
  assert.match(app, /result\.isFinal\) appendVoiceTranscript/);
  assert.match(app, /isn't supported in this browser/);
  assert.match(app, /keyboard's mic/);
  assert.match(app, /not-allowed/);
  assert.match(css, /\.voice-btn \{[^}]*min-height: 44px/);
  assert.match(css, /\.voice-btn\.listening/);
});
