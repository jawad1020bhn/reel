/* Edition 05 pure logic: ambient colour, palette ranking, dock state — plus the
   paint-law lint proven to fail on a seeded violation (Phase 2 gate). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createXR } from "./helpers/xr.mjs";

function load(file, name) {
  const { XR, load: ld } = createXR();
  ld(file);
  return XR.resolve(name);
}

/* ---------------------------------------------------------- ambient -- */
test("ambient: saturated artwork dominates the average", () => {
  const A = load("src/core/display/ambient.js", "core.display.ambient");
  // 2 red pixels + 2 black pixels (RGBA) -> result leans red, never pure black
  const [r, g, b] = A.average([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
  assert.ok(r > g && r > b, `expected red-leaning average, got ${r},${g},${b}`);
  assert.equal(A.average([]).join(","), "18,22,32", "empty sample falls back to obsidian");
});

test("ambient: toAmbient darkens into a deep flat tint", () => {
  const A = load("src/core/display/ambient.js", "core.display.ambient");
  const css = A.toAmbient([240, 240, 240]);
  const m = css.match(/rgb\((\d+) (\d+) (\d+)\)/);
  assert.ok(m, css);
  const lum = 0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3];
  assert.ok(lum <= 96, `ambient luminance ${lum} too hot for a text-safe field`);
});

test("ambient: computed once per key, then served from cache (LRU-capped)", () => {
  const A = load("src/core/display/ambient.js", "core.display.ambient");
  const px = [200, 60, 60, 255];
  const first = A.ambientFor("post:1", px);
  const second = A.ambientFor("post:1", [0, 0, 255, 255]); // different pixels, same key
  assert.equal(second, first, "second call must not resample");
  assert.equal(A.recall("post:1"), first);
  assert.equal(A.recall("missing"), "");
});

/* ------------------------------------------------------- palette rank -- */
test("paletteRank: prefix beats substring beats subsequence", () => {
  const R = load("src/core/query/palette-rank.js", "core.query.paletteRank");
  assert.ok(R.score("Library", "lib") > R.score("My library shelf", "lib"));
  assert.ok(R.score("My library shelf", "lib") > R.score("Lixybx", "lib"));
  assert.equal(R.score("Library", "zzz"), 0);
  assert.equal(R.score("anything", ""), 1, "empty query keeps everything");
});

test("paletteRank: rank() is stable and limited", () => {
  const R = load("src/core/query/palette-rank.js", "core.query.paletteRank");
  const items = [{ t: "Watch later" }, { t: "Watch" }, { t: "Watch party" }, { t: "Settings" }];
  const out = R.rank(items, "watch", (i) => i.t, 2);
  assert.deepEqual(out.map((i) => i.t), ["Watch", "Watch later"]);
});

/* -------------------------------------------------------------- dock -- */
test("dock: hides on scroll-down deep in a grid, returns on scroll-up", () => {
  const D = load("src/core/display/dock.js", "core.display.dock");
  let s = D.initial();
  s = D.next(s, 300, true);
  assert.equal(s.hidden, true);
  s = D.next(s, 260, true);
  assert.equal(s.hidden, false);
});

test("dock: hysteresis — small jitter never toggles it", () => {
  const D = load("src/core/display/dock.js", "core.display.dock");
  let s = D.next(D.initial(), 400, true);
  assert.equal(s.hidden, true);
  s = D.next(s, 403, true);
  assert.equal(s.hidden, true, "3px drift keeps state");
  s = D.next(s, 400, true);
  assert.equal(s.hidden, true);
});

test("dock: top of page and ineligible surfaces always show the dock", () => {
  const D = load("src/core/display/dock.js", "core.display.dock");
  let s = D.next(D.initial(), 500, true);
  assert.equal(s.hidden, true);
  s = D.next(s, 500, false); // Watch/searching: shell says not eligible
  assert.equal(s.hidden, false);
  s = D.next(s, 10, true);
  assert.equal(s.hidden, false, "near the top the dock is always there");
});

/* --------------------------------------------------- tokens / law ---- */
test("edition05: tokens carry the Obsidian Pulse palette, no Bebas", () => {
  const css = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");
  for (const needle of ["--signal: #c8f542", "--void: #05070a", "--bg: #090c11", "--panel-2: #181e29", "--pulse: #7c5cff", "--fs-floor: 12px"])
    assert.ok(css.includes(needle), `tokens.css must declare ${needle}`);
  assert.doesNotMatch(css, /bebas/i);
  assert.doesNotMatch(css, /#e01b33|#e50914/);
});

test("edition05: editorial.css is deleted; discover owns the hero rules", () => {
  assert.throws(() => readFileSync(new URL("../styles/editorial.css", import.meta.url), "utf8"));
  const manifest = readFileSync(new URL("../src/manifest.ts", import.meta.url), "utf8");
  assert.ok(!manifest.includes('"styles/editorial.css"'), "manifest must not ship editorial.css");
});

test("edition05: lint passes the repo and fails a seeded violation", () => {
  const lint = new URL("../tools/lint-edition05.mjs", import.meta.url).pathname;
  const ok = spawnSync(process.execPath, [lint], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);

  const root = mkdtempSync(join(tmpdir(), "ed05-"));
  mkdirSync(join(root, "styles/features"), { recursive: true });
  writeFileSync(join(root, "styles/tokens.css"), ":root{--signal: #c8f542;}\n");
  writeFileSync(join(root, "styles/features/watch.css"),
    ".x { backdrop-filter: blur(8px); transition: all 200ms; font-size: 9px; }\n");
  const bad = spawnSync(process.execPath, [lint, root], { encoding: "utf8" });
  assert.equal(bad.status, 1, "seeded violations must fail the lint");
  assert.match(bad.stderr, /backdrop-filter/);
  assert.match(bad.stderr, /transition: all/);
});
