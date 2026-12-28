"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../js/logic.js");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("Christmas season is Dec 20-Jan 1 local, then snow/logo retire", () => {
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

test("seasonal wiring: pre-paint class, logo spots, classic manifest, precache", () => {
  const html = read("index.html");
  assert.match(html, /classList\.add\("christmas"\)/);
  assert.match(html, /season-logo-splash/);
  assert.match(html, /season-logo-welcome/);
  assert.doesNotMatch(html, /season-logo-header/); // logo never in slim header
  assert.match(html, /Merry Christmas/);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  // Manifest is static (no date logic), so it stays classic year-round:
  // new installs never pick up the wreath or pine splash colour.
  assert.equal(manifest.icons[0].src, "icons/icon.svg");
  assert.ok(!manifest.icons.some((i) => i.src === "icons/icon-christmas.svg"));
  assert.equal(manifest.theme_color, "#060d1d");
  assert.equal(manifest.background_color, "#060d1d");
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

function christmasTokens(css, marker, selector = "html.christmas:root {") {
  const at = css.indexOf(marker);
  assert.ok(at >= 0, `missing ${marker}`);
  const open = css.indexOf(selector, at);
  assert.ok(open >= 0, `missing ${selector} after ${marker}`);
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

test("Permanent light white/blue/red year-round, AA pairs, darks untouched", () => {
  const css = read("css/styles.css");
  const light = christmasTokens(css, "Permanent light scheme, white/blue/red", ":root {");
  // Only white, blue and red: pale-blue canvas, white cards, navy text.
  assert.equal(light["--paper"], "#eef5ff");
  assert.equal(light["--card"], "#ffffff");
  assert.equal(light["--ink"], "#0a1f44");
  assert.equal(light["--line-strong"], "#6f97c9");
  assert.equal(light["--pulse"], "#c1273f");
  // No pine/gold hues survive in light tokens: every token is a blue
  // (blue channel dominant) or a red (red channel dominant).
  for (const [name, hex] of Object.entries(light)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(b >= g || r >= g, `${name} ${hex} is not blue/red family`);
    assert.ok(!(g > r && g > b), `${name} ${hex} reads green/pine`);
  }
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
  // Ring arcs (blue readiness/progress, red effort) are graphics:
  // >= 3:1 against track and disc.
  for (const arc of ["#1456a0", "#b51f38", "#1d5fae"]) {
    assert.ok(contrast(arc, light["--track"]) >= 3, `${arc} vs track`);
    assert.ok(contrast(arc, light["--ring-disc"]) >= 3, `${arc} vs disc`);
  }
  // Permanent components are NOT christmas-scoped: they apply on
  // Jan 2 and in July exactly as on Dec 25. No pine/gold leftovers.
  const permBlock = css.slice(css.indexOf("Permanent light scheme"),
    css.indexOf("Christmas season (Dec 20-Jan 1"));
  assert.match(permBlock, /@media \(prefers-color-scheme: light\)/);
  assert.match(permBlock, /\.ring-progress \.ring-arc \{ stroke: #1d5fae; \}/);
  assert.match(permBlock, /\.ring-effort \.ring-arc \{ stroke: #b51f38; \}/);
  assert.match(permBlock, /\.ring-readiness \.ring-arc \{ stroke: #1456a0; \}/);
  assert.match(permBlock, /\.bottom-nav \{/);
  assert.match(permBlock, /\.btn-primary \{/);
  assert.doesNotMatch(permBlock, /christmas|sparkle/);
  assert.doesNotMatch(permBlock, /#0f4427|#175c36|#082417|#dde8d0|#8a5a00|#d99a26|#f2622e|#6d3bd1|rgba\(20,83,45|rgba\(185,122,18/);
  // Snow is seasonal only, in both schemes.
  assert.match(css, /html\.christmas body::before/);
  assert.doesNotMatch(css, /(?<!html\.christmas )body::before \{[^}]*christmas-sparkle/);
  const lightXmas = css.slice(css.indexOf("Christmas light scheme:"));
  assert.match(lightXmas, /christmas-sparkle-light/);
  assert.match(lightXmas, /rgba\(125,184,255/);
  // Pine Christmas tokens/components are dark-scheme only, so they
  // can never override the permanent light scheme in season.
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\nhtml\.christmas:root \{\n  --ink-navy: #0a2a1c;/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\nhtml\.christmas \.bib \{/);
  // Critical splash/welcome styles: permanent light palette without
  // snow; Christmas light adds the snow dots on the same palette.
  const html = read("index.html");
  assert.match(html, /@media \(prefers-color-scheme:light\)\{\nhtml,body\{background:#eef5ff\}/);
  assert.match(html, /prefers-color-scheme:light[\s\S]*html\.christmas #ip-splash\{color:#0a1f44/);
  assert.match(html, /#eef5ff/);
  // Date x scheme matrix for theme-color, pre-paint and in app.js:
  // light always #eef5ff, dark classic #060d1d, dark Christmas pine.
  assert.match(html, /light\?"#eef5ff":\(festive\?"#071a12":"#060d1d"\)/);
  assert.match(read("js/app.js"),
    /light \? "#eef5ff" : \(festive \? "#071a12" : "#060d1d"\)/);
  // Classic dark (outside Christmas) tokens unchanged.
  assert.match(css, /--paper: #060d1d;/);
  assert.match(css, /--card: #101a2e;/);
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
