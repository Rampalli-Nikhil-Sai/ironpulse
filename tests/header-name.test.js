"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../js/logic.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

/* Name-column widths on a 320px phone: the normal identity column
 * leaves roughly 72px for the name beside the avatar; expanded
 * across the header it leaves roughly 242px. */
const NORMAL = 72;
const EXPANDED = 242;

test("header name auto-fit: short name stays full size, one line", () => {
  const plan = Logic.headerNameFit("Rampalli", NORMAL, EXPANDED);
  assert.equal(plan.expanded, false);
  assert.equal(plan.fontSize, 12);
});

test("header name auto-fit: medium name shrinks before expanding", () => {
  const plan = Logic.headerNameFit("Rampalli Nikhil", NORMAL, EXPANDED);
  assert.equal(plan.expanded, false);
  assert.ok(plan.fontSize < 12 && plan.fontSize >= 10,
    `expected shrink to 10-11.5px, got ${plan.fontSize}`);
});

test("header name auto-fit: long name expands identity, still readable", () => {
  const plan = Logic.headerNameFit("Rampalli Nikhil Sai Venkata", NORMAL, EXPANDED);
  assert.equal(plan.expanded, true);
  assert.ok(plan.fontSize >= 10, `got ${plan.fontSize}`);
});

test("header name auto-fit: 40-character name fits expanded, never truncated", () => {
  const name = "Rampalli Nikhil Sai Venkata Narayana Rao";
  assert.equal(name.length, 40);
  const plan = Logic.headerNameFit(name, NORMAL, EXPANDED);
  assert.equal(plan.expanded, true);
  assert.ok(plan.fontSize >= 8, `got ${plan.fontSize}`);
  // Even an all-caps 40-character name gets an expanded plan; the
  // measured DOM pass shrinks further rather than truncating.
  const caps = Logic.headerNameFit("A".repeat(40), NORMAL, EXPANDED);
  assert.equal(caps.expanded, true);
  assert.ok(caps.fontSize >= 8);
});

test("header: no logo beside profile; splash/welcome/icon keep it", () => {
  const html = read("index.html");
  const header = html.slice(html.indexOf('<header class="bib"'),
    html.indexOf("</header>"));
  assert.doesNotMatch(header, /season-logo/);
  assert.doesNotMatch(header, /icon-christmas/);
  assert.match(html, /season-logo-splash/);
  assert.match(html, /season-logo-welcome/);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.icons[0].src, "icons/icon-christmas.svg");
  assert.doesNotMatch(read("css/styles.css"), /season-logo-header/);
});

test("header name CSS/JS: one line, no ellipsis, measured shrink + expand", () => {
  const css = read("css/styles.css");
  const nameBlock = css.slice(css.indexOf(".bib-name {"),
    css.indexOf("}", css.indexOf(".bib-name {")));
  assert.match(nameBlock, /white-space: nowrap/);
  assert.match(nameBlock, /max-width: none/);
  assert.doesNotMatch(nameBlock, /ellipsis/);
  assert.doesNotMatch(css, /\.bib-name \{[^}]*max-width: [0-9]/);
  assert.match(css, /\.bib-bar--name-expanded/);
  assert.match(css, /grid-template-areas: "identity identity" "center streak"/);
  const app = read("js/app.js");
  assert.match(app, /function fitBibName\(\)/);
  assert.match(app, /name\.scrollWidth <= name\.clientWidth \+ 1/);
  assert.match(app, /bib-bar--name-expanded/);
  assert.match(app, /addEventListener\("resize", queueFitBibName\)/);
  assert.match(app, /queueFitBibName\(\);\n/);
});
