"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../js/logic.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("Christmas season is Dec 20-Jan 1 local, then normal returns", () => {
  const at = (y, m, d) => new Date(y, m - 1, d, 12);
  assert.equal(Logic.isChristmasSeason(at(2026, 12, 19)), false);
  assert.equal(Logic.isChristmasSeason(at(2026, 12, 20)), true);
  assert.equal(Logic.isChristmasSeason(at(2026, 12, 25)), true);
  assert.equal(Logic.isChristmasSeason(at(2026, 12, 31)), true);
  assert.equal(Logic.isChristmasSeason(at(2027, 1, 1)), true);
  assert.equal(Logic.isChristmasSeason(at(2027, 1, 2)), false);
  assert.equal(Logic.isChristmasSeason(at(2026, 7, 25)), false);
  assert.equal(Logic.isChristmasSeason("not a date"), false);
});

test("Christmas logo asset: wreath, pulse, Santa hat, snow, star", () => {
  const svg = read("icons/icon-christmas.svg");
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.match(svg, /#0a2a1c|#14532d/); // deep pine
  assert.match(svg, /#c1273f|#e63950/); // cranberry
  assert.match(svg, /#f2c14e/); // warm gold
  assert.match(svg, /polyline/); // pulse line
  assert.match(svg, /Santa hat/);
  assert.match(svg, /wreath/);
});

test("seasonal wiring: pre-paint class, logo spots, manifest, precache", () => {
  const html = read("index.html");
  assert.match(html, /classList\.add\("christmas"\)/);
  assert.match(html, /season-logo-splash/);
  assert.match(html, /season-logo-welcome/);
  assert.match(html, /season-logo-header/);
  assert.match(html, /Merry Christmas/);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.icons[0].src, "icons/icon-christmas.svg");
  assert.ok(manifest.icons.some((i) => i.src === "icons/icon.svg"));
  assert.match(read("sw.js"), /icons\/icon-christmas\.svg/);
  assert.match(read("js/app.js"), /applySeasonalTheme/);
});

test("Christmas CSS: unified tokens, snow sparkle, reduced motion", () => {
  const css = read("css/styles.css");
  assert.match(css, /html\.christmas:root/);
  assert.match(css, /--pulse: #c1273f/);
  assert.match(css, /christmas-sparkle/);
  assert.match(css, /pointer-events: none/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*html\.christmas body::before \{ animation: none; \}/);
  // Layout/tour/nav untouched: seasonal rules restyle, never reflow nav.
  assert.doesNotMatch(css, /html\.christmas \.bottom-nav \{[^}]*display/);
});
