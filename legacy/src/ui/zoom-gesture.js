/* ui.zoomGesture — pinch / double-tap / pan / ⌘-wheel on one still, for anyone
   who shows a photo full-stage. The Viewer wrote this for its own frame; the
   Watch feed needs the identical behaviour on a photo cell (inspect a screenshot
   without the swipe flipping to the next post), so the gestures and the state
   machine live here and the screen only supplies the element and the box.

   bindZoomGesture({
     img, surface, image,                 // the <img>, the element that owns the
                                          // coordinates / receives pointer events,
                                          // and the element to mark as zoomed
     onZoomChange(state, zoomed),          // paint: caller writes the transform
     onTap(),                              // a single tap that was not a double tap
     onHint(),                             // first touch session: show the hint once
     isZoomedOut,                          // the caller can veto (e.g. feed blocked)
   }) → { state(), set(state), zoomBy(f), toggle(), reset(), zoomed(), destroy(), box() }

   The maths is ui.zoomMath (pure, unit-tested); this is the wiring. */
XR.define("ui.zoomGesture", ["ui.zoomMath"], function (Z) {
  "use strict";
  function bindZoomGesture(opts) {
    const { img, surface } = opts;
    const listeners = [];
    let state = Z.reset();
    let pinch = null;
    let panning = null;
    let lastTap = 0;
    let tapStart = null;
    const pointers = new Map();
    const box = () => {
      const r = surface?.getBoundingClientRect?.() || { width: 0, height: 0 };
      return { w: r.width, h: r.height };
    };
    /** object-fit geometry for the current image inside the current box */
    function geom() {
      const b = box();
      const fit = Z.fitted(b.w, b.h, img.naturalWidth || 0, img.naturalHeight || 0);
      return { w: b.w, h: b.h, drawnW: fit.w, drawnH: fit.h };
    }
    function paint() {
      const g = geom();
      state = Z.clampPan(state, g);
      const on = Z.isZoomed(state);
      img.style.transform = on ? Z.transform(state) : "";
      img.classList.toggle("is-zoomed", on);
      surface?.classList.toggle("is-zoomed", on);
      opts.onZoomChange?.(state, on);
    }
    function set(next) {
      state = Z.isZoomed(next) ? Z.clampPan(next, geom()) : Z.reset();
      paint();
    }
    const pointAt = (e) => {
      const r = surface?.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
      return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
    };
    const pinchState = () => {
      const [a, b] = [...pointers.values()];
      const dx = a.x - b.x, dy = a.y - b.y;
      return { dist: Math.hypot(dx, dy) || 1, mid: pointAt({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) };
    };
    function down(e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (opts.isZoomedOut?.()) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        panning = null;
        const start = pinchState();
        pinch = { dist: start.dist, mid: start.mid, base: { ...state } };
        tapStart = null;
        return;
      }
      if (pointers.size !== 1) return;
      tapStart = { t: Date.now(), x: e.clientX, y: e.clientY };
      if (Z.isZoomed(state)) panning = { x: e.clientX, y: e.clientY, base: { ...state } };
    }
    function move(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        e.preventDefault();
        const now = pinchState();
        state = Z.zoomAt(pinch.base, pinch.base.scale * (now.dist / pinch.dist), now.mid.x, now.mid.y, geom());
        paint();
        return;
      }
      if (panning) {
        e.preventDefault();
        state = Z.pan(panning.base, e.clientX - panning.x, e.clientY - panning.y, geom());
        paint();
      }
    }
    function up(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pinch && pointers.size < 2) {
        const g = geom();
        state = Z.settle(state, g);
        pinch = null;
        paint();
      }
      if (panning) {
        state = Z.settle(state, geom());
        panning = null;
        paint();
      }
      if (pointers.size === 0 && tapStart) {
        const travel = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y);
        if (Z.isTap(Date.now() - tapStart.t, travel)) {
          const now = Date.now();
          if (now - lastTap < 300) {
            /* double-tap: climb 1 → 2.5 → 5 → 1 around the tapped point */
            const p = pointAt(e);
            set(Z.toggleClimb(state, p.x, p.y, geom()));
            lastTap = 0;
            opts.onHint?.();
          }
          else {
            lastTap = now;
            /* a single tap is the screen's own action (Viewer: fit; Watch: its
                           gesture layer decides) — never fired while inspecting a zoom */
            setTimeout(() => {
              if (lastTap !== now) return;
              lastTap = 0;
              if (!Z.isZoomed(state)) opts.onTap?.();
            }, 310);
          }
        }
        tapStart = null;
      }
    }
    /* ⌘/Ctrl + wheel is the browser's zoom gesture: zoom the still, not the page */
    function wheel(e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault?.();
      const p = pointAt(e);
      const factor = Math.exp(-e.deltaY * 0.0035);
      set(Z.zoomAt(state, state.scale * factor, p.x, p.y, geom()));
    }
    /* no native drag ghost, no iOS long-press menu while inspecting */
    const noContext = (e) => { if (Z.isZoomed(state))
      e.preventDefault(); };
    const o = { passive: false };
    img.addEventListener("pointerdown", down);
    img.addEventListener("pointermove", move, o);
    img.addEventListener("pointerup", up);
    img.addEventListener("pointercancel", up);
    img.addEventListener("wheel", wheel, o);
    img.addEventListener("contextmenu", noContext);
    return {
      box: geom,
      state: () => state,
      set,
      zoomed: () => Z.isZoomed(state),
      zoomBy(factor) { if (factor)
        set(Z.zoomCenter(state, state.scale * factor, geom())); },
      /* pan by a delta in box pixels — arrows, and anything else that nudges */
      pan(dx, dy) { set(Z.pan(state, dx, dy, geom())); },
      toggle() { set(Z.toggleClimb(state, 0, 0, geom())); },
      reset() { state = Z.reset(); img.style.transform = ""; img.classList.remove("is-zoomed"); surface?.classList.remove("is-zoomed"); opts.onZoomChange?.(state, false); },
      destroy() {
        img.removeEventListener("pointerdown", down);
        img.removeEventListener("pointermove", move, o);
        img.removeEventListener("pointerup", up);
        img.removeEventListener("pointercancel", up);
        img.removeEventListener("wheel", wheel, o);
        img.removeEventListener("contextmenu", noContext);
        listeners.forEach((off) => off());
        listeners.length = 0;
      },
    };
  }
  return { bindZoomGesture };
});
