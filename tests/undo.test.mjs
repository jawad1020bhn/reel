/* The way back. A destructive action is only safe if the thing it destroyed can
   be put back exactly: the same collection id, the same posts, the same order,
   and — for the wipe — the whole ledger. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function load() {
  const modules = new Map();
  const bus = new Map();
  const XR = {
    define: (n, d, f) => modules.set(n, { n, d, f }),
    provide: (n, api) => modules.set(n, { n, d: [], f: () => api }),
    resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; },
  };
  const store = new Map();
  XR.provide("app.ports.storage", { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); }, remove: async (k) => { store.delete(k); } });
  XR.provide("core.events", { bus: { on: (e, f) => { if (!bus.has(e)) bus.set(e, []); bus.get(e).push(f); return () => {}; }, emit: (e, p) => (bus.get(e) || []).forEach((f) => f(p)) } });
  XR.provide("core.domain.events", { ACTIVITY_CHANGED: "activity" });
  const ctx = { XR, console, setTimeout, clearTimeout, Math, JSON, Date, Promise };
  for (const f of ["src/core/util/index.js", "src/application/services/activity.js"]) runInNewContext(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), ctx);
  return XR.resolve("app.activity");
}

test("undo: a deleted collection comes back with its id, its posts and its place", async () => {
  const A = load();
  await A.load();
  const first = A.createCollection("First");
  const gone = A.createCollection("Trip");
  A.addToCollection(gone.id, ["p1", "p2", "p3"]);
  const last = A.createCollection("Last");
  const order = JSON.parse(JSON.stringify(A.collections().map((c) => c.id)));

  const removed = A.deleteCollection(gone.id);
  assert.ok(removed, "delete reports what it removed");
  assert.deepEqual(JSON.parse(JSON.stringify(A.collections().map((c) => c.id))), [first.id, last.id]);
  assert.equal(A.deleteCollection("nope"), null, "deleting nothing reports nothing");

  A.restoreCollection(removed);
  assert.deepEqual(JSON.parse(JSON.stringify(A.collections().map((c) => c.id))), order, "the collection returns to its place");
  const back = A.collection(gone.id);
  assert.equal(back.name, "Trip", "same name");
  assert.deepEqual(JSON.parse(JSON.stringify(back.ids)), ["p1", "p2", "p3"], "same posts, same order");
  assert.equal(A.restoreCollection(removed), null, "restoring twice is harmless");
});

test("undo: a deleted view can be saved again from its spec", async () => {
  const A = load();
  await A.load();
  A.saveView("Shorts I liked", { kind: "short", sort: "likes" });
  const spec = A.views().find((v) => v.name === "Shorts I liked").spec;
  A.deleteView("Shorts I liked");
  assert.equal(A.views().length, 0);
  A.saveView("Shorts I liked", spec);
  assert.deepEqual(JSON.parse(JSON.stringify(A.views()[0].spec)), { kind: "short", sort: "likes" }, "the view keeps what it filtered");
});

test("undo: the wipe is reversible with a snapshot", async () => {
  const A = load();
  await A.load();
  const c = A.createCollection("Keep me");
  A.addToCollection(c.id, ["p1"]);
  A.toggleStar("p1");
  A.toggleHidden("p2");
  A.markSeen("p3");
  const snap = A.snapshot();

  await A.resetAll();
  assert.equal(A.collections().length, 0, "the wipe really wipes");
  assert.equal(A.isStarred("p1"), false);

  assert.equal(A.restore(snap), true);
  assert.equal(A.collections()[0].name, "Keep me");
  assert.deepEqual(JSON.parse(JSON.stringify(A.collections()[0].ids)), ["p1"]);
  assert.equal(A.isStarred("p1"), true, "stars are back");
  assert.equal(A.isHidden("p2"), true, "hidden posts are back");
  assert.equal(A.isSeen("p3"), true, "history is back");
  assert.equal(A.restore(null), false, "a garbage snapshot is refused, not applied");
});

test("undo: the snapshot is a copy, not a live handle on the ledger", async () => {
  const A = load();
  await A.load();
  A.createCollection("A");
  const snap = A.snapshot();
  A.createCollection("B");
  assert.equal(snap.collections.length, 1, "later changes do not leak into the snapshot");
  snap.collections[0].name = "mutated";
  assert.equal(A.collections()[0].name, "A", "the ledger is not exposed by reference");
});
