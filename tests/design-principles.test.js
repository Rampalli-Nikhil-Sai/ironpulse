"use strict";
/* 14 UI design principles audit (2026-12-22): wiring assertions for
 * the gaps fixed in v63 — undo, specific confirms, named icon
 * buttons, skip link, focus, described-by hints, nav keyboard. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const html = read("index.html");
const app = read("js/app.js");
const css = read("css/styles.css");
const sync = read("js/firebase-sync.js");

test("user control: deletes and import offer undo", () => {
  assert.match(app, /toast\("Workout deleted\.", 8000, "Undo"/);
  assert.match(app, /toast\("Weigh-in deleted\.", 8000, "Undo"/);
  assert.match(app, /"Undo import"/);
  assert.match(app, /className = "toast-action"/);
});

test("error prevention: destructive actions confirm specifically", () => {
  assert.match(app, /Delete \\u201c" \+ removed\.title/);
  assert.match(app, /XP and plan progress will be recalculated/);
  assert.match(app, /dated in the future/);
  assert.match(sync, /Sign out of IronPulse\? Your training stays safe/);
  assert.match(app, /That export looks empty, so nothing was imported/);
  assert.match(app, /not valid JSON/);
});

test("clarity/accessibility: icon buttons name their target", () => {
  assert.match(app, /aria-label="Delete ' \+ escapeHtml\(w\.title\)/);
  assert.match(app, /aria-label="Delete weigh-in of '/);
  assert.match(app, /aria-label="Remove set " \+ \(index \+ 1\)/);
  assert.match(app, /from this workout">✕/);
  assert.match(html, /class="skip-link" href="#main">Skip to main content/);
  assert.match(html, /<main id="main" tabindex="-1">/);
  assert.match(html, /aria-describedby="quick-examples"/);
  assert.match(html, /aria-describedby="weigh-hint"/);
  assert.match(app, /setAttribute\("aria-invalid", "true"\)/);
});

test("feedback/affordance: disabled is not busy; focus is visible", () => {
  assert.match(css, /\.btn\[disabled\] \{ opacity: 0\.55; cursor: not-allowed; \}/);
  assert.match(css, /\.btn\[aria-busy="true"\] \{ cursor: wait; \}/);
  assert.match(css, /a:focus-visible, input:focus-visible/);
  assert.match(css, /\.file-label:focus-within/);
  assert.match(css, /\.skip-link:focus/);
  assert.match(css, /\.toast-action \{[^}]*min-height: 44px/);
});

test("flexibility/efficiency: bottom nav arrow-key navigation", () => {
  assert.match(app, /event\.key === "ArrowRight"/);
  assert.match(app, /event\.key === "ArrowLeft"/);
  assert.match(app, /event\.key === "Home"/);
  assert.match(app, /event\.key === "End"/);
});

test("visible labels: every static form field is labelled", () => {
  const fields = html.match(/<(input|select|textarea)\b[^>]*>/g) || [];
  for (const tag of fields) {
    if (/type="(file|hidden)"/.test(tag)) continue;
    const id = (tag.match(/id="([^"]+)"/) || [])[1];
    if (!id) { // e.g. felt radios: wrapped in a label with text
      assert.ok(html.includes("<label>" + tag) ||
        new RegExp("<label[^>]*>\\s*" + tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(html),
        "unlabelled field: " + tag);
      continue;
    }
    const labelled = new RegExp(
      "<label[^>]*>(?:(?!</label>)[\\s\\S])*?id=\"" + id + "\"").test(html) ||
      new RegExp("aria-label=\"[^\"]+\"[^>]*id=\"" + id + "\"").test(html) ||
      tag.includes("aria-label=");
    assert.ok(labelled, "unlabelled field: " + tag);
  }
});
