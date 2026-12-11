/* core.display.fit — what "fit" means, once.
   One preference (`prefs.fit`) drives the Watch feed and the Viewer. It used to be
   two: Watch read `fit` (auto|contain|cover) while the Viewer read a `viewerFit`
   key that did not exist, so the Viewer was permanently `contain` and its Fit
   button forgot itself on every close. Now the setting in Settings > Playback
   changes both players, and the Fit button in either one moves the same value.

   The stored value is a preference, not a pixel decision; resolving it against the
   media happens here so the same clip looks the same opened from either screen. */
XR.define("core.display.fit", [], function () {
  "use strict";

  const MODES = Object.freeze(["auto", "contain", "cover"]);
  const ORDER = Object.freeze(["auto", "cover", "contain"]);   // what the Fit button cycles

  /** Any stored/garbage value resolves to a real mode. Synonyms are tolerated. */
  function normalize(mode) {
    const v = String(mode || "").trim().toLowerCase();
    if (v === "contain" || v === "fit" || v === "letterbox" || v === "contains") return "contain";
    if (v === "cover" || v === "fill" || v === "crop") return "cover";
    return "auto";
  }

  /** The next mode in the Fit button's cycle (auto → fill → fit → auto). */
  function cycle(mode) {
    const cur = normalize(mode);
    return ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length];
  }

  /** Aspect (w/h) of a media item, from pixels when present, else the stored ratio. */
  function aspectOf(m) {
    if (!m) return 1;
    const w = Number(m.width), h = Number(m.height);
    if (w > 0 && h > 0) return w / h;
    const a = Number(m.aspect);
    return a > 0 ? a : 1;
  }

  /**
   * The object-fit to draw with.
   * - `auto`   letterbox: the safe default, nothing is ever cut off
   * - `cover`  fill the screen, except for vertical (reels-format) media, which the
   *            platform already framed — cropping those cuts the subject, so a
   *            portrait clip stays letterboxed whatever the preference says
   * @param {string} mode the preference (any value; it is normalised)
   * @param {object|number} mediaOrAspect the item being shown, or its aspect ratio
   * @returns {"contain"|"cover"}
   */
  function resolve(mode, mediaOrAspect) {
    if (normalize(mode) === "contain") return "contain";
    if (mediaOrAspect == null) return "contain";
    if (typeof mediaOrAspect === "object" && !knownShape(mediaOrAspect)) return "contain";
    const aspect = typeof mediaOrAspect === "number" ? mediaOrAspect : aspectOf(mediaOrAspect);
    return aspect > 0 && aspect < 0.95 ? "contain" : "cover";
  }

  /** Whether an item says how big it is. Unmeasured media is never cropped blind. */
  function knownShape(m) {
    const w = Number(m.width), h = Number(m.height);
    if (w > 0 && h > 0) return true;
    return Number(m.aspect) > 0;
  }

  /** Human label for the Fit control and its flash message. */
  function label(mode) {
    const m = normalize(mode);
    return m === "cover" ? "Fill" : m === "contain" ? "Fit" : "Auto";
  }

  return { MODES, ORDER, normalize, cycle, resolve, aspectOf, knownShape, label };
});
