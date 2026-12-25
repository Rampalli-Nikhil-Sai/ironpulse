"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Logic = require("../js/logic.js");

test("clearing insight hides same day/copy, new day or insight returns", () => {
  const insight = { sentence: "Steady does it.", why: "Readiness is fine." };
  const id = Logic.insightIdentity("2026-12-21", insight);
  assert.equal(Logic.INSIGHT_DISMISSED_KEY, "ironpulse.insightDismissed");
  assert.equal(Logic.shouldShowInsight("", id), true);
  assert.equal(Logic.shouldShowInsight(id, id), false);
  assert.equal(Logic.shouldShowInsight(id,
    Logic.insightIdentity("2026-12-22", insight)), true);
  assert.equal(Logic.shouldShowInsight(id,
    Logic.insightIdentity("2026-12-21",
      { sentence: "Recovery today.", why: insight.why })), true);
  assert.equal(Logic.shouldShowInsight(id,
    Logic.insightIdentity("2026-12-21",
      { sentence: insight.sentence, why: "Changed why." })), true);
});

test("merged Today briefing has accessible clear button and Why stays", () => {
  const app = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  const css = fs.readFileSync(__dirname + "/../css/styles.css", "utf8");
  assert.match(app, /aria-label="Clear today briefing"/);
  assert.match(app, /id="briefing-clear-btn"/);
  assert.match(app, /disclosureHtml\("today-briefing-why", "Why\?"/);
  assert.match(app, /localStorage\.setItem\(INSIGHT_DISMISSED_KEY/);
  assert.equal((app.match(/wireTodayBriefingClear\(\);/g) || []).length, 2);
  assert.match(css, /\.briefing-clear \{[^}]*width: 44px; height: 44px/);
});
