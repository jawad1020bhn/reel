/* The idle clock used to be a 700ms setInterval that never stopped while Watch
   was mounted — a permanent wakeup doing DOM reads (classList.contains,
   matches(":focus-visible")) even when nothing had changed for minutes.
   The contract now: arm once on activity, fire once to enter idle, stop. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot() {
  const calls = { ticks: 0, idle: [] };
  const { XR, load } = createXR();
  load("src/ui/idle.js");
  return { api: XR.resolve("ui.idle"), calls };
}

test("idle: a single timer fires once and stops", async () => {
  const { api } = boot();
  let fired = 0;
  const handle = api.arm({ after: 10, onIdle: () => { fired += 1; } });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(fired, 1, "one idle transition, not a repeating poll");
  assert.equal(handle.active, false, "the timer is spent, not re-armed");
});

test("idle: activity cancels and re-arms instead of stacking timers", async () => {
  const { api } = boot();
  let fired = 0;
  api.arm({ after: 30, onIdle: () => { fired += 1; } });
  await new Promise((r) => setTimeout(r, 10));
  api.arm({ after: 30, onIdle: () => { fired += 1; } });   // "the user moved"
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(fired, 1, "one live timer at any moment: the second arm replaced the first");
});

test("idle: stop() prevents a pending idle", async () => {
  const { api } = boot();
  let fired = 0;
  const handle = api.arm({ after: 10, onIdle: () => { fired += 1; } });
  api.stop();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fired, 0, "a surface on its way out must not fire");
  assert.equal(handle.active, false);
});
