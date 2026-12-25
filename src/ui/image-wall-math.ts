/* ui.imageWallMath — pure windowing for the image wall ("see the whole list at
   a glance"). ui.imageWall owns rendering and laziness; this owns the arithmetic:
   which slice of the list to mount, how many columns fit, and which cell a key
   jumps to. No DOM, so it is unit-tested like the gesture maths. It lives in ui
   because the wall is shared: the Viewer opens it, and so does Watch. */
XR.define("ui.imageWallMath", [], function () {
  "use strict";

  /** A bounded window around the current post, so opening the wall on a 2,500-post
      list never renders 2,500 nodes on a phone. */
  function window(length: number, index: number, size: number = 60): WallWindow {
    const total = Math.max(0, Number(length) || 0);
    if (!total) return { from: 0, to: 0, total: 0, hasPrev: false, hasNext: false };
    const span = Math.max(1, Math.min(size, total));
    const at = Math.min(total - 1, Math.max(0, Number(index) || 0));
    /* centre the current post, then slide the window inside the list */
    let from = at - Math.floor(span / 2);
    from = Math.max(0, Math.min(from, total - span));
    return { from, to: from + span, total, hasPrev: from > 0, hasNext: from + span < total };
  }

  /** The column count that keeps tiles between min and max px on this width. */
  function columns(width: number, min: number = 92, max: number = 168): number {
    const w = Number(width) || 0;
    if (!w) return 3;
    let best = 1;
    for (let n = 1; n <= 12; n++) {
      const cell = w / n;
      if (cell >= min) best = n;
      if (cell <= max) break;
    }
    return best;
  }

  /** Arrow-key movement inside a grid of `cols` columns. Returns the next index,
      clamped (never wrapped). The mounted window always straddles the current
      post, so a legal move stays inside it. */
  function move(index: number, key: string, cols: number, total: number): number {
    const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[key];
    if (!step) return index;
    return Math.min(total - 1, Math.max(0, index + step));
  }

  return { window, columns, move };
});
