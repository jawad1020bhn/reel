/* core.media.actions — the lock-screen action map. Pure, so it runs against a fake
   session: no feed, no decoder, no browser.

   The reason this file exists rather than being inline in watch/index.js: bind and
   unbind used to be two hand-written lists, and nothing caught them drifting apart.
   A handler left bound after Watch unmounts keeps a destroyed deck reachable from
   the notification shade, which is the failure the last two tests pin down. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot({ rejects = [] } = {}) {
  const { XR, load } = createXR();
  load("src/core/media/actions.js");
  const api = XR.resolve("core.media.actions");
  const calls = [];
  const handlers = new Map();
  const session = {
    setActionHandler(name, fn) {
      if (rejects.includes(name)) throw new TypeError("not supported");
      calls.push([name, fn === null ? "null" : "fn"]);
      if (fn === null) handlers.delete(name);
      else handlers.set(name, fn);
    },
  };
  return { api, session, calls, handlers };
}

const commands = (log) => ({
  play: () => log.push("play"),
  pause: () => log.push("pause"),
  next: () => log.push("next"),
  prev: () => log.push("prev"),
  seekBy: (d) => log.push("seekBy:" + d),
  seekTo: (t) => log.push("seekTo:" + t),
});

test("media session: seekto is registered — the scrubber is dead without it", () => {
  const { api, session, handlers } = boot();
  api.mount(session, commands([]));
  assert.ok(handlers.has("seekto"), "Android only makes the lock-screen bar draggable once seekto exists");
});

test("media session: the whole vocabulary is bound, not a subset", () => {
  const { api, session, calls } = boot();
  api.mount(session, commands([]));
  assert.deepEqual(calls.map((c) => c[0]).sort(), [
    "nexttrack", "pause", "play", "previoustrack", "seekbackward", "seekforward", "seekto",
  ]);
  assert.equal(api.ACTIONS.length, 7);
});

test("media session: seekto forwards details.seekTime, and refuses a non-number", () => {
  const log = [];
  const { api, session, handlers } = boot();
  api.mount(session, commands(log));
  handlers.get("seekto")({ seekTime: 42.5 });
  assert.deepEqual(log, ["seekTo:42.5"]);

  /* A browser that omits details, or a NaN, must not seek to 0 — that would
     silently jump the user back to the start of the clip. */
  handlers.get("seekto")({});
  handlers.get("seekto")({ seekTime: NaN });
  handlers.get("seekto")({ seekTime: "4" });
  handlers.get("seekto")();
  assert.deepEqual(log, ["seekTo:42.5"], "nothing that is not a finite number moves the video");
});

test("media session: seek ±10 keeps the existing step size", () => {
  const log = [];
  const { api, session, handlers } = boot();
  api.mount(session, commands(log));
  handlers.get("seekbackward")();
  handlers.get("seekforward")();
  assert.deepEqual(log, ["seekBy:-10", "seekBy:10"]);
});

test("media session: an unsupported action is skipped and never nulled", () => {
  const { api, session, calls, handlers } = boot({ rejects: ["seekto"] });
  const bound = api.mount(session, commands([]));
  assert.ok(!bound.includes("seekto"), "the browser did not take it, so it is not reported as bound");
  assert.ok(!handlers.has("seekto"));

  api.unmount(session, bound);
  assert.equal(calls.filter(([name]) => name === "seekto").length, 0,
    "calling setActionHandler('seekto', null) on a browser that just threw would be a second throw");
});

test("media session: teardown nulls exactly what mount bound, and nothing else", () => {
  const { api, session, calls } = boot();
  const bound = api.mount(session, commands([]));
  calls.length = 0;
  api.unmount(session, bound);
  const nulled = calls.filter(([, v]) => v === "null").map(([name]) => name).sort();
  assert.deepEqual(nulled, [...bound].sort(), "the same list in both directions — no drift possible");
  assert.equal(calls.length, bound.length, "no extra calls");
});

test("media session: a missing command is simply not wired, not a crash", () => {
  const { api, session } = boot();
  assert.doesNotThrow(() => api.mount(session, { play: () => {} }));
  assert.doesNotThrow(() => api.mount(session, {}));
  assert.doesNotThrow(() => api.mount(null, {}));
  /* the module runs in a VM, so its Array is a different realm's Array —
     deepEqual against a literal fails on the prototype, not the contents */
  const none = api.mount(null, {});
  assert.equal(none.length, 0, "no session means nothing bound");
});

test("media session: an action the page does not implement is a no-op, not a throw", () => {
  const { api, session, handlers } = boot();
  api.mount(session, { play: () => {} });        /* prev/next/seek omitted on a photo-only feed */
  assert.doesNotThrow(() => handlers.get("nexttrack")());
  assert.doesNotThrow(() => handlers.get("seekto")({ seekTime: 10 }));
  assert.doesNotThrow(() => handlers.get("seekbackward")());
});
