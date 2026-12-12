/* ui.idle — one armed timer, not a permanent poll.

   Watch used to run a 700ms setInterval for as long as the screen was mounted, and
   every tick read the DOM (`classList.contains`, `matches(":focus-visible")`) to
   decide whether the chrome should fade. On a phone that is a wakeup every 700ms
   forever, doing work on the main thread for a state that changes once.

   The shape that is actually correct: something happens (a tap, a scroll, a key),
   so arm a single timer for the idle threshold. It fires once, the chrome fades,
   and nothing is scheduled until the next activity. The `shouldIdle` predicate is
   evaluated once, at the moment it matters, instead of 80 times a minute. */
XR.define("ui.idle", [], function () {
  "use strict";

  let handle = null;

  /**
   * arm({ after, onIdle, shouldIdle }) → handle
   *   after      ms of stillness before the callback
   *   onIdle     called once
   *   shouldIdle optional guard, evaluated ONCE at fire time (e.g. "only while playing")
   * Arming again replaces the pending timer — a burst of activity schedules one.
   */
  function arm({ after = 3500, onIdle = () => {}, shouldIdle = null } = {}) {
    stop();
    let active = true;
    const self = {};
    const timer = setTimeout(() => {
      active = false;
      handle = null;
      let go = true;
      try { go = shouldIdle ? !!shouldIdle() : true; } catch { go = false; }
      if (go) { try { onIdle(); } catch (err) { console.error("[idle] callback failed", err); } }
    }, Math.max(0, after));
    self.cancel = stop;
    self._timer = timer;
    Object.defineProperty(self, "active", { get: () => active && handle === self });
    handle = self;
    return self;
  }

  /** Cancel a pending idle. Safe to call when nothing is armed. */
  function stop() {
    if (!handle) return false;
    clearTimeout(handle._timer);
    handle = null;   // the handle's `active` getter turns false the moment it is dropped
    return true;
  }

  return { arm, stop, get armed() { return !!handle; } };
});
