/* The paint budget. A phone spends its time on layout and decode, and the feed
   keeps three cells mounted at once with only one visible. These pin the cheap
   wins so a refactor cannot quietly take them back. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("watch: an off-screen cell does not paint, and does not need containment to stop", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell\b[^{]*\{[^}]*will-change: transform/s, "the swipe needs a layer");
  /* Cells are absolutely positioned at inset:0, so their size never depends on
     their contents — content-visibility has nothing to save, and
     contain-intrinsic-size on them made a measured neighbour paint its chrome
     over the active cell. Hiding is the correct, cheaper answer. */
  assert.match(css, /\.cell:not\(\.is-active\) \{[^}]*visibility: hidden/s);
  assert.doesNotMatch(css, /contain-intrinsic-size:\s*auto\s+100dvh/);
});

test("tiles: artwork decodes off the main thread and loads lazily", () => {
  const src = read("src/ui/tile.js");
  assert.match(src, /decoding: "async"/, "a 40-tile grid must not decode on the main thread");
  assert.match(src, /loading: opts\.priority \? "eager" : "lazy"/, "only the first tile is eager");
});

test("tiles: the grid does not paint what is scrolled away", () => {
  const css = read("styles/components.css");
  assert.match(css, /\.tile\b[^{]*\{[^}]*content-visibility:\s*auto/s);
});
