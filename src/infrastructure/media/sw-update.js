/* infra.media.swUpdate — make a deploy actually arrive.

   The shell is served stale-while-revalidate: the first load after a deploy gets
   the PREVIOUS stylesheet and scripts, with a fresh copy fetched behind the user.
   Bumping the cache VERSION fixes the *next* visit, which means a CSS fix can be
   invisible for an entire session — and read as "that did nothing".

   The fix is one reload, once, at the moment a new worker takes control. The
   three rules that matter:
     • never reload when there was no previous controller (that is a first
       install, and reloading would be a surprise, not an update);
     • never reload twice (a second controllerchange is a loop, not an update);
     • never block first paint waiting on any of it.
   The caller decides whether the feature is on; infrastructure owns the mechanics. */
XR.define("infra.media.swUpdate", [], function () {
  "use strict";

  let watched = false;
  let reloaded = false;

  const sw = () => {
    try { return typeof navigator !== "undefined" ? navigator.serviceWorker || null : null; }
    catch { return null; }
  };

  /** True when this page was already being served by a worker before we looked. */
  function hadController() {
    const c = sw();
    return !!(c && c.controller);
  }

  /** Reload once, on the first controller change. Idempotent. */
  function watch() {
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
  async function check(url = "./sw.js") {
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
    get reloaded() { return reloaded; },
  };
});
