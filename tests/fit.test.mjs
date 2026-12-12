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

test("fit: auto fills the frame with portrait media and letterboxes everything else", () => {
  const F = load();
  const portrait = { width: 1080, height: 1920 };
  const landscape = { width: 1920, height: 1080 };
  const square = { width: 1000, height: 1000 };
  assert.equal(F.resolve("auto", portrait), "contain", "portrait keeps its current look, untouched");
  assert.equal(F.resolve("auto", landscape), "contain",
    "a wide clip can only fit a vertical frame by being contained; cropping it is the zoom the user reported");
  assert.equal(F.resolve("auto", square), "contain", "a square cannot fill 9:16 without cropping a third of it");
  assert.equal(F.resolve("auto", 0.5), "contain");
  assert.equal(F.resolve("auto", 1.5), "contain");
  assert.equal(F.resolve("auto", 16 / 9), "contain", "16:9 is not a special case, it is just wide");
  assert.equal(F.resolve("auto", 4 / 3), "contain", "4:3 is wide too");
  assert.equal(F.resolve("auto", null), "contain", "unknown media letterboxes rather than cropping");
  assert.equal(F.resolve("auto", { width: 0, height: 0 }), "contain", "unmeasured media is never cropped blind");
  assert.equal(F.resolve("auto", { width: 1080, height: 1080, kind: "photo" }), "contain", "the rule is shape, not kind");
});

test("fit: the explicit Fill choice still crops wide media, and never crops portrait", () => {
  const F = load();
  const portrait = { width: 1080, height: 1920 };
  const landscape = { width: 1920, height: 1080 };
  assert.equal(F.resolve("cover", portrait), "contain", "portrait is never cropped, even on Fill");
  assert.equal(F.resolve("cover", landscape), "cover", "Fill is the opt-in crop, so auto can be the safe one");
  assert.equal(F.resolve("contain", landscape), "contain");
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
