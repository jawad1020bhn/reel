/* ui.deckBar — the feed's place in the list, drawn over the transport bar.
   A thin row of segment marks sits under the playhead (or alone, on a photo) and
   turns the transport into a deck scrubber: drag across it and the feed's
   position follows the finger, 1:1, with the up-next chip riding along so you
   can see where you are going before you let go.

   Pure arithmetic lives in deckRange (no DOM); this owns the markup and the
   drag. It is not a second seek bar: the playhead keeps its own hit band above,
   and this one only answers horizontal drags inside the strip.

   createDeckBar({ count, index, onScrub(index, {commit}), onPreview(index)|null, onCancel()|null,
                  labeller(index) → string })
     → { el, setIndex(i), setCount(n), destroy() } */
XR.define("ui.deckBar", ["ui.dom", "core.util"], function (dom, util) {
  "use strict";
  const h = dom.h;
  const MAX_MARKS = 120;      // beyond this the marks stop being countable

  /**
   * Which post a drag at `ratio` (0..1 across the strip) points at.
   * The strip reads left → right, first → last, and never wraps: dragging off the
   * end holds the end post instead of jumping to the other side of the deck.
   */
  function indexAt(ratio, count) {
    const n = Math.max(1, Number(count) || 1);
    const r = util.clamp(Number(ratio) || 0, 0, 1);
    return util.clamp(Math.round(r * (n - 1)), 0, n - 1);
  }
  /** The inverse, for painting the thumb: where a post sits on the strip. */
  function ratioOf(index, count) {
    const n = Math.max(1, Number(count) || 1);
    if (n === 1) return 0;
    return util.clamp(Number(index) || 0, 0, n - 1) / (n - 1);
  }
  /** How many marks to draw: one per post while they are countable, else a rail. */
  const markCount = (count) => Math.min(Number(count) || 0, MAX_MARKS);

  function createDeckBar(opts = {}) {
    let count = Math.max(0, Number(opts.count) || 0);
    let index = Math.max(0, Number(opts.index) || 0);
    let dragging = false, last = -1, from = 0;

    const marks = h("div.deck-marks", { "aria-hidden": "true" });
    const thumb = h("div.deck-thumb", { "aria-hidden": "true" });
    const el = h("div.deck-bar", { role: "slider", tabindex: "0" }, marks, thumb);

    const label = (i) => (opts.labeller ? opts.labeller(i) : `Post ${i + 1} of ${count}`);

    function paintMarks() {
      const n = markCount(count);
      dom.clear(marks);
      if (!n) return;
      const each = h("div.deck-mark-row");
      for (let i = 0; i < n; i++) each.appendChild(h("i.deck-mark"));
      marks.appendChild(each);
    }
    function paint() {
      el.style.setProperty("--deck-pos", (ratioOf(index, count) * 100).toFixed(3) + "%");
      el.setAttribute("aria-valuemin", "1");
      el.setAttribute("aria-valuemax", String(Math.max(1, count)));
      el.setAttribute("aria-valuenow", String(index + 1));
      el.setAttribute("aria-valuetext", label(index));
      el.setAttribute("aria-label", "Position in this list");
      el.classList.toggle("is-empty", count < 2);
      const active = el.querySelectorAll?.(".deck-mark") || [];
      const on = Math.round(ratioOf(index, Math.max(1, markCount(count))) * (Math.max(1, markCount(count)) - 1));
      active.forEach((m, i) => m.classList.toggle("is-on", i <= on));
    }

    /** The post under a pointer, from the strip's own geometry. */
    function at(e) {
      const r = el.getBoundingClientRect();
      if (!r.width) return index;
      return indexAt((e.clientX - r.left) / r.width, count);
    }
    function move(e) {
      const i = at(e);
      if (i === last) return;
      last = i;
      index = i;
      paint();
      opts.onPreview?.(i);
    }

    function down(e) {
      if (e.button !== undefined && e.button !== 0) return;
      if (count < 2) return;
      e.preventDefault?.();
      e.stopPropagation();
      dragging = true; last = -1; from = index;
      el.setPointerCapture?.(e.pointerId);
      el.classList.add("is-dragging");
      move(e);
    }
    function up(e) {
      if (!dragging) return;
      dragging = false;
      el.classList.remove("is-dragging");
      el.releasePointerCapture?.(e.pointerId);
      opts.onScrub?.(index, { commit: true });
    }
    function cancel() {
      if (!dragging) return;
      dragging = false;
      el.classList.remove("is-dragging");
      /* the file:// and touch world cancels drags all the time (a scroll, a call
         arriving). Nothing was committed, so the thumb goes back where it was and
         the preview is dropped — the strip never drifts away from the feed. */
      index = from;
      paint();
      opts.onCancel?.();
    }
    /* One pointer stream: the feed's own swipe never sees these events because the
       strip stops propagation at pointerdown. */
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", (e) => { if (dragging) { e.preventDefault?.(); e.stopPropagation(); move(e); } });
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("lostpointercapture", up);
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault(); e.stopPropagation();
        index = e.key === "Home" ? 0 : Math.max(0, count - 1);
        paint();
        opts.onScrub?.(index, { commit: true });
        return;
      }
      if (!step) return;
      e.preventDefault(); e.stopPropagation();
      index = util.clamp(index + step, 0, Math.max(0, count - 1));
      paint();
      opts.onScrub?.(index, { commit: true });
    });

    paintMarks();
    paint();

    return {
      el, indexAt, ratioOf,
      get index() { return index; },
      get dragging() { return dragging; },
      /* The list reports where it thinks it is after every jump, but while a drag
         is live the finger owns the position: a stray report must not yank the
         thumb (and the preview) back to the post the drag started on. */
      setIndex(i) { if (dragging) return; index = util.clamp(Number(i) || 0, 0, Math.max(0, count - 1)); paint(); },
      setCount(n) {
        const next = Math.max(0, Number(n) || 0);
        if (next === count) return;
        count = next;
        paintMarks(); paint();
      },
      destroy() { cancel(); el.remove?.(); },
    };
  }

  return { createDeckBar, indexAt, ratioOf, markCount, MAX_MARKS };
});
