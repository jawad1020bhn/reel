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
  function duration(remaining, velocity) {
    return Math.round(Math.max(180, Math.min(340, Math.abs(remaining) / Math.max(1.8, Math.abs(velocity)))));
  }
  return { axis, offset, release, duration };
});
