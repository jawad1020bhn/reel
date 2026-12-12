/* app.lazyIntent — moving a feature into lazyFeatures must change when its code loads,
   never whether its entry points work. The failure this prevents is silent: the key
   handler emits an event, nothing is subscribed yet, and the palette simply never opens.
   A "dead keystroke" does not throw, so no test would notice without this one. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function harness({ lazy = true, loadImpl = null } = {}) {
  const { XR, load } = createXR();
  const emitted = [];
  const listeners = new Map();
  XR.provide("core.events", {
    bus: {
      emit: (name, payload) => { emitted.push({ name, payload, listeners: (listeners.get(name) || []).length }); for (const fn of listeners.get(name) || []) fn(payload); },
      on: (name, fn) => { (listeners.set(name, listeners.get(name) || [])).push(fn); return () => {}; },
      tap() {}, tapGlob() {},
    },
  });

  const feature = { id: "palette", title: "Command palette", lazy, nav: false, order: 950 };
  const loads = [];
  XR.provide("app.features", {
    get: (id) => (id === "palette" ? feature : null),
    load: (id) => {
      loads.push(id);
      if (loadImpl) return loadImpl(id);
      /* the real loader fetches the script and the module subscribes during init() */
      return Promise.resolve().then(() => {
        feature.lazy = false;
        /* the module's init() subscribes */
        listeners.set("palette:open", [...(listeners.get("palette:open") || []), () => {}]);
        return feature;
      });
    },
  });
  load("src/application/services/lazy-intent.js");
  return { api: XR.resolve("app.lazyIntent"), emitted, loads, feature, listeners };
}

test("lazyIntent: the event is emitted only after the feature has subscribed", async () => {
  const h = harness();
  const ok = await h.api.open("palette", "palette:open", { seed: 1 });
  assert.equal(ok, true);
  assert.equal(h.emitted.length, 1, "exactly one emit, not one now and one later");
  assert.equal(h.emitted[0].listeners, 1, "the emit must land on a live listener");
  assert.deepEqual(h.emitted[0].payload, { seed: 1 });
});

test("lazyIntent: holding the shortcut loads the script once", async () => {
  const h = harness();
  await Promise.all([h.api.open("palette", "palette:open"), h.api.open("palette", "palette:open"), h.api.open("palette", "palette:open")]);
  assert.deepEqual(h.loads, ["palette"], "three keypresses, one fetch");
});

test("lazyIntent: an already-loaded feature emits immediately, without a load", async () => {
  const h = harness({ lazy: false });
  const ok = await h.api.open("palette", "palette:open", {});
  assert.equal(ok, true);
  assert.deepEqual(h.loads, [], "no fetch for code that is already on the page");
  assert.equal(h.emitted.length, 1);
});

test("lazyIntent: a feature that fails to load does not throw into the key handler", async () => {
  const h = harness({ loadImpl: () => Promise.reject(new Error("404")) });
  const ok = await h.api.open("palette", "palette:open");
  assert.equal(ok, false, "reports failure instead of rejecting");
  assert.equal(h.emitted.length, 0, "and does not emit at a listener that never arrived");
});

test("lazyIntent: an unknown id is reported, not thrown", async () => {
  const h = harness();
  const ok = await h.api.open("nope", "palette:open");
  assert.equal(ok, false);
  assert.deepEqual(h.loads, []);
});

test("lazyIntent: after a failure a later attempt retries instead of being stuck", async () => {
  let attempt = 0;
  const h = harness({ loadImpl: (id) => { attempt += 1; return attempt === 1 ? Promise.reject(new Error("flaky")) : Promise.resolve({ id }); } });
  assert.equal(await h.api.open("palette", "palette:open"), false);
  assert.equal(await h.api.open("palette", "palette:open"), true, "the coalescing map must not cache the failure forever");
});
