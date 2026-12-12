/* ui.press — the Material answer to a tap. DOM-bound, so this runs the real
   module over fake elements, like tests/transport and tests/viewer-wiring. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot({ motion = "full", reduced = false } = {}) {
  const calls = { vibrate: [], listen: [], remove: [] };
  const root = { dataset: { motion } };
  const { XR, load } = createXR();
  XR.provide("ui.dom", {
    h(sel) {
      const el = {
        className: sel, style: { setProperty(k, v) { this[k] = v; } }, parentNode: null,
        listeners: [], addEventListener(t, f) { this.listeners.push({ t, f }); },
        removeEventListener() {}, remove() { this.parentNode = null; },
      };
      return el;
    },
  });
  XR.provide("app.ports.platform", { vibrate: (ms) => calls.vibrate.push(ms) });
  load("src/ui/press.js", {
    document: { documentElement: root },
    matchMedia: () => ({ matches: reduced }),
  });
  return { press: XR.resolve("ui.press"), calls };
}

test("press: one delegated pointerdown serves the whole document", () => {
  const { press, calls } = boot();
  const root = { addEventListener: (t) => calls.listen.push(t), removeEventListener: (t) => calls.remove.push(t) };
  press.bind(root);
  assert.deepEqual(calls.listen, ["pointerdown"]);
  press.bind(root);
  assert.equal(calls.listen.length, 1, "binding twice must not double the listener");
  press.unbind(root);
  assert.deepEqual(calls.remove, ["pointerdown"]);
});

test("press: the ink lands inside the control, at the finger", () => {
  const { press } = boot();
  const btn = {
    classList: {}, appendChild(c) { this.child = c; c.parentNode = this; return c; }, style: {},
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 100, height: 44 }),
    getAttribute: () => null,
  };
  const ink = press.ripple(btn, { clientX: 40, clientY: 20 });
  assert.equal(ink.parentNode, btn);
  assert.equal(ink.className, "span.press-ink");
  assert.equal(ink.style.left, "30px", "x is relative to the control");
  assert.equal(ink.style.top, "10px");
  assert.match(ink.style["--ink-r"], /px$/, "the radius reaches the far corner");
});

test("press: a disabled control, and reduced motion, get no ink", () => {
  const { press } = boot();
  const disabled = { disabled: true, appendChild() { throw new Error("must not append"); } };
  assert.equal(press.ripple(disabled, { clientX: 0, clientY: 0 }), null);

  const quiet = boot({ motion: "reduce" });
  const btn = { appendChild() { throw new Error("must not append"); }, getAttribute: () => null };
  assert.equal(quiet.press.ripple(btn, { clientX: 0, clientY: 0 }), null);
});

test("press: the haptic fires on touch, and stays silent under reduced motion", () => {
  const { press, calls } = boot();
  press.haptic();
  assert.deepEqual(calls.vibrate, [8]);
  const quiet = boot({ reduced: true });
  quiet.press.haptic();
  assert.deepEqual(quiet.calls.vibrate, [], "no buzz for a user who asked for less motion");
});

test("press: the haptic vocabulary distinguishes the four events", () => {
  const { press, calls } = boot();
  press.haptic("nav");
  press.haptic("mark");
  press.haptic("warn");
  press.haptic("error");
  /* deepEqual on nested arrays is fine here; the failure above was the outer
     array being compared identity-wise by an older assertion shape. Compare the
     shapes explicitly so the intent is unmistakable. */
  assert.equal(calls.vibrate.length, 4);
  assert.equal(calls.vibrate[0], 8, "nav: the lightest");
  assert.equal(calls.vibrate[1], 15, "mark: heavier than a tab");
  assert.deepEqual([...calls.vibrate[2]], [10, 30, 10], "warn: a double pulse");
  assert.deepEqual([...calls.vibrate[3]], [40, 25, 40], "error: a refusal");
  assert.notEqual(calls.vibrate[0], calls.vibrate[1], "the vocabulary actually differs");
});

test("press: an unknown kind falls back to the lightest one", () => {
  const { press, calls } = boot();
  press.haptic("nonsense");
  assert.deepEqual(calls.vibrate, [8]);
});
