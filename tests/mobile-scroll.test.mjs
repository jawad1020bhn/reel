/* MOBILE.md M-01: touch-action on an ancestor wins over a descendant's
   overflow. The player roots must own the gesture, and the scrollers inside
   them must be handed their own axis back — otherwise a long caption and a
   40-thumbnail strip simply cannot be moved with a finger. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ruleOf = (css, selector) => {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].split("{").pop().split(",").map((s) => s.trim());
    if (sel.includes(selector)) return m[2];
  }
  return null;
};

test("watch: the root keeps the page gesture, the stage owns the swipe", () => {
  const css = read("styles/features/watch.css");
  assert.doesNotMatch(ruleOf(css, ".watch") || "", /touch-action:\s*none/, "M-01: the root must not kill the subtree");
  assert.match(ruleOf(css, ".cell-stage") || "", /touch-action:\s*none/, "the stage is what is swiped");
});

test("watch: the caption card can be panned", () => {
  assert.match(ruleOf(read("styles/features/watch.css"), ".watch-info-card") || "", /touch-action:\s*pan-y/);
});

test("watch: an album's carousel is a horizontal scroller, not a dead area", () => {
  assert.match(ruleOf(read("styles/features/watch.css"), ".carousel") || "", /touch-action:\s*pan-x/);
});

test("viewer: the strip pans sideways and the details card pans down", () => {
  const css = read("styles/features/viewer.css");
  assert.match(ruleOf(css, ".viewer-strip") || "", /touch-action:\s*pan-x/);
  assert.match(ruleOf(css, ".viewer-info-card") || "", /touch-action:\s*pan-y/);
});
