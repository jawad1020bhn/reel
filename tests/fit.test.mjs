/* core.display.fit — one meaning for "fit", shared by Watch and the Viewer.
   Pure: no DOM, no prefs, so the decisions are unit-tested directly. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function load() {
  const modules = new Map();
  const XR = { define: (n, d, f) => modules.set(n, { d, f, api: null }), resolve(n) { const m = modules.get(n); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; } };
  runInNewContext(readFileSync(new URL("../src/core/display/fit.js", import.meta.url), "utf8"), { XR });
  return XR.resolve("core.display.fit");
}

test("fit: a stored value always resolves to a real mode", () => {
  const F = load();
  assert.equal(F.normalize("auto"), "auto");
  assert.equal(F.normalize("Fill"), "cover");
  assert.equal(F.normalize("cover"), "cover");
  assert.equal(F.normalize("letterbox"), "contain");
  assert.equal(F.normalize(""), "auto");
  assert.equal(F.normalize(undefined), "auto");
  assert.equal(F.normalize("nonsense"), "auto", "garbage falls back to the safe default");
});

test("fit: the Fit button cycles auto → fill → fit → auto", () => {
  const F = load();
  assert.equal(F.cycle("auto"), "cover");
  assert.equal(F.cycle("cover"), "contain");
  assert.equal(F.cycle("contain"), "auto");
  assert.equal(F.cycle("nonsense"), "cover", "an unknown mode cycles from the safe default");
});

test("fit: auto never crops vertical media, fills landscape media", () => {
  const F = load();
  const portrait = { width: 1080, height: 1920 };
  const landscape = { width: 1920, height: 1080 };
  const square = { width: 1000, height: 1000 };
  assert.equal(F.resolve("auto", portrait), "contain", "a reels-format clip is already framed");
  assert.equal(F.resolve("auto", landscape), "cover");
  assert.equal(F.resolve("auto", square), "cover");
  assert.equal(F.resolve("auto", 0.5), "contain");
  assert.equal(F.resolve("auto", 1.5), "cover");
  assert.equal(F.resolve("auto", null), "contain", "unknown media letterboxes rather than cropping");
});

test("fit: an explicit choice wins for every shape", () => {
  const F = load();
  const portrait = { width: 1080, height: 1920 };
  assert.equal(F.resolve("cover", portrait), "contain", "portrait is never cropped, even on Fill");
  assert.equal(F.resolve("contain", { width: 1920, height: 1080 }), "contain");
  assert.equal(F.resolve("contain", portrait), "contain");
});

test("fit: aspect comes from pixels first, then the stored ratio", () => {
  const F = load();
  assert.equal(F.aspectOf({ width: 1600, height: 800 }), 2);
  assert.equal(F.aspectOf({ width: 0, height: 0, aspect: 0.75 }), 0.75);
  assert.equal(F.aspectOf({}), 1);
  assert.equal(F.aspectOf(null), 1);
});

test("fit: the label matches what the user pressed", () => {
  const F = load();
  assert.equal(F.label("auto"), "Auto");
  assert.equal(F.label("cover"), "Fill");
  assert.equal(F.label("contain"), "Fit");
  assert.equal(F.label("bad"), "Auto");
});
