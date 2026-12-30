/* Paint budget for the unbounded lists.

   Three screens render one element per item with no upper bound: History is one row per
   visit ("30 days" can be thousands), Creators is one card per creator ever saved from,
   Collections is one card per collection. Before this, opening either laid out and painted
   every single one — the scroll jank was proportional to how much the user had used the app,
   which is the worst way for a performance problem to scale.

   `content-visibility: auto` skips both layout and paint for what is off screen. The risk
   that makes people avoid it is scrollbar jitter from a wrong size guess, so every rule
   here also needs a `contain-intrinsic-size` that is accurate for that element. This test
   enforces the pairing: a list may not opt into content-visibility without declaring the
   size the browser should reserve. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ruleFor = (cssText, selector) => {
  const i = cssText.indexOf(selector + " {");
  if (i === -1) return null;
  return cssText.slice(i, cssText.indexOf("}", i));
};

const LISTS = [
  ["styles/features/history.css", ".hist-row"],
  ["styles/features/creators.css", ".creator-card"],
  ["styles/features/collections.css", ".coll-card"],
];

for (const [file, selector] of LISTS) {
  test(`paint budget: ${selector} skips off-screen layout and paint`, () => {
    const cssText = css(file);
    /* pick the last matching rule: these files override earlier declarations */
    const rules = [...cssText.matchAll(new RegExp(selector.replace(/\./g, "\\.") + " \\{[^}]*\\}", "g"))].map((m) => m[0]);
    assert.ok(rules.length > 0, `${selector} must exist in ${file}`);
    const withCV = rules.filter((r) => /content-visibility:\s*auto/.test(r));
    assert.ok(withCV.length > 0, `${selector} must opt into content-visibility: auto — the list is unbounded`);
    assert.ok(withCV.some((r) => /contain-intrinsic-size:\s*auto\s+\d+px/.test(r)),
      `${selector}: content-visibility without an accurate contain-intrinsic-size makes the scrollbar jump`);
  });
}

test("paint budget: the tile wall still skips what is scrolled away", () => {
  /* Edition 06 inversion: masonry windows the tile DOM (overscan + unmount), so
     .tile must NOT carry content-visibility — its intrinsic placeholder height
     (180px measured) never matched the real tile (119px), popping on recycle. */
  assert.doesNotMatch(ruleFor(css("styles/features/tiles.css"), ".tile") || "", /content-visibility\s*:/,
    "content-visibility on .tile is a wrong-height placeholder; windowing is the skip");
});

test("paint budget: no rule opts into content-visibility without a size hint", () => {
  const files = ["styles/components.css", "styles/features/tiles.css", "styles/features/history.css", "styles/features/creators.css", "styles/features/collections.css"];
  const offenders = [];
  for (const f of files) {
    for (const m of css(f).matchAll(/([^{}]+)\{([^}]*content-visibility:\s*auto[^}]*)\}/g)) {
      if (!/contain-intrinsic-size/.test(m[2])) offenders.push(`${f}: ${m[1].trim()}`);
    }
  }
  assert.equal(offenders.join(" | "), "", "every content-visibility: auto needs a contain-intrinsic-size beside it");
});
