/* core.media.actions — the MediaSession action map.

   One list, used for both directions: what mount() reports as bound is what
   unmount() nulls. The old code registered six actions and unregistered six by
   hand in another function, so a seventh could be added to one and forgotten in
   the other - leaving a handler driving a destroyed deck from the notification
   shade. `seekto` is here because Android only makes the lock-screen scrubber
   draggable once it is registered.

   commands: { play, pause, next, prev, seekBy(delta), seekTo(sec) }, each optional.
   Runs under test with a fake session; see tests/media-actions.test.mjs. */

XR.define("core.media.actions", [], function (): MediaActionsModule {
  "use strict";

  type MediaSessionActionName = MediaSessionAction | "seekto";
  type ActionHandler = (details: MediaSessionActionDetails) => void;
  const ACTIONS: Array<[MediaSessionActionName, (c: MediaActionsCommands) => ActionHandler]> = [
    ["play", (c) => () => c.play && c.play()],
    ["pause", (c) => () => c.pause && c.pause()],
    ["previoustrack", (c) => () => c.prev && c.prev()],
    ["nexttrack", (c) => () => c.next && c.next()],
    ["seekbackward", (c) => () => c.seekBy && c.seekBy(-10)],
    ["seekforward", (c) => () => c.seekBy && c.seekBy(10)],
    /* details.seekTime is seconds from the start. A non-finite value is a browser
       bug, not a seek, and clamping it would silently jump to the beginning. */
    ["seekto", (c) => (details) => {
      const t = details && details.seekTime;
      if (c.seekTo && typeof t === "number" && Number.isFinite(t)) c.seekTo(t);
    }],
  ];

  const NAMES: string[] = ACTIONS.map((a) => a[0]);

  function mount(session: MediaSession | null, commands?: MediaActionsCommands): string[] {
    const bound: string[] = [];
    if (!session || typeof session.setActionHandler !== "function") return bound;
    const c = commands || {};
    for (const [name, make] of ACTIONS) {
      try { session.setActionHandler(name, make(c)); bound.push(name); }
      catch { /* this browser does not know the action (Safari on seekto) */ }
    }
    return bound;
  }

  function unmount(session: MediaSession | null, bound: string[] | null): void {
    if (!session || typeof session.setActionHandler !== "function") return;
    for (const name of bound || []) {
      try { session.setActionHandler(name as MediaSessionAction, null); } catch { /* already gone */ }
    }
  }

  return { ACTIONS: NAMES, mount, unmount };
});
