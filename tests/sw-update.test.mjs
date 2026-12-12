/* The class of bug this file exists to kill: a deploy lands, the service worker
   takes over, and the page keeps running the PREVIOUS stylesheet and scripts,
   because nothing told it a new controller had arrived. Three separate fixes in
   one session were reported as "did nothing" for exactly this reason.

   The contract: when the worker's controller changes, reload ONCE. Never loop,
   never reload on the first registration (there is no previous controller to
   leave behind), and never when the page is a fresh profile with no controller. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot({ hadController = true, failRegister = false } = {}) {
  const calls = { reloads: 0, listeners: [], updates: 0, registers: [] };
  const container = {
    controller: hadController ? {} : null,
    ready: Promise.resolve(),
    addEventListener: (t, f) => calls.listeners.push({ t, f }),
    removeEventListener: () => {},
    register: async (url, opts) => {
      calls.registers.push({ url, opts });
      if (failRegister) throw new Error("blocked");
      return {
        update: async () => { calls.updates += 1; },
        addEventListener: () => {},
        installing: null, waiting: null, active: {},
      };
    },
    dispatch: (t) => { for (const l of calls.listeners) if (l.t === t) l.f(); },
  };
  const { XR, load } = createXR();
  XR.provide("core.events", { bus: { on: () => {}, emit: () => {} } });
  load("src/infrastructure/media/sw-update.js", {
    navigator: { serviceWorker: container },
    location: { reload: () => { calls.reloads += 1; } },
    console: { warn: () => {}, error: () => {}, log: () => {} },
    setTimeout,
  });
  return { api: XR.resolve("infra.media.swUpdate"), calls, container };
}

test("sw-update: a new controller reloads the page exactly once", () => {
  const { api, calls, container } = boot();
  api.watch();
  container.dispatch("controllerchange");
  container.dispatch("controllerchange");
  container.dispatch("controllerchange");
  assert.equal(calls.reloads, 1, "one reload, however many events arrive");
});

test("sw-update: the first install does not reload", () => {
  const { api, calls, container } = boot({ hadController: false });
  api.watch();
  container.dispatch("controllerchange");
  assert.equal(calls.reloads, 0, "nothing to be stale about: there was no previous worker");
});

test("sw-update: it asks the browser to look for a new worker", async () => {
  const { api, calls } = boot();
  await api.check();
  assert.equal(calls.updates, 1, "updateViaCache=none registration, then an explicit update()");
});

test("sw-update: a blocked registration is not an error", async () => {
  const { api } = boot({ failRegister: true });
  await assert.doesNotReject(() => api.check());
});
