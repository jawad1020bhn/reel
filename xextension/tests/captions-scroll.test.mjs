import test from "node:test";
import assert from "node:assert/strict";
import captionsScroll from "../captions-scroll.js";

const { createGovernor, POLICY } = captionsScroll;

test("closed-loop governor accelerates only with a buffered row corridor and always keeps overlap", () => {
  const governor = createGovernor();
  const probe = governor.plan({ y: 0, bottom: 6000, viewport: 1000, bufferedPosts: 0, now: 1000 });
  const coast = governor.plan({ y: 0, bottom: 6000, viewport: 1000, bufferedPosts: 4, now: 1000 });
  const cruise = governor.plan({ y: 0, bottom: 6000, viewport: 1000, bufferedPosts: 8, now: 1000 });

  assert.equal(probe.mode, "probe");
  assert.equal(coast.mode, "coast");
  assert.equal(cruise.mode, "cruise");
  assert.ok(probe.stepPx < coast.stepPx);
  assert.ok(coast.stepPx < cruise.stepPx);
  assert.ok(cruise.stepPx <= Math.floor(1000 * POLICY.FAST_STEP_VIEWPORTS));
  assert.ok(cruise.stepPx < 1000, "no single step leaps a full viewport");

  const brake = governor.plan({ y: 5000, bottom: 6000, viewport: 1000, bufferedPosts: 8, now: 1000 });
  assert.equal(brake.mode, "brake");
  assert.ok(brake.stepPx <= 500, "the last two viewports are approached with an overlap brake");

  const boundary = governor.plan({ y: 5996, bottom: 6000, viewport: 1000, bufferedPosts: 0, now: 1000 });
  assert.equal(boundary.action, "boundary");
  assert.equal(boundary.stepPx, 0);
});

test("cursor responses calibrate page latency and repeated cursors remain visible to the audit", () => {
  const governor = createGovernor();
  governor.markBoundary(1000, 4);
  governor.markBoundary(1500, 4); // a later frame cannot reset the page-latency clock
  const first = governor.markProgress({ now: 1900, responseVersion: 5, cursor: "cursor-A" });
  assert.equal(first.cursorAdvanced, true);
  assert.equal(first.latencySampled, true);
  assert.equal(first.pageLatencyMs, 900);

  governor.markBoundary(2000, 5);
  const second = governor.markProgress({ now: 2200, responseVersion: 6, cursor: "cursor-B" });
  assert.equal(second.cursorAdvanced, true);
  assert.equal(second.pageLatencyMs, 690, "the moving average adapts rather than assuming fixed X latency");

  governor.markBoundary(2300, 6);
  const repeated = governor.markProgress({ now: 2500, responseVersion: 7, cursor: "cursor-B" });
  assert.equal(repeated.cursorRepeated, true);
  assert.deepEqual(governor.snapshot(), {
    pageLatencyMs: 543,
    lastCursor: "cursor-B",
    cursorAdvances: 2,
    repeatedCursors: 1,
  });
});

test("stale pagination feedback brakes, and an active spinner holds near the boundary", () => {
  const governor = createGovernor();
  governor.markProgress({ now: 1000, responseVersion: 1, cursor: "cursor-1" });

  const fresh = governor.plan({
    y: 0, bottom: 8000, viewport: 1000, bufferedPosts: 4, now: 1050,
  });
  const stale = governor.plan({
    y: 0, bottom: 8000, viewport: 1000, bufferedPosts: 4, now: 9000,
  });
  assert.ok(stale.stepPx < fresh.stepPx, "stale X responses lower the cruise rate");

  const waiting = governor.plan({
    y: 7100, bottom: 8000, viewport: 1000, bufferedPosts: 8, hasSpinner: true, now: 9000,
  });
  assert.equal(waiting.action, "hold");
  assert.equal(waiting.mode, "waiting-for-page");
  assert.ok(waiting.waitMs >= POLICY.MIN_HOLD_MS && waiting.waitMs <= POLICY.MAX_HOLD_MS);
});

test("governor checkpoints restore latency and the last verified cursor", () => {
  const restored = createGovernor({
    pageLatencyMs: 1750,
    lastCursor: "cursor-saved",
    cursorAdvances: 12,
    repeatedCursors: 3,
  });
  assert.deepEqual(restored.snapshot(), {
    pageLatencyMs: 1750,
    lastCursor: "cursor-saved",
    cursorAdvances: 12,
    repeatedCursors: 3,
  });
  assert.equal(
    restored.markProgress({ now: 3000, responseVersion: 2, cursor: "cursor-saved" }).cursorRepeated,
    true,
  );
});
