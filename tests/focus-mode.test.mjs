/* Focus mode is a state the person chose; the idle fade is the app guessing.
   Those two must never share a switch — if they do, the feed will "helpfully"
   pop the chrome out of focus, or refuse to fade because focus is on, and both
   read as a bug. Mounting the whole feed needs a browser, so this test reads the
   real source and the real stylesheet and pins the wires instead:
   `f` exists, Esc leaves focus before it leaves the feed, the idle clock is
   gated on !focus, the choice is remembered, and every piece of chrome that
   focus is meant to hide has a rule that hides it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const feed = file("src/features/watch/index.js");
const css = file("styles/features/watch.css");

/* the body of a named function, from its signature to the matching close brace */
function bodyOf(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `expected a ${name} function`);
  const open = src.indexOf("{", src.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced braces in ${name}`);
}

test("focus: `f` toggles it and Esc leaves focus before leaving the feed", () => {
  const keys = bodyOf(feed, "bindKeys");
  assert.match(keys, /b\(\s*"f"\s*,\s*\(\)\s*=>\s*toggleFocus\(\)/, "`f` is bound to the toggle");
  const esc = keys.slice(keys.indexOf('b("escape"'));
  const order = ["closeWall", "closeInfo", "setFocus(false", "nav.back"];
  const at = order.map((needle) => esc.indexOf(needle));
  assert.ok(at.every((i) => i >= 0), "the Esc cascade keeps all four rungs");
  assert.deepEqual([...at].sort((a, b) => a - b), at, "Esc peels focus before it changes screens");
  assert.match(feed, /localStorage\.setItem\(FOCUS_KEY/, "the choice is remembered");
  assert.match(feed, /localStorage\.getItem\(FOCUS_KEY\)/, "and restored on the next mount");
});

test("focus: the idle clock stands down while focus is on", () => {
  const arm = bodyOf(feed, "armIdle");
  const idle = arm.slice(arm.indexOf("const idle ="));
  assert.match(idle.slice(0, idle.indexOf(";")), /!S\.focus/, "a chosen layout is not an idle state");
  /* and the tap that would reveal chrome is not allowed to undo focus */
  assert.match(feed, /else if \(!S\.focus\) root\.classList\.toggle\("chrome-hidden"\)/);
});

test("focus: every piece of chrome focus promises to hide has a rule hiding it", () => {
  const block = css.slice(css.indexOf(".watch.is-focus .watch-top"));
  const hidden = block.slice(0, block.indexOf("}"));
  for (const piece of [".watch-top", ".watch-side", ".watch-arrows", ".watch-upnext", ".watch-nextup", ".watch-info-card", ".cell-bar", ".cell-gradient"]) {
    assert.ok(hidden.includes(piece), `${piece} is hidden in focus`);
  }
  assert.match(css, /\.watch\.is-focus \{[^}]*cursor: none/, "the pointer is not a target in focus");
  /* the hint that tells you how to get out must not punish reduced-motion users */
  assert.match(css, /prefers-reduced-motion: reduce\)[^\n]*is-focus::after[^\n]*opacity: 0/);
});
