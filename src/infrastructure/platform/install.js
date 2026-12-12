/* infra.platform.install — the "add to home screen" prompt, done quietly.
   beforeinstallprompt is single-use: capture it, preventDefault, replay on demand.
   Never offer when already installed, and remember a dismissal. */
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
    }
    catch { /* older webview */ }
    try {
      return navigator.standalone === true;
    }
    catch {
      return false;
    }
  };
  /* window.localStorage rather than the bare global: identical in a browser, and
       reachable from a context that only exposes `window` (a test, a webview). */
  const store = () => {
    try {
      if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
      return typeof localStorage !== "undefined" ? localStorage : null;
    }
    catch {
      return null;
    } // private mode throws on access
  };
  function dismissed() {
    const s = store();
    try {
      return s?.getItem(DISMISSED_KEY) === "1";
    }
    catch {
      return false;
    }
  }
  function dismiss() {
    const s = store();
    try {
      s?.setItem(DISMISSED_KEY, "1");
    }
    catch { /* private mode */ }
  }
  function markInstalled() { installed = true; deferred = null; }
  /** Watch for the event. Safe to call once, early; never blocks boot. */
  function start() {
    if (started) return;
    started = true;
    if (isStandalone()) installed = true;
    try {
      window.addEventListener("beforeinstallprompt", (ev) => {
        ev.preventDefault(); // Chrome's own banner stays out of it
        deferred = ev;
      });
      window.addEventListener("appinstalled", markInstalled);
    }
    catch { /* no window (a test context) */ }
  }
  /** Replay the browser's prompt. Returns "accepted" | "dismissed" | null. */
  async function prompt() {
    if (!deferred) return null;
    const ev = deferred;
    deferred = null; // a prompt event is single-use
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice?.outcome === "accepted") markInstalled();
      else dismiss();
      return choice?.outcome || null;
    }
    catch {
      return null;
    }
  }
  const install = {
    start, prompt, dismiss, markInstalled,
    get available() { return !!deferred; },
    get dismissed() { return dismissed(); },
    get installed() { return installed || isStandalone(); },
    get shouldOffer() { return !install.installed && !dismissed(); },
  };
  return install;
});
