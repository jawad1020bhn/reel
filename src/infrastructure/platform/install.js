/* infra.platform.install — the "add to home screen" prompt, done quietly.

   Android fires `beforeinstallprompt` once, and the event is only usable once:
   calling prompt() later replays that stored event. So:
     • capture it, keep it, and preventDefault (do not let Chrome's own banner
       decide for the user);
     • never offer when the app is already installed (display-mode, or the legacy
       navigator.standalone for an iOS web app);
     • remember a dismissal, because a prompt that returns every visit is the
       single most complained-about pattern in installable web apps.

   The caller decides WHERE to ask. This module only knows how, and when not to. */
XR.define("infra.platform.install", [], function () {
  "use strict";
  const DISMISSED_KEY = "xreels.install.dismissed";
  let deferred = null;
  let installed = false;
  let started = false;

  const isStandalone = () => {
    try {
      if (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches) return true;
      if (typeof matchMedia === "function" && matchMedia("(display-mode: fullscreen)").matches) return true;
    } catch { /* older webview */ }
    try { return navigator.standalone === true; } catch { return false; }
  };

  /* window.localStorage rather than the bare global: identical in a browser, and
     reachable from a context that only exposes `window` (a test, a webview). */
  const store = () => {
    try {
      if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch { return null; }   // private mode throws on access
  };

  function dismissed() {
    const s = store();
    try { return s?.getItem(DISMISSED_KEY) === "1"; } catch { return false; }
  }

  function dismiss() {
    const s = store();
    try { s?.setItem(DISMISSED_KEY, "1"); } catch { /* private mode */ }
  }

  function markInstalled() { installed = true; deferred = null; }

  /** Watch for the event. Safe to call once, early; never blocks boot. */
  function start() {
    if (started) return;
    started = true;
    if (isStandalone()) installed = true;
    try {
      window.addEventListener("beforeinstallprompt", (ev) => {
        ev.preventDefault();          // Chrome's own banner stays out of it
        deferred = ev;
      });
      window.addEventListener("appinstalled", markInstalled);
    } catch { /* no window (a test context) */ }
  }

  /** Replay the browser's prompt. Returns "accepted" | "dismissed" | null. */
  async function prompt() {
    if (!deferred) return null;
    const ev = deferred;
    deferred = null;                  // a prompt event is single-use
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice?.outcome === "accepted") markInstalled();
      else dismiss();
      return choice?.outcome || null;
    } catch {
      return null;
    }
  }

  return {
    start, prompt, dismiss, markInstalled,
    get available() { return !!deferred; },
    get dismissed() { return dismissed(); },
    get installed() { return installed || isStandalone(); },
    get shouldOffer() { return !this.installed && !dismissed(); },
  };
});
