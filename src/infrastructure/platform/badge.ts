/* infra.platform.badge — the number on the launcher icon (App Badging API).

   Android Chrome and Windows support it; Firefox and iOS Safari do not. Every
   call is therefore a no-op where the API is absent, never an error, because the
   call site is a preference change and must not be able to break a render.

   set(0) clears rather than showing a zero — "0" on an icon reads as a bug. */
XR.define("infra.platform.badge", [], function () {
  "use strict";
  /** The Badging API is Chrome/Windows only; navigator is typed without it. */
  type BadgingNav = Navigator & { setAppBadge?(n: number): Promise<void>; clearAppBadge?(): Promise<void> };
  const api = (): BadgingNav | null => {
    try { return typeof navigator !== "undefined" ? (navigator as BadgingNav) : null; } catch { return null; }
  };
  const supported = (): boolean => {
    const n = api();
    return !!(n && typeof n.setAppBadge === "function");
  };

  async function set(count: number): Promise<boolean> {
    const n = api();
    if (!n) return false;
    const value = Math.max(0, Math.floor(Number(count) || 0));
    try {
      if (value > 0) await n.setAppBadge(value);
      else if (typeof n.clearAppBadge === "function") await n.clearAppBadge();
      return true;
    } catch {
      /* a browser that exposes the API but refuses it (permission, focus) */
      return false;
    }
  }

  /* One export named `supported`, and it is the BOOLEAN. This object literal used to declare
     both `supported` (the function) and `get supported()`; the getter won, so the function
     was unreachable and every caller has always compared the boolean. Written as one
     property so the surface says what it actually was. */
  return { set, get supported(): boolean { return supported(); } };
});
