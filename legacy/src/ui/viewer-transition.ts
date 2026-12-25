/* ui.viewerTransition — the Viewer grows out of the thing you tapped, and shrinks back
   into it when you close.

   This is the single most "native vs web" moment in the app. A photo viewer that fades in
   over a fresh DOM reads as a page; one that unfolds from the tile under your finger reads
   as a photo. The trick is not an animation — it is that the browser interpolates between
   the tile's box and the viewer's box, so the pixels travel.

   Mechanics: before the viewer mounts, the tapped tile gets `view-transition-name: media`.
   After it mounts, the stage element gets the same name. `startViewTransition` then has two
   snapshots of the same name and morphs one into the other. On close the reverse happens.

   Why it lives here rather than in either feature: the tile is `ui.tile`, the stage is
   `features.viewer`, and neither may import the other (see the layer rules). This module
   owns only the *naming protocol*, and both sides call it.

   Everything degrades: no View Transitions API, reduced motion, or a missing origin all
   fall through to the viewer's own fade. Nothing here can leave a stale `view-transition-
   name` behind, because every enter is paired with a release that clears both boxes. */
XR.define("ui.viewerTransition", ["ui.dom"], function (dom: DomModule) {
  "use strict";

  const NAME = "media";
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let originEl: HTMLElement | null = null;   // the tile the viewer was opened from
  let stageEl: HTMLElement | null = null;    // the viewer's picture box, once mounted
  let busy = false;

  const reduced = (): boolean =>
    (mq && mq.matches) || (typeof document !== "undefined" && document.documentElement.dataset.motion === "reduce");

  const supported = (): boolean =>
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    document.visibilityState === "visible" &&
    !reduced();

  /** Clear the name from both boxes. Safe to call any number of times. */
  function release(): void {
    for (const el of [originEl, stageEl]) {
      try { if (el && el.style) el.style.viewTransitionName = ""; } catch { /* detached */ }
    }
    originEl = null;
    stageEl = null;
  }

  /**
   * Mark the element the viewer is opening FROM. Called on the tap, before the event that
   * mounts the viewer, because the snapshot has to see it already named.
   */
  function setOrigin(el: HTMLElement | null): boolean {
    if (!el || !supported()) { originEl = null; return false; }
    release();
    try { el.style.viewTransitionName = NAME; } catch { return false; }
    originEl = el;
    return true;
  }

  /**
   * Mark the viewer's stage as the destination. Called once the viewer's DOM is in place
   * but before the browser takes its "after" snapshot.
   */
  function setStage(el: HTMLElement | null): boolean {
    if (!el) return false;
    try { el.style.viewTransitionName = NAME; } catch { return false; }
    stageEl = el;
    return true;
  }

  /**
   * Run `change` (which mounts or unmounts the viewer) inside a transition when the
   * browser can do it. Returns a promise that settles when the animation does — callers
   * must not wait on it to make the viewer interactive.
   */
  function run(change: () => void, { onDone }: { onDone?: () => void } = {}): Promise<boolean> {
    /* Always returns a promise, never throws synchronously: callers open a view and chain
       `.then(...)`, so a bare throw here would skip their `.catch` and become an unhandled
       rejection that tells nobody the viewer failed to open. */
    if (!supported() || !originEl || !stageEl || busy) {
      try { change(); } catch (err) { release(); return Promise.reject(err); }
      return Promise.resolve(false);
    }
    busy = true;
    let t: ViewTransition;
    try {
      t = document.startViewTransition(() => {
        /* If the mount throws, the transition machinery catches it and still resolves —
           which would leave both boxes named with no morph to explain them. Clean up here,
           where we know the change actually ran, and let the error surface to the caller. */
        try {
          change();
        } catch (err) {
          release();
          busy = false;
          throw err;
        }
      });
    } catch (err) {
      /* startViewTransition itself refused (already running, page not eligible). The
         change has not run yet, so run it plainly. */
      busy = false;
      try { change(); } catch (e2) { release(); return Promise.reject(e2); }
      return Promise.resolve(false);
    }
    const done = () => {
      busy = false;
      release();
      onDone?.();
    };
    /* `finished` rejects if the transition is skipped (a second navigation, the tab
       hiding). That is not an error the user needs to see. */
    return t.finished.then(() => { done(); return true; }, () => { done(); return false; });
  }

  /** True when a morph would actually run for the current origin. */
  const canMorph = (): boolean => supported() && !!originEl && !!stageEl && !busy;

  const isOrigin = (el: Element | null): boolean => !!originEl && originEl === el;

  return { NAME, supported, canMorph, setOrigin, setStage, release, run, isOrigin };
});
