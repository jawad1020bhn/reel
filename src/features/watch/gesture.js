/* Pure gesture decisions, shared by the Watch feed and its regression tests. */
XR.define("features.watch.gesture", [], function () {
  "use strict";
  function axis(dx, dy) {
    const x = Math.abs(dx), y = Math.abs(dy);
    if (Math.max(x, y) < 10) return null;
    if (y > x * 1.25) return "y";
    if (x > y * 1.25) return "x";
    return null;
  }
  function offset(dy, height, atStart, atEnd) {
    const blocked = (dy > 0 && atStart) || (dy < 0 && atEnd);
    return blocked ? dy * 0.22 / (1 + Math.abs(dy) / height) : dy * 0.9;
  }
  function release(dy, velocity, height) {
    const reversed = Math.abs(velocity) > 0.25 && Math.sign(velocity) !== Math.sign(dy);
    const advance = !reversed && (Math.abs(dy) > Math.min(90, height * 0.15) || (Math.abs(dy) >= 24 && Math.abs(velocity) > 0.6));
    return advance ? (dy < 0 ? 1 : -1) : 0;
  }
  /**
   * How long the settle takes to travel `remaining` px, given the release velocity.
   *
   * Two numbers used to be wrong here. The floor was 180ms for every release, so a flick
   * that had already committed still crawled in. And the shape was `remaining / velocity`,
   * which is backwards after a flick: `remaining` is then almost the whole viewport, so the
   * harder you threw, the longer it took. Both are why the swipe read as web rather than
   * native. The settle is now led by momentum — 340ms coasting down to 110ms for a throw —
   * and bounded by a distance term so a nudge from the edge is quicker than a full travel.
   *
   * @param {number} remaining px left to travel (signed or not; magnitude is used)
   * @param {number} velocity px/ms at release
   */
  function duration(remaining, velocity) {
    const v = Math.abs(velocity) || 0;
    /* Led by the finger's momentum, then never longer for having further to go than a
       slow release would take.
       The old formula was `remaining / velocity`: after a flick `remaining` is almost the
       whole viewport, so the harder you threw the SLOWER it settled — the opposite of
       every native feed. A throw that has already committed should land in ~90-170ms.
       The distance term is kept, capped, for the slow case: releasing 30px from the edge
       with almost no speed should still take its moment rather than jump. */
    const byMomentum = 340 - 230 * Math.min(1, v / 1.6);          // 340ms coasting → 110ms flick
    const byDistance = 60 + Math.abs(remaining) * 0.22;           // 60ms near the edge → ~280ms across
    return Math.round(Math.max(80, Math.min(byMomentum, byDistance, 340)));
  }
  /**
   * A downward pull at the top of the feed is not a swipe to a previous post — there is no
   * previous post. It is the universal "let me out of this" gesture, and the only thing it
   * can honestly mean. `offset()` already rubber-bands it (the pull barely moves, which is
   * the signal that nothing is above), so this only decides when the pull counts.
   *
   * @param {number} dy downward distance px
   * @param {number} velocity px/ms at release
   * @param {number} height viewport px
   * @param {boolean} atStart the feed is on its first post
   */
  function dismiss(dy, velocity, height, atStart) {
    if (!atStart || dy <= 0) return false;
    /* a deliberate pull, or a short confident flick downwards */
    return dy > Math.min(120, height * 0.18) || (dy >= 44 && velocity > 0.55);
  }
  return { axis, offset, release, duration, dismiss };
});
