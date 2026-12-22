// node --test tests/  — each page loads, by an earlier <script> tag, every file its
// scripts require(). In Node require() finds the file itself; a browser only has the tags.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const pages = fs.readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, "index.html")))
  .map((d) => path.join(d.name, "index.html"))
  .concat("index.html");

for (const page of pages) {
  test(`${page} loads what its scripts require, in order`, () => {
    const dir = path.dirname(path.join(root, page));
    const html = fs.readFileSync(path.join(root, page), "utf8");
    const loaded = [];
    for (const [, src] of html.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/g)) {
      if (/^https?:/.test(src)) continue;
      const file = path.resolve(dir, src);
      const js = fs.readFileSync(file, "utf8");
      for (const [, dep] of js.matchAll(/require\("(\.[^"]+)"\)/g)) {
        const need = path.resolve(path.dirname(file), dep);
        assert.ok(loaded.includes(need), `${page}: ${path.relative(root, file)} needs ${path.relative(root, need)} loaded before it`);
      }
      loaded.push(file);
    }
  });
}
