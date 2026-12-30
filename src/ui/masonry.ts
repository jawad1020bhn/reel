/* ui.masonry — windowed masonry layout (absolute positioning + column packing).
   Only tiles near the viewport exist in the DOM, so a 10k-post library scrolls fine. */
XR.define("ui.masonry", ["ui.dom"], function (dom: DomModule) {
  "use strict";

  function findScroller(el: HTMLElement): HTMLElement | Window {
    let p = el.parentElement;
    while (p && p !== document.body) { const o = getComputedStyle(p).overflowY; if (o === "auto" || o === "scroll") return p; p = p.parentElement; }
    return window;
  }

  function createMasonry<T>(host: HTMLElement, opts: MasonryOptions<T>): MasonryHandle<T> {
    const o = { colMin: 170, gap: 10, overscan: 900, minCols: 1, maxCols: 8, aspectOf: () => 1, extraHeight: () => 0, ...opts };
    const scroller: HTMLElement | Window = o.scroller || findScroller(host);
    const isWin = scroller === window;
    host.classList.add("masonry");
    let items: T[] = [], pos: MasonryRect[] = [], order: number[] = [], cols = 1, colWidth = 0, hostWidth = 0, maxTileHeight = 0;
    const mounted = new Map<number, MasonryItem>(); // index → api
    let destroyed = false, raf = 0;
    const KEYS: Record<string, MasonryDirection> = { ArrowDown: "down", ArrowUp: "up", ArrowRight: "right", ArrowLeft: "left" };
    function onKey(e: KeyboardEvent): void {
      if (!KEYS[e.key] || e.altKey || e.metaKey || e.ctrlKey) return;
      const target = e.target as HTMLElement | null;
      const tile = target?.closest?.("[data-index]"); if (!tile || tile.parentNode !== host) return;
      const i = Number((tile as HTMLElement).dataset.index); if (!Number.isFinite(i)) return;
      const rtl = getComputedStyle(host).direction === "rtl";
      let dir: MasonryDirection = KEYS[e.key]; if (rtl && (dir === "left" || dir === "right")) dir = dir === "left" ? "right" : "left";
      const j = api.neighbour(i, dir);
      if (j >= 0) { e.preventDefault(); api.focusIndex(j); }
    }
    host.addEventListener("keydown", onKey);

    const viewportTop = (): number => (isWin ? scrollY : (scroller as HTMLElement).scrollTop);
    const viewportH = (): number => (isWin ? innerHeight : (scroller as HTMLElement).clientHeight);
    /* hostOffset is invariant while scrolling (both rects move together), so it is
       measured once per layout instead of forcing a layout read on every frame.
       layout() re-runs on setItems/resize — the only events that can move the host. */
    let cachedOff = 0, offDirty = true;
    function hostOffset(): number { // host top in scroller coordinates
      if (offDirty) {
        const hr = host.getBoundingClientRect();
        if (isWin) cachedOff = hr.top + scrollY;
        else { const sc = scroller as HTMLElement; cachedOff = hr.top - sc.getBoundingClientRect().top + sc.scrollTop; }
        offDirty = false;
      }
      return cachedOff;
    }

    function layout(): void {
      offDirty = true;
      hostWidth = host.clientWidth;
      if (!hostWidth) return;
      cols = Math.min(o.maxCols, Math.max(o.minCols, Math.floor((hostWidth + o.gap) / (o.colMin + o.gap))));
      colWidth = (hostWidth - o.gap * (cols - 1)) / cols;
      const heights = new Array(cols).fill(0);
      pos = new Array(items.length);
      maxTileHeight = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const hgt = Math.round(colWidth / Math.min(2.2, Math.max(0.5, o.aspectOf(it) || 1))) + (o.extraHeight(it) || 0);
        maxTileHeight = Math.max(maxTileHeight, hgt);
        let c = 0; for (let k = 1; k < cols; k++) if (heights[k] < heights[c] - 0.5) c = k;
        pos[i] = { x: Math.round(c * (colWidth + o.gap)), y: Math.round(heights[c]), w: Math.round(colWidth), h: hgt };
        heights[c] += hgt + o.gap;
      }
      host.style.height = Math.max(0, Math.max(...heights, 0) - o.gap) + "px";
      order = pos.map((_, i) => i).sort((a, b) => pos[a].y - pos[b].y);
      for (const [i, api] of mounted) place(api.el, pos[i]);
    }
    function place(el: HTMLElement, p: MasonryRect): void { el.style.transform = `translate(${p.x}px, ${p.y}px)`; el.style.width = p.w + "px"; }

    function lowerBound(y: number): number { let lo = 0, hi = order.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (pos[order[mid]].y < y) lo = mid + 1; else hi = mid; } return lo; }
    function update(): void {
      raf = 0;
      if (destroyed || !pos.length) { for (const [i, api] of mounted) { api.destroy ? api.destroy() : api.el.remove(); mounted.delete(i); } return; }
      const off = hostOffset();
      const top = viewportTop() - off - o.overscan, bottom = viewportTop() - off + viewportH() + o.overscan;
      const want = new Set<number>();
      // Only inspect rows that could intersect the window, not a fixed 1600px
      // tail on every scroll frame. Derived from layout, so tall tiles stay visible.
      const start = lowerBound(top - maxTileHeight);
      for (let k = start; k < order.length; k++) {
        const i = order[k], p = pos[i];
        if (p.y > bottom) break;
        if (p.y + p.h >= top) want.add(i);
      }
      for (const [i, api] of mounted) if (!want.has(i)) { api.destroy ? api.destroy() : api.el.remove(); mounted.delete(i); }
      const frag = document.createDocumentFragment();
      for (const i of want) {
        if (mounted.has(i)) continue;
        const api = o.render(items[i], i, Math.round(colWidth));
        api.el.classList.add("masonry-item");
        api.el.style.setProperty("--i", String(i % 8));
        place(api.el, pos[i]);
        mounted.set(i, api);
        frag.appendChild(api.el);
      }
      if (frag.childNodes.length) host.appendChild(frag);
    }
    const schedule = (): void => { if (!raf && !destroyed) raf = requestAnimationFrame(update); };

    scroller.addEventListener("scroll", schedule as EventListener, { passive: true });
    window.addEventListener("resize", onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") { ro = new ResizeObserver(() => { if (host.clientWidth !== hostWidth) onResize(); }); ro.observe(host); }
    let resizeTimer = 0;
    function onResize(): void { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { layout(); update(); }, 60); }

    const api: MasonryHandle<T> = {
      get items(): T[] { return items; },
      setItems(list: T[]): void { items = list || []; for (const [i, a] of mounted) { a.destroy ? a.destroy() : a.el.remove(); mounted.delete(i); } layout(); update(); },
      relayout(): void { layout(); update(); },
      refresh(): void { update(); },
      each(fn: (a: MasonryItem, i: number) => void): void { for (const [i, a] of mounted) fn(a, i); },
      mounted: (): number => mounted.size,
      positionOf: (i: number): MasonryRect | null => pos[i] || null,
      scrollToIndex(i: number, { behavior = "auto" }: { behavior?: ScrollBehavior } = {}): void {
        const p = pos[i]; if (!p) return;
        const y = hostOffset() + p.y - 80;
        if (isWin) scrollTo({ top: y, behavior }); else (scroller as HTMLElement).scrollTo({ top: y, behavior });
      },
      /** Spatial keyboard navigation: arrows move between tiles by geometry (column-aware). */
      neighbour(i: number, dir: MasonryDirection): number {
        const p = pos[i]; if (!p) return -1;
        const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
        let best = -1, bestScore = Infinity;
        for (let j = 0; j < pos.length; j++) {
          if (j === i) continue;
          const q = pos[j]; const qx = q.x + q.w / 2, qy = q.y + q.h / 2;
          const dx = qx - cx, dy = qy - cy;
          const ok = dir === "down" ? dy > 2 && Math.abs(dx) < p.w : dir === "up" ? dy < -2 && Math.abs(dx) < p.w : dir === "right" ? dx > 2 && Math.abs(dy) < Math.max(p.h, q.h) : dx < -2 && Math.abs(dy) < Math.max(p.h, q.h);
          if (!ok) continue;
          const score = (dir === "up" || dir === "down") ? Math.abs(dy) * 1 + Math.abs(dx) * 0.5 : Math.abs(dx) + Math.abs(dy) * 0.5;
          if (score < bestScore) { bestScore = score; best = j; }
        }
        return best;
      },
      focusIndex(i: number): void {
        if (i < 0 || i >= items.length) return;
        if (!mounted.has(i)) { api.scrollToIndex(i); update(); }
        const a = mounted.get(i);
        if (a) { a.el.focus({ preventScroll: true }); a.el.scrollIntoView({ block: "nearest", inline: "nearest" }); }
      },
      destroy(): void {
        destroyed = true; cancelAnimationFrame(raf); clearTimeout(resizeTimer);
        host.removeEventListener("keydown", onKey);
        scroller.removeEventListener("scroll", schedule as EventListener); window.removeEventListener("resize", onResize); ro?.disconnect();
        for (const [, a] of mounted) a.destroy ? a.destroy() : a.el.remove();
        mounted.clear(); host.style.height = ""; dom.clear(host);
      },
    };
    return api;
  }
  return { createMasonry };
});
