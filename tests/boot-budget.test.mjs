/* D1 — the boot budget. Until now nothing measured it: diag.timingSummary() only pairs
   marks named "<thing>:start" / "<thing>:end", and every mark in the app is
   "<phase>:<event>" (boot:start, storage:ready, …), so the summary has always returned an
   empty array. "It feels slow" had no numbers behind it.

   The budget here is the reported one: manifest.js → shell.app → first cell painted. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function diagWith(marks) {
  const { XR, load } = createXR();
  XR.provide("core.events", { bus: { tap() {}, emit() {}, on: () => () => {} } });
  XR.provide("app.ports.storage", { kind: "memory", estimate: async () => null });
  XR.provide("app.ports.platform", { isTouch: () => true, dpr: () => 3, reducedMotion: () => false });
  load("src/application/services/diagnostics.js");
  const diag = XR.resolve("app.diagnostics");
  for (const [name, at] of marks) diag.markAt(at, name);
  return diag;
}

const BOOT = [
  ["boot:start", 640],
  ["storage:ready", 700],
  ["migrations:done", 712],
  ["activity:ready", 830],
  ["catalog:ready", 1180],
  ["app:ready", 1310],
];

test("boot budget: phases are paired by name, not by a :start/:end suffix", () => {
  const diag = diagWith(BOOT);
  const budget = diag.bootBudget();
  assert.ok(budget.phases.length > 0, "the summary must not be empty; that was the bug");
  const names = budget.phases.map((p) => p.from + "→" + p.to);
  /* join, not deepEqual: bootBudget() runs inside the VM context, so the array it returns
     has a different prototype and deepEqual rejects it even when the values match. */
  assert.equal(names.join(" "), [
    "boot:start→storage:ready",
    "storage:ready→migrations:done",
    "migrations:done→activity:ready",
    "activity:ready→catalog:ready",
    "catalog:ready→app:ready",
  ].join(" "));
});

test("boot budget: every phase reports its own cost and the total is the span", () => {
  const budget = diagWith(BOOT).bootBudget();
  assert.equal(budget.totalMs, 670, "1310 - 640");
  assert.equal(budget.phases[4].ms, 130, "catalog:ready → app:ready");
  const sum = budget.phases.reduce((a, p) => a + p.ms, 0);
  assert.equal(sum, budget.totalMs, "the phases must add up to the span, or a mark is missing");
});

test("boot budget: the slowest phase is named, since that is the one worth fixing", () => {
  const budget = diagWith(BOOT).bootBudget();
  assert.equal(budget.slowest.to, "catalog:ready");
  assert.equal(budget.slowest.ms, 350, "activity:ready → catalog:ready is the import");
});

test("boot budget: a budget verdict, so ?diag=1 can say pass or fail rather than print numbers", () => {
  const fast = diagWith(BOOT).bootBudget({ budgetMs: 1000 });
  assert.equal(fast.withinBudget, true);
  const slow = diagWith(BOOT).bootBudget({ budgetMs: 500 });
  assert.equal(slow.withinBudget, false);
  assert.equal(slow.overByMs, 170);
});

test("boot budget: an incomplete boot says so instead of reporting a small number", () => {
  const partial = diagWith(BOOT.slice(0, 3)).bootBudget();
  assert.equal(partial.complete, false, "a boot without app:ready must not look fast");
  assert.equal(partial.totalMs, 72, "still reports what it has");
});

test("boot budget: script fetch and first paint are reported separately from app work", () => {
  const diag = diagWith(BOOT);
  const budget = diag.bootBudget({ navigation: { fetchMs: 410, scriptEvalMs: 230, domContentLoadedMs: 620 } });
  assert.equal(budget.networkMs, 410, "fetching is not our code and must not be folded into it");
  assert.equal(budget.appMs, 670);
  assert.equal(budget.toFirstScreenMs, 410 + 670, "what the user actually waits through");
});
