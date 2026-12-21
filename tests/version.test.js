"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("service worker cache version equals every asset ?v= version", () => {
  const sw = read("sw.js");
  const cache = sw.match(/ironpulse-v(\d+)/);
  assert.ok(cache, "sw.js declares an ironpulse-vN cache name");
  const version = cache[1];

  const files = ["index.html", "sw.js"];
  for (const name of fs.readdirSync(path.join(root, "js"))) {
    if (name.endsWith(".js")) files.push(path.join("js", name));
  }

  let checked = 0;
  for (const file of files) {
    const text = read(file);
    for (const match of text.matchAll(/\?v=(\d+)/g)) {
      checked += 1;
      assert.equal(
        match[1],
        version,
        `${file} has ?v=${match[1]} but cache is ironpulse-v${version}`
      );
    }
    for (const match of text.matchAll(/ironpulse-v(\d+)/g)) {
      assert.equal(
        match[1],
        version,
        `${file} mentions ironpulse-v${match[1]} but cache is v${version}`
      );
    }
  }
  assert.ok(checked >= 10, `expected many versioned assets, saw ${checked}`);
});
