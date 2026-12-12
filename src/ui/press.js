/* ui.press — the Material answer to a tap: ink under the finger, a short haptic,
   and nothing left behind. One delegated listener, so a control added tomorrow
   gets the same answer without being wired by hand.

   bind(root) / unbind(root) / ripple(el, event) → ink|null / haptic(ms)

   The ink is pure CSS (styles/components.css, `.press-ink`) so it keeps moving
   even when the main thread is busy — which on a phone is exactly when a tap
   needs an answer. The element removes itself on animationend; a control that
   never fires one (display:none mid-tap) is cleaned up by the next ripple. */
XR.define("ui.press", ["ui.dom", "app.ports.platform"], function (dom, platform) {
  "use strict";

  /* Every control a finger is likely to land on. `.press-ink`'s host needs
     position:relative + overflow:hidden, which the same CSS block sets for
     exactly these selectors — keep the two lists in step. */
  const SELECTOR = ".btn, .mobile-nav-link, .tile, .menu-item, .chip, .transport-play";

  /* Two switches mean "less motion": the app's own preference and the system's. */
  function reduced() {
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (root?.dataset?.motion === "reduce") return true;
    try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch { return false; }
  }

  function ripple(el, ev = {}) {
    if (!el || el.disabled || el.getAttribute?.("aria-disabled") === "true") return null;
    if (reduced()) return null;
    const box = el.getBoundingClientRect?.();
    const ink = dom.h("span.press-ink", { "aria-hidden": "true" });
    const x = box ? (ev.clientX ?? 0) - box.left : 0;
    const y = box ? (ev.clientY ?? 0) - box.top : 0;
    /* the circle has to reach the corner furthest from the finger, or the ink
       stops short of the edge on a wide button */
    const r = box
      ? Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y))
      : 24;
    ink.style.left = x + "px";
    ink.style.top = y + "px";
    ink.style.setProperty("--ink-r", r + "px");
    ink.addEventListener("animationend", () => ink.remove(), { once: true });
    el.appendChild(ink);
    return ink;
  }

  function haptic(ms = 8) {
    if (reduced()) return;
    platform.vibrate?.(ms);
  }

  function onDown(ev) {
    /* A mouse already has hover and :active; the ink is for fingers and pens.
       button !== 0 rules out a right-click on a pen. */
    if (ev?.pointerType === "mouse") return;
    if (typeof ev?.button === "number" && ev.button !== 0) return;
    const el = ev?.target?.closest?.(SELECTOR);
    if (!el) return;
    ripple(el, ev);
    haptic(8);
  }

  let bound = null;
  function bind(root) {
    if (bound || !root) return;
    bound = root;
    root.addEventListener("pointerdown", onDown, { passive: true });
  }
  function unbind(root) {
    if (!bound) return;
    bound.removeEventListener("pointerdown", onDown);
    if (!root || bound === root) bound = null;
  }

  return { bind, unbind, ripple, haptic, SELECTOR };
});
