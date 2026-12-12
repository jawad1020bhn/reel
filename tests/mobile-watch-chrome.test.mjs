/* The phone player's chrome must not sit on top of itself.
   Two separate bugs live here:
     1. a neighbour cell that is off-screen but still MEASURED (ContentVisibility)
        keeps painting its controls over the active cell;
     2. the carousel's dots and counter are positioned against the cell, not
        against the header, so they land inside the title row.
   Both are visible on a phone as overlapping text at the top of the player. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a neighbour cell never paints over the active one", () => {
  const css = read("styles/features/watch.css");
  /* `.is-active` must win the stack, or a measured neighbour's bar/top/arrows
     show through the clip that is playing. */
  assert.match(css, /\.cell\.is-active\s*\{[^}]*z-index:\s*\d+/s,
    "the active cell needs a z-index above its neighbours");
});

test("a neighbour cell's chrome and media do not paint", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell:not\(\.is-active\)[^{]*\{[^}]*visibility:\s*hidden/s,
    "only the active cell's controls may be visible");
});

test("containment only applies where layout can be skipped safely", () => {
  const css = read("styles/features/watch.css");
  /* `.cell` is absolutely positioned with inset:0 — its size never depends on
     its contents, so an intrinsic-size guess buys nothing and risks a 0-height
     containing block for the bar/top overlays. */
  assert.doesNotMatch(css, /contain-intrinsic-size:\s*auto\s+100dvh/,
    "inset:0 cells are already size-independent; do not guess their height");
});

test("the carousel's dots and counter clear the phone header", () => {
  const css = read("styles/features/watch.css");
  const phone = css.slice(css.indexOf("@media (max-width: 899px)"));
  assert.match(phone, /\.carousel-dots\s*\{[^}]*top:\s*calc\([^)]*--inset-t/s,
    "the dots must be pushed below the header on a phone, notch included");
  assert.match(phone, /\.carousel-counter\s*\{[^}]*top:\s*calc\([^)]*--inset-t/s);
});
