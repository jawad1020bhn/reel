/* ui.idle — one armed timer per activity, not a permanent poll. Something happens
   (a tap, a scroll, a key), so arm a single timer for the idle threshold: it fires
   once and nothing is scheduled until the next activity. The `shouldIdle` predicate
   is evaluated once, at the moment it matters, instead of 80 times a minute. */
XR.define("ui.idle", [], function () {
  "use strict";

  let handle: IdleHandle | null = null;

  /** Arming again replaces the pending timer, so a burst of activity schedules only one.
      `shouldIdle` is a guard evaluated ONCE at fire time ("only while playing"). */
  function arm({ after = 3500, onIdle = () => {}, shouldIdle = null }: { after?: number; onIdle?(): void; shouldIdle?: (() => boolean) | null } = {}): IdleHandle {
    stop();
    let active = true;
    const self = {} as IdleHandle;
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
  function stop(): boolean {
    if (!handle) return false;
    clearTimeout(handle._timer);
    handle = null;   // the handle's `active` getter turns false the moment it is dropped
    return true;
  }

  return { arm, stop, get armed(): boolean { return !!handle; } };
});
