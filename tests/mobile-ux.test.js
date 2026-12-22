"use strict";
/* Mobile UX 10 practices audit (2026-12-22, v64): finger targets,
 * thumb-reach Save, right keyboards, one filled action, tap
 * feedback, hash-routed Back, permissions on use, speed, draft
 * autosave for interruptions, pinch-zoom/text scaling. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { L } = require("./helpers.js");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const html = read("index.html");
const app = read("js/app.js");
const css = read("css/styles.css");
const sync = read("js/firebase-sync.js");

test("1 targets: 48px primary/nav, 44px secondary, 8px+ gaps", () => {
  assert.match(css, /\.btn \{ min-height: 48px; \}/);
  assert.match(css, /\.btn-small \{ min-height: 44px; \}/);
  assert.match(css, /\.nav-btn \{ min-height: 56px; \}/);
  assert.match(css, /\.bottom-nav \{ column-gap: 8px; \}/);
  assert.match(css, /\.dist-toggle \{ gap: 8px; \}/);
  assert.match(css, /\.help-btn \{[^}]*width: 44px; height: 44px/);
  assert.match(css, /\.set-chip \{[^}]*min-height: 44px/);
  assert.match(css, /\.quick-suggest \{[^}]*min-height: 44px/);
});

test("2 thumb reach: Log Save sticks above the bottom nav", () => {
  assert.match(html, /class="log-save-bar"/);
  assert.match(html, /id="log-save-btn"/);
  assert.match(css, /\.log-save-bar \{[^}]*position: sticky;[^}]*bottom: calc\(84px \+ env\(safe-area-inset-bottom\)\)/s);
  assert.match(css, /\.log-save-bar \.btn-wide \{[^}]*min-height: 52px/);
});

test("3 typing: right keyboards, no autocorrect on shorthand/auth", () => {
  assert.match(html, /id="log-duration"[^>]*inputmode="numeric"[^>]*autocomplete="off"[^>]*enterkeyhint="next"/);
  assert.match(html, /id="log-distance"[^>]*inputmode="decimal"[^>]*enterkeyhint="done"/);
  assert.match(html, /id="quick-entry"[^>]*autocorrect="off"[^>]*spellcheck="false"/);
  assert.match(html, /id="profile-name"[^>]*autocomplete="name"[^>]*autocapitalize="words"/);
  assert.match(html, /id="weigh-kg"[^>]*inputmode="decimal"[^>]*enterkeyhint="done"/);
  assert.match(app, /data-field="reps"[^>]*inputmode="numeric" autocomplete="off"/);
  assert.match(app, /data-field="weight_kg"[^>]*inputmode="decimal" autocomplete="off"/);
  assert.match(sync, /inputmode="email" autocapitalize="none" autocorrect="off"/);
  assert.match(sync, /enterkeyhint="go"/);
});

test("4 one filled main action per screen", () => {
  /* Log: Save is the filled action; Quick Add is secondary. */
  assert.match(html, /class="btn btn-ghost" id="quick-add"/);
  assert.match(html, /class="btn btn-primary btn-wide" id="log-save-btn"/);
  /* Today: Log this session filled; first-run Got it secondary. */
  assert.match(app, /btn btn-primary btn-wide" id="log-today-btn"/);
  assert.match(app, /btn btn-ghost" id="first-run-btn"/);
});

test("5 every tap answers: global active feedback, reduced-motion safe", () => {
  assert.match(css, /button:not\(\[disabled\]\):active, summary:active/);
  assert.match(css, /touch-action: manipulation/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*button:not\(\[disabled\]\):active/);
});

test("6 platform navigation: 5 hash tabs, Back walks tabs", () => {
  assert.deepEqual(L.APP_VIEWS,
    ["today", "week", "log", "stats", "rewards"]);
  assert.equal(L.viewFromHash("#log"), "log");
  assert.equal(L.viewFromHash("#/stats"), "stats");
  assert.equal(L.viewFromHash("#main"), null);
  assert.equal(L.viewFromHash(""), null);
  assert.equal(L.hashForView("rewards"), "#rewards");
  assert.equal(L.hashForView("bogus"), "#today");
  assert.equal((html.match(/class="nav-btn/g) || []).length, 5);
  assert.match(app, /global\.history\.pushState\(\{ view: view \}/);
  assert.match(app, /addEventListener\("popstate", handleHistoryNavigation\)/);
  assert.match(app, /addEventListener\("hashchange", handleHistoryNavigation\)/);
  /* Tour steps add no history entries to unwind. */
  assert.match(app, /switchView\(step\.view \|\| "today", true, \{ history: "none" \}\)/);
});

test("7 value before ask: permissions only on use", () => {
  /* Mic starts only from the Voice tap; photo only from its label. */
  assert.match(app, /\$\("voice-entry"\)\.addEventListener\("click", toggleVoiceEntry\)/);
  assert.doesNotMatch(app, /getUserMedia/);
  assert.match(html, /id="profile-photo" accept="image\/\*"/);
  /* Sign-in gate is the owner's chosen flow, value stated first. */
  assert.match(html, /Adaptive sessions, tendon-first strength/);
});

test("8 speed: deferred scripts, shorter splash minimum", () => {
  for (const name of ["library", "logic", "guides", "app"]) {
    assert.match(html, new RegExp(
      '<script defer src="js/' + name + '\\.js\\?v=\\d+"></script>'));
  }
  assert.match(html, /var MIN_MS = reduced \? 250 : 650;/);
  assert.match(html, /var MAX_MS = 2500;/);
});

test("9 interruptions: log draft sanitises, expires, restores", () => {
  const now = Date.now();
  const draft = L.sanitiseLogDraft({
    saved_at: now, dirty: true, date: "2026-12-22",
    title: "Strength A", category: "strength", category_touched: true,
    duration: "45", distance: "", duration_source: "hand",
    pending_session_key: "strength-a", pending_session_index: 3,
    quick_entry: "Squat 60x8x3", felt: "hard", soreness: 2,
    exercises_expanded: true,
    exercises: [{ name: "Squat", category: "strength",
      sets: [{ reps: 8, weight_kg: 60 }, { reps: "bad" }] }]
  }, now);
  assert.equal(draft.title, "Strength A");
  assert.equal(draft.pending_session_index, 3);
  assert.deepEqual(draft.exercises[0].sets[0], { reps: 8, weight_kg: 60 });
  assert.equal(L.logDraftHasContent(draft), true);
  /* Blank form is not a draft; stale/corrupt drafts are dropped. */
  assert.equal(L.logDraftHasContent(L.sanitiseLogDraft(
    { saved_at: now, date: "2026-12-22", exercises: [] }, now)), false);
  assert.equal(L.sanitiseLogDraft(
    { saved_at: now - 15 * 86400000, dirty: true }, now), null);
  assert.equal(L.sanitiseLogDraft("junk", now), null);
  assert.equal(L.sanitiseLogDraft(null, now), null);
  /* Wiring: autosave on edit, flush on hide/pagehide, restore on
   * load, clear on save/blank rebuild, preserved across cloud sync. */
  assert.match(app, /\$\("log-form"\)\.addEventListener\("input", scheduleLogDraftSave\)/);
  assert.match(app, /addEventListener\("pagehide"/);
  assert.match(app, /if \(document\.hidden\) \{\s*\/\* Call\/app-switch/);
  assert.match(app, /var restoredDraft = restoreLogDraft\(\);/);
  assert.match(app, /id="clear-log-draft"|clear-log-draft/);
  assert.match(html, /id="log-draft-status"/);
  assert.match(html, /id="clear-log-draft"/);
  assert.match(app, /captureLogDraft\(\)/);
  assert.match(app, /restoreLogDraft\(draft\)/);
});

test("10 accessibility: pinch-zoom on, rem text, real skip link", () => {
  assert.match(html,
    /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale/);
  assert.match(css, /--text-body: 0\.875rem/);
  assert.match(css, /font-size: max\(16px, 1rem\)/);
  /* Skip link is real markup after <body>, not a CSS comment. */
  assert.match(html,
    /<body>\s*<a class="skip-link" href="#main">Skip to main content<\/a>/);
});
