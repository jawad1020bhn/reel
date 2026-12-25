/* ui.zoomMath — pure zoom/pan arithmetic for stills.
   No DOM, no state: ui.zoomGesture owns the transform, this owns the numbers, so
   pinch/double-tap/pan behave identically with mouse, touch and keyboard, in the
   Viewer and the Watch feed alike, and can be tested without a browser.

   Convention: the image is displayed with object-fit in a box (boxW × boxH) and
   its natural size is (nw × nh). `scale` is the on-screen size divided by the
   object-fit size, and (x, y) is the translation in CSS pixels applied *after*
   the scale about the box centre. scale = 1, x = 0, y = 0 is the untouched fit. */
XR.define("ui.zoomMath", [], function () {
  "use strict";
  const MIN = 1, MAX = 5, SNAP = 1.04;
  const STEPS = [1, 2.5, 5];

  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

  /** Object-fit geometry: the drawn image inside the box, before any zoom. */
  function fitted(boxW: number, boxH: number, nw: number, nh: number): ZoomSize {
    nw = Number(nw) || 0; nh = Number(nh) || 0;
    if (!nw || !nh || !boxW || !boxH) return { w: boxW, h: boxH };
    const r = Math.min(boxW / nw, boxH / nh);
    return { w: nw * r, h: nh * r };
  }

  /** How far the drawn image can travel on each axis at this scale. */
  function limits(boxW: number, boxH: number, drawnW: number, drawnH: number, scale: number): ZoomLimits {
    const w = drawnW * scale, h = drawnH * scale;
    return { x: Math.max(0, (w - boxW) / 2), y: Math.max(0, (h - boxH) / 2) };
  }

  function clampPan(state: ZoomState, box: ZoomBox): ZoomState {
    const lim = limits(box.w, box.h, box.drawnW, box.drawnH, state.scale);
    return { scale: state.scale, x: clamp(state.x, -lim.x, lim.x), y: clamp(state.y, -lim.y, lim.y) };
  }

  /** Scale about a point given relative to the box centre, so the pixels under
      the fingers (or the cursor) stay put — the thing that makes pinch feel real. */
  function zoomAt(state: ZoomState, nextScale: number, px: number, py: number, box: ZoomBox): ZoomState {
    const scale = clamp(Number(nextScale) || MIN, MIN, MAX);
    const k = scale / state.scale;
    const x = px - k * (px - state.x);
    const y = py - k * (py - state.y);
    return clampPan({ scale, x, y }, box);
  }

  /** Zoom about the centre — keyboard and the rail button. */
  function zoomCenter(state: ZoomState, nextScale: number, box: ZoomBox): ZoomState {
    return zoomAt(state, nextScale, 0, 0, box);
  }

  /** Double-tap climb: 1 → 2.5 → 5 → 1, staying on the tapped point. */
  function toggleClimb(state: ZoomState, px: number = 0, py: number = 0, box: ZoomBox): ZoomState {
    const i = STEPS.findIndex((s) => Math.abs(s - state.scale) < 0.02);
    const next = i === -1 ? 2.5 : STEPS[(i + 1) % STEPS.length];
    return next === 1 ? { scale: 1, x: 0, y: 0 } : zoomAt(state, next, px, py, box);
  }

  /** Drag while zoomed; rubber-bands past the edge, then settles back. */
  function pan(state: ZoomState, dx: number, dy: number, box: ZoomBox): ZoomState {
    const lim = limits(box.w, box.h, box.drawnW, box.drawnH, state.scale);
    /* no room on an axis (a letterboxed still) means no movement there at all */
    const ease = (v: number, l: number): number => (l <= 0 ? 0 : Math.abs(v) <= l ? v : Math.sign(v) * (l + (Math.abs(v) - l) * 0.28));
    return { scale: state.scale, x: ease(state.x + dx, lim.x), y: ease(state.y + dy, lim.y) };
  }

  const reset = (): ZoomState => ({ scale: 1, x: 0, y: 0 });
  const isZoomed = (state: ZoomState | null | undefined): boolean => !!state && state.scale > SNAP;
  /** A released pinch below the snap threshold returns to the untouched fit. */
  const settle = (state: ZoomState, box: ZoomBox): ZoomState => (isZoomed(state) ? clampPan(state, box) : reset());
  /** The css transform for the image. Rounded to 3dp so styles stay stable. */
  const transform = (state: ZoomState): string =>
    `translate3d(${state.x.toFixed(1)}px, ${state.y.toFixed(1)}px, 0) scale(${state.scale.toFixed(3)})`;
  const percent = (state: ZoomState): number => Math.round(state.scale * 100);

  /** Tap discrimination: a tap is only a tap if it is short and still. */
  function isTap(dt: number, travel: number): boolean { return dt <= 320 && Math.abs(travel) <= 8; }

  return {
    MIN, MAX, STEPS, fitted, limits, clampPan, zoomAt, zoomCenter, toggleClimb,
    pan, reset, isZoomed, settle, transform, percent, isTap,
  };
});
