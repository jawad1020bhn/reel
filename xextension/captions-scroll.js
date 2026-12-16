/*
 * Closed-loop scroll governor for the X History caption harvester.
 *
 * Scrolling is a trigger, not the source of truth: authenticated timeline
 * responses carry whole cursor pages. This governor uses the DOM buffer,
 * actual cursor progress, measured page latency, and spinner state to choose a
 * safe step. It brakes at page boundaries instead of blind-jumping past them.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.XCaptionScroll = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const POLICY = Object.freeze({
    DEFAULT_PAGE_LATENCY_MS: 900,
    MIN_PAGE_LATENCY_MS: 80,
    MAX_PAGE_LATENCY_MS: 30000,
    LATENCY_SMOOTHING: 0.3,
    FAST_BUFFER_ROWS: 6,
    READY_BUFFER_ROWS: 3,
    SINGLE_BUFFER_ROW: 1,
    FAST_STEP_VIEWPORTS: 0.94,
    READY_STEP_VIEWPORTS: 0.78,
    BUFFERED_STEP_VIEWPORTS: 0.60,
    PROBE_STEP_VIEWPORTS: 0.44,
    NEAR_BOTTOM_VIEWPORTS: 2.25,
    NEAR_BOTTOM_STEP_CAP: 0.50,
    SPINNER_HOLD_VIEWPORTS: 1.5,
    SPINNER_STEP_CAP: 0.34,
    MIN_STEP_PX: 72,
    MIN_HOLD_MS: 70,
    MAX_HOLD_MS: 320,
    STALE_GRACE_MULTIPLIER: 0.8,
    STALE_WINDOW_MULTIPLIER: 2.5,
    STALE_MIN_FACTOR: 0.62,
    STALE_MAX_REDUCTION: 0.38,
    RESPONSE_MIN_SAMPLE_MS: 45,
  });

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const finitePositive = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };

  function createGovernor(seed = {}) {
    let pageLatencyMs = clamp(
      finitePositive(seed.pageLatencyMs, POLICY.DEFAULT_PAGE_LATENCY_MS),
      POLICY.MIN_PAGE_LATENCY_MS,
      POLICY.MAX_PAGE_LATENCY_MS,
    );
    let lastProgressAt = 0;
    let pendingBoundary = null;
    let lastCursor = String(seed.lastCursor || "");
    let cursorAdvances = Math.max(0, Number(seed.cursorAdvances) || 0);
    let repeatedCursors = Math.max(0, Number(seed.repeatedCursors) || 0);

    function markBoundary(now = Date.now(), responseVersion = 0) {
      const version = Math.max(0, Number(responseVersion) || 0);
      // Preserve the first approach time while waiting on one page. Repeated
      // controller ticks near the sentinel must not make a slow response look
      // faster by resetting the clock on every frame.
      if (pendingBoundary && pendingBoundary.responseVersion === version) return;
      pendingBoundary = {
        at: Number(now) || Date.now(),
        responseVersion: version,
      };
    }

    function markProgress({ now = Date.now(), responseVersion = 0, cursor = "" } = {}) {
      const time = Number(now) || Date.now();
      const version = Math.max(0, Number(responseVersion) || 0);
      let latencySampled = false;

      // Only time a response that arrived after the current boundary. A page
      // which landed while cruising must not make the next boundary look
      // artificially instant.
      if (pendingBoundary && version > pendingBoundary.responseVersion) {
        const sample = time - pendingBoundary.at;
        if (sample >= POLICY.RESPONSE_MIN_SAMPLE_MS && sample <= POLICY.MAX_PAGE_LATENCY_MS) {
          pageLatencyMs = clamp(
            pageLatencyMs * (1 - POLICY.LATENCY_SMOOTHING) + sample * POLICY.LATENCY_SMOOTHING,
            POLICY.MIN_PAGE_LATENCY_MS,
            POLICY.MAX_PAGE_LATENCY_MS,
          );
          latencySampled = true;
        }
        pendingBoundary = null;
      }

      lastProgressAt = time;
      const value = String(cursor || "");
      let cursorAdvanced = false;
      let cursorRepeated = false;
      if (value) {
        if (!lastCursor || value !== lastCursor) {
          cursorAdvances++;
          cursorAdvanced = true;
        } else {
          repeatedCursors++;
          cursorRepeated = true;
        }
        lastCursor = value;
      }
      return { cursorAdvanced, cursorRepeated, latencySampled, pageLatencyMs, lastCursor };
    }

    function plan({
      y = 0,
      bottom = 0,
      viewport = 800,
      bufferedPosts = 0,
      hasSpinner = false,
      now = Date.now(),
    } = {}) {
      const height = finitePositive(viewport, 800);
      const position = Math.max(0, Number(y) || 0);
      const maxY = Math.max(0, Number(bottom) || 0);
      const remaining = Math.max(0, maxY - position);

      if (remaining <= 5) {
        return { action: "boundary", mode: "boundary", stepPx: 0, remaining };
      }

      const nearBottom = remaining <= height * POLICY.NEAR_BOTTOM_VIEWPORTS;
      const spinnerNearBoundary = Boolean(hasSpinner) && remaining <= height * POLICY.SPINNER_HOLD_VIEWPORTS;
      if (spinnerNearBoundary) {
        return {
          action: "hold",
          mode: "waiting-for-page",
          stepPx: 0,
          remaining,
          waitMs: Math.round(clamp(pageLatencyMs / 4, POLICY.MIN_HOLD_MS, POLICY.MAX_HOLD_MS)),
        };
      }

      const buffered = Math.max(0, Number(bufferedPosts) || 0);
      let ratio;
      let mode;
      if (buffered >= POLICY.FAST_BUFFER_ROWS) {
        ratio = POLICY.FAST_STEP_VIEWPORTS;
        mode = "cruise";
      } else if (buffered >= POLICY.READY_BUFFER_ROWS) {
        ratio = POLICY.READY_STEP_VIEWPORTS;
        mode = "coast";
      } else if (buffered >= POLICY.SINGLE_BUFFER_ROW) {
        ratio = POLICY.BUFFERED_STEP_VIEWPORTS;
        mode = "probe";
      } else {
        ratio = POLICY.PROBE_STEP_VIEWPORTS;
        mode = "probe";
      }

      if (lastProgressAt > 0) {
        const age = Math.max(0, (Number(now) || Date.now()) - lastProgressAt);
        const staleWindow = pageLatencyMs * POLICY.STALE_WINDOW_MULTIPLIER;
        const stale = clamp(
          (age - pageLatencyMs * POLICY.STALE_GRACE_MULTIPLIER) / Math.max(1, staleWindow),
          0,
          1,
        );
        const reduction = stale * POLICY.STALE_MAX_REDUCTION;
        ratio *= Math.max(POLICY.STALE_MIN_FACTOR, 1 - reduction);
      }

      if (nearBottom) {
        ratio = Math.min(ratio, POLICY.NEAR_BOTTOM_STEP_CAP);
        mode = "brake";
      }
      if (hasSpinner) {
        ratio = Math.min(ratio, POLICY.SPINNER_STEP_CAP);
        mode = "brake";
      }

      const stepPx = Math.min(
        remaining,
        Math.max(Math.min(POLICY.MIN_STEP_PX, remaining), Math.round(height * ratio)),
      );
      return { action: "scroll", mode, stepPx, remaining, bufferedPosts: buffered };
    }

    function snapshot() {
      return {
        pageLatencyMs: Math.round(pageLatencyMs),
        lastCursor,
        cursorAdvances,
        repeatedCursors,
      };
    }

    return { markBoundary, markProgress, plan, snapshot };
  }

  return { POLICY, createGovernor };
});
