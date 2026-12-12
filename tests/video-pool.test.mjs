/* ui.videoPool — the pool that turns a swipe from "build a decoder" into "show a surface
   that is already decoded".

   Two failure modes matter, and neither throws:
     1. LEAKING DECODERS. Each <video> holds a hardware decoder and its buffered bytes. A
        pool that never evicts is a memory leak that shows up as the app being killed in
        the background two minutes in.
     2. SERVING THE WRONG CLIP. Reusing an element across different media is worse than
        not pooling at all: the user sees a frame of the previous video.
   These assertions are about those two, in that order. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function harness({ coarse = false } = {}) {
  const { XR, load } = createXR();
  const listeners = new Map();
  XR.provide("core.domain.events", { DATASET_CHANGED: "dataset:changed" });
  XR.provide("ui.dom", { h: () => ({ appendChild() {}, classList: { add() {}, remove() {} }, dataset: {} }) });
  /* Map.set() returns the Map, not the array — `.push()` on it throws, and a module that
     wraps its subscription in try/catch swallows the throw and silently never subscribes. */
  const bus = {
    on: (n, fn) => { const arr = listeners.get(n) || []; arr.push(fn); listeners.set(n, arr); return () => {}; },
    emit: (n, p) => { for (const fn of listeners.get(n) || []) fn(p); },
    tap() {}, tapGlob() {},
  };
  XR.provide("core.events", { bus });
  load("src/ui/video-pool.js", {
    matchMedia: () => ({ matches: coarse }),
    document: { getElementById: () => null, body: { appendChild() {} } },
  });
  return { pool: XR.resolve("ui.videoPool"), emit: (n, p) => listeners.get(n)?.forEach((f) => f(p)) };
}

/* A stand-in that records what the pool does to it. */
function video(readyState = 4) {
  return {
    readyState, paused: true, dataset: {},
    pause() { this.paused = true; },
    load() { this.loaded = (this.loaded || 0) + 1; },
    removeAttribute(attr) { this.removed = attr; },
    classList: { add() { this.added = true; }, remove() {}, contains: () => false },
    remove() { this.removedFromDom = true; },
  };
}

test("videoPool: an element handed back is returned for the same media, warm", () => {
  const { pool } = harness();
  const el = video(4);
  assert.equal(pool.keep("m1", el), true);
  const got = pool.take("m1");
  assert.equal(got.el, el);
  assert.equal(got.ready, true, "readyState >= 2 means a frame can be presented now");
});

test("videoPool: a different media never receives another clip's element", () => {
  const { pool } = harness();
  pool.keep("m1", video());
  assert.equal(pool.take("m2"), null, "serving the wrong clip is worse than a cold start");
});

test("videoPool: capacity is small, and the least recently used is evicted", () => {
  const { pool } = harness({ coarse: true });   // phone: 3
  assert.equal(pool.capacity(), 3);
  const els = {};
  for (const id of ["a", "b", "c", "d"]) {
    els[id] = video();
    pool.keep(id, els[id]);
    /* take() marks recency, so `a` is the oldest by the time `d` arrives */
    if (id !== "d") pool.take(id);
  }
  assert.ok(pool.size() <= 3, `pool grew past capacity: ${pool.size()}`);
  assert.equal(pool.has("a"), false, "the least recently used entry must be the one evicted");
  assert.equal(els.a.loaded, 1, "and eviction must clear it, releasing the decoder and its bytes");
  assert.equal(els.a.removed, "src");
});

test("videoPool: eviction clears the element instead of only forgetting it", () => {
  const { pool } = harness({ coarse: true });
  const el = video();
  pool.keep("m1", el);
  pool.forget("m1");
  assert.equal(pool.has("m1"), false);
  assert.equal(el.paused, true, "a pooled element that leaves the pool is not left playing");
  assert.equal(el.loaded, 1, "load() after removeAttribute('src') is what frees the decoder");
});

test("videoPool: the same media is never stored twice", () => {
  const { pool } = harness();
  const a = video(), b = video();
  pool.keep("m1", a);
  pool.keep("m1", b);
  assert.equal(pool.size(), 1);
  assert.equal(pool.take("m1").el, a, "the existing warm element wins; the newcomer is not adopted");
});

test("videoPool: a dataset change drops every pooled decoder", () => {
  const { pool, emit } = harness();
  pool.keep("m1", video());
  pool.keep("m2", video());
  emit("dataset:changed", {});
  assert.equal(pool.size(), 0, "pooled elements point at posts that no longer exist");
});

test("videoPool: stats can answer whether pooling is working at all", () => {
  const { pool } = harness();
  pool.keep("m1", video());
  pool.take("m1");
  pool.take("m2");
  const s = pool.stats();
  assert.equal(s.hits, 1);
  assert.equal(s.misses, 1);
  assert.equal(s.size, 1);
});

test("videoPool: a duplicate element for a pooled clip is refused, not silently orphaned", () => {
  const { pool } = harness();
  const first = video(), second = video();
  pool.keep("m1", first);
  /* keep() returning true here would make the caller park `second` in the pool host, where
     nothing tracks or evicts it — a decoder leak with no owner. */
  assert.equal(pool.keep("m1", second), false);
  assert.equal(pool.size(), 1);
  assert.equal(pool.take("m1").el, first);
  /* handing the same element back twice is harmless and still true */
  assert.equal(pool.keep("m1", first), true);
});
