/* core.display.fit — what "fit" means, once.
   One preference (`prefs.fit`) drives the Watch feed and the Viewer. It used to be
   two: Watch read `fit` (auto|contain|cover) while the Viewer read a `viewerFit`
   key that did not exist, so the Viewer was permanently `contain` and its Fit
   button forgot itself on every close. Now the setting in Settings > Playback
   changes both players, and the Fit button in either one moves the same value.

   The stored value is a preference, not a pixel decision; resolving it against the
   media happens here so the same clip looks the same opened from either screen. */
XR.define("core.display.fit", [], function (): FitModule {
  "use strict";

  const MODES: readonly string[] = Object.freeze(["auto", "contain", "cover"]);
  const ORDER: readonly string[] = Object.freeze(["auto", "cover", "contain"]);   // what the Fit button cycles

  /** Any stored/garbage value resolves to a real mode. Synonyms are tolerated. */
  function normalize(mode?: string | null): string {
    const v = String(mode || "").trim().toLowerCase();
    if (v === "contain" || v === "fit" || v === "letterbox" || v === "contains") return "contain";
    if (v === "cover" || v === "fill" || v === "crop") return "cover";
    return "auto";
  }

  /** The next mode in the Fit button's cycle (auto → fill → fit → auto). */
  function cycle(mode?: string | null): string {
    const cur = normalize(mode);
    return ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length];
  }

  /** Aspect (w/h) of a media item, from pixels when present, else the stored ratio. */
  function aspectOf(m?: MediaShape | null): number {
    if (!m) return 1;
    const w = Number(m.width), h = Number(m.height);
    if (w > 0 && h > 0) return w / h;
    const a = Number(m.aspect);
    return a > 0 ? a : 1;
  }

  /**
   * The object-fit to draw with.
   * - `auto`   adaptive, the way a reels player should behave. Everything is contained
   *            except portrait, which keeps the look it has always had. The change is
   *            landscape: under the old rule a 16:9 clip resolved to `cover`, so a
   *            vertical frame cropped most of its width and it read as "zoomed in". A wide
   *            clip can only be shown whole inside a 9:16 box by being contained, so it
   *            letterboxes — bars above and below, exactly like a native reels player.
   * - `cover`  fill the screen, except for vertical media, which the platform already
   *            framed — cropping those cuts the subject, so a portrait clip stays
   *            letterboxed whatever the preference says
   * @param {string} mode the preference (any value; it is normalised)
   * @param {object|number} mediaOrAspect the item being shown, or its aspect ratio
   * @returns {"contain"|"cover"}
   */
  function resolve(mode?: string | null, mediaOrAspect?: MediaShape | number | null): string {
    const wanted = normalize(mode);
    if (wanted === "contain") return "contain";
    if (mediaOrAspect == null) return "contain";
    if (typeof mediaOrAspect === "object" && mediaOrAspect !== null && !knownShape(mediaOrAspect)) return "contain";
    const aspect = typeof mediaOrAspect === "number" ? mediaOrAspect : aspectOf(mediaOrAspect as MediaShape);
    /* Portrait keeps its existing look whatever the preference says: it is already framed
       for a vertical box, and cropping it cuts the subject. */
    if (aspect > 0 && aspect < 0.95) return "contain";
    /* Landscape and square: letterbox under auto. The frame is vertical, so a wide clip
       can only be shown whole by being contained; cropping it (the old rule) threw away
       most of the width and read as "zoomed in". Fill remains an explicit opt-in. */
    return wanted === "cover" ? "cover" : "contain";
  }

  /** Whether an item says how big it is. Unmeasured media is never cropped blind. */
  function knownShape(m: MediaShape): boolean {
    const w = Number(m.width), h = Number(m.height);
    if (w > 0 && h > 0) return true;
    return Number(m.aspect) > 0;
  }

  /** Human label for the Fit control and its flash message. */
  function label(mode?: string | null): string {
    const m = normalize(mode);
    return m === "cover" ? "Fill" : m === "contain" ? "Fit" : "Auto";
  }

  return { MODES, ORDER, normalize, cycle, resolve, aspectOf, knownShape, label };
});
