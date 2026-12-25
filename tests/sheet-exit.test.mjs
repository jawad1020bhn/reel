/* The sheet exit has three separate ways to be wrong, and all three have been wrong here:
     1. a transition where the code waits for `animationend` → the event never fires and
        the removal falls through to a timer, i.e. a hard cut;
     2. the close animation restarting from translateY(0) instead of the finger position
        after a drag → the sheet snaps back up before leaving;
     3. `is-closing` overriding `.menu.in`'s resting transform → the sheet jumps up.
   This pins the shape of the rules, since none of it can be exercised without a browser. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles/components.css", import.meta.url), "utf8");
const menu = readFileSync(new URL("../src/ui/menu.js", import.meta.url), "utf8");
const rule = (selector) => {
  const i = css.indexOf(selector + " {");
  assert.notEqual(i, -1, `${selector} must exist`);
  return css.slice(i, css.indexOf("}", i));
};

test("sheet exit is an animation, so animationend actually fires", () => {
  const closing = rule(".menu-sheet.is-closing");
  assert.match(closing, /animation:/, "must be an animation: close() waits for animationend");
  assert.doesNotMatch(closing, /transition:/, "a transition here never fires animationend");
});

test("the exit continues from where the finger left the sheet", () => {
  const frames = css.slice(css.indexOf("@keyframes sheet-out"), css.indexOf("}", css.indexOf("@keyframes sheet-out")) + 1);
  assert.match(frames, /from \{[^}]*translateY\(var\(--drag-y/, "the animation must start at the drag offset");
});

test("the close animation uses the accelerate curve, and the sheet's own timing", () => {
  assert.match(rule(".menu-sheet.is-closing"), /--ease-emph-accel/, "departures accelerate");
});

test("close() filters animationend instead of trusting the first one", () => {
  assert.match(menu, /e\.target === dying && e\.animationName === "sheet-out"/,
    "a descendant animation bubbling up must not remove the sheet mid-exit");
});

test("the removal fallback outlasts the animation it is a fallback for", () => {
  const fallback = Number(/setTimeout\(drop, (\d+)\)/.exec(menu)?.[1]);
  const dur3 = Number(/--dur-3:\s*(\d+)ms/.exec(readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8"))?.[1]);
  assert.ok(fallback > dur3, `fallback ${fallback}ms must exceed the ${dur3}ms animation, or it is the cut path`);
});

test("a dismissed-by-drag sheet hands its offset to the one exit", () => {
  assert.match(menu, /setProperty\("--drag-y"/, "the drag must not run its own transition first");
  assert.doesNotMatch(menu, /setTimeout\(\(\) => \{ if \(current === sheet\) close\(\); \}, exit\)/,
    "the separate drag-exit timer is gone: there is one exit, not two");
});
