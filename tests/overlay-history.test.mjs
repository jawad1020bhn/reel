/* ui.overlayHistory — MOBILE.md M-04: Android Back must close the top overlay
   before it navigates, and must close it exactly once. A close that runs twice
   is a visible bug (a menu that re-closes another menu, a route that jumps). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot() {
  const state = { pushes: 0, backs: 0, listeners: {}, href: "https://x/#/" };
  const history = {
    state: {},
    pushState(s) { this.state = s; state.pushes += 1; },
    back() { state.backs += 1; queueMicrotask(() => state.listeners.popstate?.({ state: {} })); },
  };
  const window = {
    addEventListener: (t, f) => { state.listeners[t] = f; },
    removeEventListener: () => {},
  };
  const { XR, load } = createXR();
  load("src/ui/overlay-history.js", { history, window, location: { href: state.href } });
  return { api: XR.resolve("ui.overlayHistory"), state, history };
}

test("overlay-history: opening pushes one entry, Back closes it", () => {
  const { api, state } = boot();
  const closed = [];
  api.register(() => closed.push("sheet"));
  assert.equal(state.pushes, 1, "one history entry per overlay");
  state.listeners.popstate({ state: {} });
  assert.deepEqual(closed, ["sheet"]);
});

test("overlay-history: Back closes only the top overlay", () => {
  const { api, state } = boot();
  const closed = [];
  api.register(() => closed.push("a"));
  api.register(() => closed.push("b"));
  state.listeners.popstate({ state: {} });
  assert.deepEqual(closed, ["b"], "the top one, not the one under it");
  state.listeners.popstate({ state: {} });
  assert.deepEqual(closed, ["b", "a"]);
});

test("overlay-history: a close that races Back runs once, not twice", () => {
  const { api, state } = boot();
  let closes = 0;
  const entry = api.register(() => { closes += 1; });
  /* Back arrives... and the overlay's own close handler also calls release(),
     which is exactly what a menu does on Escape or a backdrop tap. */
  state.listeners.popstate({ state: {} });
  api.release(entry);
  assert.equal(closes, 1, "M-04: Back + release must not close twice");
});

test("overlay-history: closing by code hands the entry back", async () => {
  const { api, state } = boot();
  const entry = api.register(() => {});
  api.release(entry);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(state.backs, 1, "the phantom entry is popped, not left on the stack");
  assert.equal(api.depth, 0);
});
