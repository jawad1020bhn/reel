/* The watch history is a log, not a score: every visit is a row (so a post watched
   three times leaves three marks), it stays bounded, and the page that reads it can
   clear it only if the clear hands the whole log back for Undo. These tests drive the
   real activity module; the page's maths (day grouping, labels, ranges) is pure and
   is checked here too, through the same source. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createXR } from "./helpers/xr.mjs";

async function loadActivity(stored = {}) {
  const { XR, load } = createXR();
  for (const file of ["src/core/util/index.js", "src/core/events.js", "src/core/domain/events.js", "src/application/services/activity.js"]) load(file);
  const writes = [];
  XR.provide("app.ports.storage", {
    get: async () => structuredClone(stored),
    set: async (_key, value) => { writes.push(structuredClone(value)); },
    remove: async () => {},
    keys: async () => [],
  });
  const changes = [];
  XR.resolve("core.events").bus.on(XR.resolve("core.domain.events").ACTIVITY_CHANGED, (e) => changes.push(e.kind));
  const activity = XR.resolve("app.activity");
  await activity.load();
  return { activity, writes, changes };
}
/* VM-realm values are not reference-equal to host ones */
const plain = (x) => JSON.parse(JSON.stringify(x));

test("history: a visit is a row, and watching twice leaves two", async () => {
  const { activity } = await loadActivity();
  assert.equal(activity.history().length, 0, "a fresh ledger has no log");
  activity.noteDwell("p1", 4200, { ratio: 0.6 });
  activity.noteDwell("p1", 900, { ratio: 0.1 });
  activity.noteDwell("p2", 12000, { ratio: 1 });
  const log = activity.history();
  assert.equal(log.length, 3, "three visits, three rows — not two posts");
  assert.deepEqual(plain(log.map((e) => e.id)), ["p2", "p1", "p1"], "newest first");
  assert.equal(log[1].ms, 900, "the row keeps how long that visit lasted");
  assert.equal(log[1].ratio, 0.1, "and how much of the clip played");
  assert.deepEqual(plain(activity.historyOf("p1").map((e) => e.ms)), [4200, 900], "per-post log is oldest first");
  assert.equal(activity.recentWatches().length, 2, "the strip shows each post once");
  assert.deepEqual(plain(activity.recentWatches().map((e) => e.id)), ["p2", "p1"]);
  assert.equal(activity.counts().watched, 3, "counts reports visits");
  assert.equal(activity.learnedCount(), 2, "learned posts are distinct");
});

test("history: the log is bounded, and the oldest visits fall off first", async () => {
  const { activity } = await loadActivity();
  const max = activity.HISTORY_MAX;
  for (let i = 0; i < max + 25; i++) activity.noteDwell("p" + i, 1500, { ratio: 0.5 });
  assert.equal(activity.history().length, max, "a year of scrolling stays a few hundred KB");
  assert.equal(activity.history()[0].id, "p" + (max + 24), "the newest survives");
  assert.equal(activity.recentWatches(1)[0].id, "p" + (max + 24));
  assert.ok(!activity.history().some((e) => e.id === "p0"), "the oldest is gone");
});

test("history: clearing hands the log back, and the undo restores it in order", async () => {
  const { activity, changes } = await loadActivity();
  activity.noteDwell("a", 2000, { ratio: 0.3 });
  activity.noteDwell("b", 5000, { ratio: 0.9 });
  const removed = activity.clearHistory();
  assert.equal(activity.history().length, 0, "cleared");
  assert.equal(removed.length, 2, "the wipe reports what it took");
  assert.ok(changes.includes("history"), "other pages are told, so they can redraw");
  assert.equal(activity.clearHistory(), null, "clearing an empty log reports nothing");
  assert.equal(activity.restoreHistory(removed), true);
  assert.deepEqual(plain(activity.history().map((e) => e.id)), ["b", "a"], "same rows, newest first again");
  assert.equal(activity.restoreHistory([]), false, "an empty restore is refused");
});

test("history: it travels with the backup, without duplicating what is already here", async () => {
  const { activity } = await loadActivity();
  activity.noteDwell("mine", 3000, { ratio: 0.5 });
  const backup = activity.exportState();
  assert.equal(backup.history.length, 1, "the export carries the log");

  const { activity: other } = await loadActivity();
  other.noteDwell("theirs", 2500, { ratio: 0.4 });
  other.importState(backup);
  const ids = plain(other.history().map((e) => e.id)).sort();
  assert.deepEqual(ids, ["mine", "theirs"], "merge adds, it does not replace");

  const { activity: fresh } = await loadActivity({ history: [{ id: "x", at: 1, ms: 10, ratio: 0 }] });
  assert.equal(fresh.history().length, 1, "an older document without the field is repaired on load");
});

test("history: days, ranges and the four summary numbers", () => {
  const { XR, load } = createXR();
  load("src/features/history/history-math.js");
  const M = XR.resolve("features.history.math");

  const noon = new Date(2026, 4, 9, 12, 0, 0).getTime();
  assert.equal(M.dayKey(noon), "2026-05-09", "the bucket is the local calendar day");
  assert.notEqual(M.dayKey(new Date(2026, 4, 9, 0, 5).getTime()), M.dayKey(new Date(2026, 4, 8, 23, 55).getTime()), "midnight splits days");
  assert.equal(M.dayLabel(M.dayKey(noon), noon), "Today");
  assert.equal(M.dayLabel(M.dayKey(noon - 864e5), noon), "Yesterday");
  assert.match(M.dayLabel("2024-02-03", noon), /2024/, "an older year is named");

  const midnight = new Date(2026, 4, 9, 0, 0, 0, 0).getTime();
  assert.equal(M.since("today", noon), midnight, "today starts at local midnight");
  assert.equal(M.since("all", noon), 0, "all time has no floor");
  assert.equal(M.since("week", noon), noon - 7 * 864e5);
  assert.ok(M.since("week", noon) > M.since("month", noon), "7 days is narrower than 30");

  assert.equal(M.held(4300), "4s");
  assert.equal(M.held(92000), "1m 32s");
  assert.equal(M.clock(midnight), "00:00");

  const s = M.summarise([
    { id: "a", ms: 8000, ratio: 0.7 },
    { id: "a", ms: 500, ratio: 0.02 },
    { id: "b", ms: 400, ratio: 0 },
  ]);
  assert.equal(s.visits, 3);
  assert.equal(s.posts, 2, "the same post twice is one post");
  assert.equal(s.seconds, 9);
  assert.equal(s.skips, 2, "a sub-second swipe past is a skip, a rewatch is not");
  assert.equal(Math.round(s.skipShare * 100), 67);
  assert.equal(M.summarise([]).skipShare, 0, "an empty window has no share");

  const days = M.byDay([
    { id: "x", at: new Date(2026, 4, 9, 18, 0).getTime() },
    { id: "y", at: new Date(2026, 4, 9, 9, 0).getTime() },
    { id: "z", at: new Date(2026, 4, 8, 22, 0).getTime() },
  ]);
  assert.deepEqual(plain(days.map((d) => d.key)), ["2026-05-09", "2026-05-08"], "consecutive days group, in order");
  assert.deepEqual(plain(days[0].items.map((e) => e.id)), ["x", "y"], "the newest visit stays first inside a day");
});
