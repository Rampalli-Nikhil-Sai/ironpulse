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

function christmasTokens(css, marker) {
  const at = css.indexOf(marker);
  assert.ok(at >= 0, `missing ${marker}`);
  const open = css.indexOf("html.christmas:root {", at);
  const block = css.slice(open, css.indexOf("\n  }", open));
  const tokens = {};
  for (const m of block.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{6})/gi)) {
    tokens[m[1]] = m[2].toLowerCase();
  }
  return tokens;
}
function luminance(hex) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("Christmas light scheme deepened, AA pairs, dark untouched", () => {
  const css = read("css/styles.css");
  const light = christmasTokens(css, "Christmas light scheme, deepened");
  // Deeper canvas/cards/text than the washed-out first palette.
  assert.equal(light["--paper"], "#dde8d0");
  assert.equal(light["--card"], "#fffdf7");
  assert.equal(light["--ink"], "#0c2418");
  assert.equal(light["--line-strong"], "#5f7f63");
  const textPairs = [
    ["--ink", "--paper"], ["--ink", "--card"], ["--ink-soft", "--paper"],
    ["--ink-soft", "--card"], ["--ink-soft", "--card-soft"],
    ["--navy", "--card"], ["--chip-fg", "--chip-bg"],
    ["--pulse-deep", "--card"], ["--pulse-deep", "--pulse-soft"],
    ["--gold-deep", "--card"], ["--gold-deep", "--gold-soft"],
    ["--success", "--card"], ["--info", "--info-soft"],
    ["--danger", "--danger-soft"], ["--btn-fg", "--btn-bg"],
  ];
  for (const [fg, bg] of textPairs) {
    assert.ok(contrast(light[fg], light[bg]) >= 4.5,
      `${fg} on ${bg} = ${contrast(light[fg], light[bg]).toFixed(2)}`);
  }
  // Ring arcs are graphics: >= 3:1 against track and disc.
  for (const arc of ["#0f5c33", "#a81c34", "#8a5a00"]) {
    assert.ok(contrast(arc, light["--track"]) >= 3, `${arc} vs track`);
    assert.ok(contrast(arc, light["--ring-disc"]) >= 3, `${arc} vs disc`);
  }
  // Light-only component overrides live inside the light media block.
  const lightBlock = css.slice(css.indexOf("Christmas light scheme, deepened"));
  assert.match(lightBlock, /@media \(prefers-color-scheme: light\)/);
  assert.match(lightBlock, /christmas-sparkle-light/);
  assert.match(lightBlock, /html\.christmas \.ring-progress \.ring-arc \{ stroke: #8a5a00; \}/);
  assert.match(lightBlock, /html\.christmas \.bottom-nav \{/);
  // Dark scheme values exactly as shipped in v60 — do not drift.
  const dark = christmasTokens(css, "html.christmas:root {\n    --paper: #07130f");
  assert.deepEqual(
    Object.fromEntries(["--paper", "--card", "--ink", "--ink-soft", "--line",
      "--pulse", "--pulse-deep", "--gold-deep", "--info", "--ring-disc",
      "--chip-bg", "--track"].map((k) => [k, dark[k]])),
    {
      "--paper": "#07130f", "--card": "#102019", "--ink": "#f3f7f0",
      "--ink-soft": "#b7c9bb", "--line": "#294636", "--pulse": "#e63950",
      "--pulse-deep": "#ffb3ab", "--gold-deep": "#f2c14e",
      "--info": "#9fd8b4", "--ring-disc": "#0b1811",
      "--chip-bg": "#1a3527", "--track": "#244534",
    });
  assert.match(css, /html\.christmas \.ring-effort \.ring-arc \{ stroke: #e63950; \}/);
});
