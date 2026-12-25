/* infra.media.swUpdate — make a deploy actually arrive: one reload, once, when a new
   worker takes control. Never on a first install, never twice, never before paint. */
XR.define("infra.media.swUpdate", [], function () {
  "use strict";

  let watched = false;
  let reloaded = false;

  const sw = (): ServiceWorkerContainer | null => {
    try { return typeof navigator !== "undefined" ? navigator.serviceWorker || null : null; }
    catch { return null; }
  };

  /** True when this page was already being served by a worker before we looked. */
  function hadController(): boolean {
    const c = sw();
    return !!(c && c.controller);
  }

  /** Reload once, on the first controller change. Idempotent. */
  function watch(): boolean {
    const c = sw();
    if (!c || watched) return false;
    watched = true;
    /* Capture this BEFORE the listener: on a first install the controller is null
       now and appears later, and that first appearance must not reload. */
    const had = hadController();
    c.addEventListener("controllerchange", () => {
      if (reloaded) return;
      if (!had) return;
      reloaded = true;
      try { location.reload(); } catch { /* torn down */ }
    });
    return true;
  }

  /** Ask the browser to look for a new worker now. Never throws. */
  async function check(url: string = "./sw.js"): Promise<boolean> {
    const c = sw();
    if (!c) return false;
    try {
      const reg = await c.register(url, { scope: "./", updateViaCache: "none" });
      try { await reg?.update?.(); } catch { /* offline, or no network */ }
      watch();
      return true;
    } catch {
      /* file://, a hardened browser, or no support: the app runs without it */
      return false;
    }
  }

  return {
    watch, check,
    get reloaded(): boolean { return reloaded; },
  };
});
