/* Two things every installed Android app has and this one did not:
     - a number on the launcher icon (App Badging API);
     - an install prompt that remembers being dismissed (beforeinstallprompt).
   Both must be silent no-ops where the platform has no such API — Firefox, iOS
   Safari, and a file:// copy all reach these code paths. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot({ badge = true, install = true } = {}) {
  const calls = { badge: [], clear: 0, listeners: [], stored: {} };
  const nav = {};
  if (badge) {
    nav.setAppBadge = (n) => { calls.badge.push(n); return Promise.resolve(); };
    nav.clearAppBadge = () => { calls.clear += 1; return Promise.resolve(); };
  }
  const win = {
    addEventListener: (t, f) => calls.listeners.push({ t, f }),
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: (k) => calls.stored[k] ?? null,
      setItem: (k, v) => { calls.stored[k] = v; },
      removeItem: (k) => { delete calls.stored[k]; },
    },
  };
  const { XR, load } = createXR();
  load("src/infrastructure/platform/badge.js", { navigator: nav });
  load("src/infrastructure/platform/install.js", { navigator: nav, window: win, document: { documentElement: { dataset: {} } } });
  return { badge: XR.resolve("infra.platform.badge"), install: XR.resolve("infra.platform.install"), calls, nav, win };
}

test("badge: sets the count, and clears instead of showing zero", async () => {
  const { badge, calls } = boot();
  await badge.set(7);
  assert.deepEqual(calls.badge, [7]);
  await badge.set(0);
  assert.equal(calls.clear, 1, "a zero badge is no badge");
});

test("badge: a platform without the API is a no-op, not a crash", async () => {
  const { badge } = boot({ badge: false });
  await assert.doesNotReject(() => badge.set(3));
  assert.equal(badge.supported, false);
});

test("install: the event is captured and can be replayed once", async () => {
  const { install, calls, win } = boot();
  install.start();
  let prompted = 0;
  const ev = { preventDefault() {}, prompt: async () => { prompted += 1; }, userChoice: Promise.resolve({ outcome: "accepted" }) };
  const onBefore = calls.listeners.find((l) => l.t === "beforeinstallprompt");
  assert.ok(onBefore, "the prompt event must be subscribed");
  onBefore.f(ev);
  assert.equal(install.available, true);
  const outcome = await install.prompt();
  assert.equal(outcome, "accepted");
  assert.equal(prompted, 1, "the browser's prompt is shown exactly once");
  assert.equal(install.available, false, "a spent prompt cannot be replayed");
  void win;
});

test("install: a dismissal is remembered and honoured", () => {
  const { install, calls } = boot();
  install.start();
  assert.equal(install.dismissed, false);
  install.dismiss();
  const stored = Object.values(calls.stored).some((v) => v === "1");
  assert.equal(stored, true, "the dismissal persists");
  assert.equal(install.dismissed, true);
});

test("install: already-installed means never offered", () => {
  const { install } = boot();
  install.markInstalled();
  assert.equal(install.shouldOffer, false);
});
