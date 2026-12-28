"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../js/logic.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

/* Name-column width on a 320px phone: equal 1fr side columns around
 * the centred Level/XP segment leave roughly 72px for the stacked
 * identity (avatar above name), so the name gets the full column. */
const LEFT = 72;

test("header name auto-fit: short name stays full size, one line", () => {
  const plan = Logic.headerNameFit("Rampalli", LEFT);
  assert.equal(plan.expanded, false);
  assert.equal(plan.fontSize, 12);
});

test("header name auto-fit: longer names shrink inside the left column", () => {
  for (const name of ["Rampalli Nikhil", "Rampalli Nikhil Sai Venkata",
    "Rampalli Nikhil Sai Venkata Narayana Rao", "A".repeat(40)]) {
    const plan = Logic.headerNameFit(name, LEFT);
    assert.equal(plan.expanded, false, name);
    assert.ok(plan.fontSize < 12 && plan.fontSize >= 3,
      `${name}: expected shrink within left column, got ${plan.fontSize}`);
  }
});

test("header: Level segment is exactly centred by equal side columns", () => {
  const css = read("css/styles.css");
  const bar = css.slice(css.indexOf(".bib-bar {"),
    css.indexOf("}", css.indexOf(".bib-bar {")));
  // Equal 1fr left/right columns => the auto centre column's midpoint
  // is the bar's midpoint (screen centre), whatever the name/streak.
  assert.match(bar, /grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/);
  assert.match(bar, /grid-template-areas: "identity center streak"/);
  const center = css.slice(css.indexOf(".bib-center {"),
    css.indexOf("}", css.indexOf(".bib-center {")));
  assert.match(center, /justify-self: center/);
  assert.match(center, /text-align: center/);
  // Nothing may move it: no expanded-name layout anywhere.
  assert.doesNotMatch(css, /bib-bar--name-expanded/);
  assert.doesNotMatch(read("js/app.js"), /bib-bar--name-expanded/);
  // XP details under Level N: one line only, inside a capped centre
  // segment that never widens (so centre + full name are preserved).
  assert.match(center, /width: min\(12rem, 50vw\)/);
  const xp = css.slice(css.indexOf(".xp-label {"),
    css.indexOf("}", css.indexOf(".xp-label {")));
  assert.match(xp, /white-space: nowrap/);
  assert.doesNotMatch(xp, /white-space: normal|overflow-wrap|text-wrap/);
  assert.doesNotMatch(xp, /ellipsis/);
});

test("header: no logo beside profile; splash/welcome keep it, manifest classic", () => {
  const html = read("index.html");
  const header = html.slice(html.indexOf('<header class="bib"'),
    html.indexOf("</header>"));
  assert.doesNotMatch(header, /season-logo/);
  assert.doesNotMatch(header, /icon-christmas/);
  assert.match(html, /season-logo-splash/);
  assert.match(html, /season-logo-welcome/);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.icons[0].src, "icons/icon.svg");
  assert.ok(!manifest.icons.some((i) => i.src === "icons/icon-christmas.svg"));
  assert.doesNotMatch(read("css/styles.css"), /season-logo-header/);
});

test("header name CSS/JS: one line, no ellipsis, measured shrink only", () => {
  const css = read("css/styles.css");
  const nameBlock = css.slice(css.indexOf(".bib-name {"),
    css.indexOf("}", css.indexOf(".bib-name {")));
  assert.match(nameBlock, /white-space: nowrap/);
  assert.match(nameBlock, /max-width: none/);
  assert.doesNotMatch(nameBlock, /ellipsis/);
  assert.doesNotMatch(css, /\.bib-name \{[^}]*max-width: [0-9]/);
  const app = read("js/app.js");
  assert.match(app, /function fitBibName\(\)/);
  assert.match(app, /name\.scrollWidth <= name\.clientWidth \+ 1/);
  assert.match(app, /addEventListener\("resize", queueFitHeader\)/);
  assert.match(app, /queueFitBibName\(\);\n/);
});

test("header XP line auto-fit: one line, shrinks inside centre segment", () => {
  // Centre segment cap on a 320px phone: min(12rem, 50vw) = 160px.
  const CENTER = 160;
  const typical = Logic.headerXpFit("76 XP / 250 XP to Level 2", CENTER);
  assert.equal(typical.fontSize, 11);
  assert.equal(typical.letterSpacingEm, 0);
  for (const label of ["1,800 XP / 2,700 XP to Level 6",
    "17,200 XP / 23,200 XP to Level 17",
    "23,200 XP / 29,200 XP to Level 18"]) {
    const plan = Logic.headerXpFit(label, CENTER);
    assert.ok(plan.fontSize < 11 && plan.fontSize >= 6,
      `${label}: expected shrink to fit one line, got ${plan.fontSize}`);
    assert.ok(plan.letterSpacingEm < 0,
      `${label}: letter spacing should tighten as it shrinks`);
  }
  const app = read("js/app.js");
  assert.match(app, /function fitBibXp\(\)/);
  assert.match(app, /label\.scrollWidth <= label\.clientWidth \+ 1/);
  assert.match(app, /queueFitBibXp\(\);\n  \}/);
  assert.match(app, /addEventListener\("resize", queueFitHeader\)/);
});
