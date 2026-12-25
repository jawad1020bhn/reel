/* ui.videoPool — keep a few decoders warm instead of building one per swipe.

   The feed used to create a fresh `<video>` for every cell and destroy it when the cell
   scrolled out of the window. Each swipe therefore paid, in order: element allocation,
   source attach, codec negotiation, decoder init, first frame, then play. Instagram does
   none of that — it holds a small set of live decoders, moves their `src` between clips,
   and lets the swipe itself be a compositor-only transform on a surface that is already
   warm.

   This pool is that idea, bounded:
     - take(mediaId)      → an element already attached to that media, if we have one
     - keep(mediaId, el)  → hand an element back warm, instead of destroying it
     - capacity is small (3 on a phone, 5 on a desktop). A `<video>` holds a decoder and a
       reference to its buffered bytes; more than a handful is worse, not better.

   Two rules that keep it safe:
     1. A pooled element is only reused for the SAME media id. Rebinding `src` on a live
        element drops the decoder anyway, so a "free element for anything" pool buys
        nothing and risks showing the wrong clip for a frame.
     2. Eviction is least-recently-used and clears the element fully (`removeAttribute`,
        `load()`), so an evicted entry does not keep bytes alive. */
XR.define("ui.videoPool", ["ui.dom", "core.events", "core.domain.events"], function (dom: DomModule, events: { bus: EventBus }, EV: EventsModule) {
  "use strict";

  /** mediaId → { el, addedAt, lastUsed, touches } */
  const entries = new Map<string, PoolEntry>();
  let hits = 0, misses = 0;

  const isTouchOnly = (): boolean => {
    try { return matchMedia("(pointer: coarse)").matches; } catch { return false; }
  };

  /** A phone cannot afford desktop-sized decoding pressure. */
  function capacity(): number {
    return isTouchOnly() ? 3 : 5;
  }

  /** Drop an entry completely: listeners, bytes, decoder. */
  function evict(mediaId: string): void {
    const entry = entries.get(mediaId);
    if (!entry) return;
    entries.delete(mediaId);
    try {
      const el = entry.el;
      el.pause();
      el.removeAttribute("src");
      // A pooled element lives in the DOM (detached nodes can be collected, and iPadOS
      // historically refused to decode off-document video). Empty it, keep the node.
      el.load();
      el.dataset.pooled = "";
    } catch { /* already gone */ }
  }

  function trim(): void {
    const cap = capacity();
    if (entries.size <= cap) return;
    /* least recently used first */
    const sorted = [...entries.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    let excess = entries.size - cap;
    for (const [id] of sorted) {
      if (excess-- <= 0) break;
      evict(id);
    }
  }

  /**
   * take(mediaId) → { el, ready } | null
   * Returns an element that is ALREADY attached to this media. `ready` is the promise-free
   * reading of readyState: >= 2 means a frame can be presented without waiting.
   */
  function take(mediaId: string): PoolTake | null {
    const entry = entries.get(mediaId);
    if (!entry) { misses++; return null; }
    entry.lastUsed = Date.now();
    entry.touches++;
    hits++;
    return { el: entry.el, ready: (entry.el.readyState || 0) >= 2, entry };
  }

  /**
   * keep(mediaId, el) — hand an element back so the next visit to this media is instant.
   * Returns false when the pool refused it (already present, or the element is unusable).
   */
  function keep(mediaId: string, el: HTMLVideoElement): boolean {
    if (!mediaId || !el) return false;
    /* Same media, different element: two cells showing one clip (a repost, a duplicate).
       The pool refuses the newcomer rather than answering "yes" — the caller parks the
       element only when this returns true, so a yes here would leave an element in the
       pool host that nothing ever evicts: a decoder leak with no owner. */
    const existing = entries.get(mediaId);
    if (existing) return existing.el === el;
    if (entries.size >= capacity() * 2) {
      /* hard ceiling before trimming: never let a pathological window hold 20 decoders */
      trim();
      if (entries.size >= capacity() * 2) return false;
    }
    try {
      el.dataset.pooled = "1";
      /* A warmed element must not be paused mid-buffer; it keeps the decoder and the
         buffered ranges, which is the entire point. */
      entries.set(mediaId, { el, addedAt: Date.now(), lastUsed: Date.now(), touches: 0 });
    } catch { return false; }
    trim();
    return true;
  }

  /** forget(mediaId) — a specific entry is wrong (source failed, post deleted). */
  function forget(mediaId: string): void { evict(mediaId); }

  function clear(): void { for (const id of [...entries.keys()]) evict(id); }
  function has(mediaId: string): boolean { return entries.has(mediaId); }
  function size(): number { return entries.size; }
  function stats(): VideoPoolStats { return { size: entries.size, capacity: capacity(), hits, misses, ids: [...entries.keys()] }; }

  /* A deploy replaces the dataset: pooled elements are then pointing at posts that no
   longer exist, and their bytes are dead weight. */
  try {
    /* The bus signature is (name, payload) — any parameter here would receive the event
       NAME, which is how a handler that "looks fine" silently receives the wrong value. */
    events.bus.on(EV.DATASET_CHANGED, function onDatasetChanged() { clear(); });
  } catch { /* event not declared in this build */ }

  return { take, keep, forget, clear, has, size, stats, capacity };
});
