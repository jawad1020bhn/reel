/* app.feedContext — the ordered list a player surface (Watch / Viewer) plays through.
   Any feature can hand over "these posts, start here"; Watch/Viewer read it.
   Survives a reload via sessionStorage when available (file:// included). */
XR.define("app.feedContext", ["core.util"], function (util: UtilModule) {
  "use strict";
  const KEY = "xreels.feed.ctx";
  let ctx: FeedContext | null = null;

  function restore(): FeedContext | null {
    if (ctx) return ctx;
    try { const raw = sessionStorage.getItem(KEY); if (raw) ctx = JSON.parse(raw); } catch { /* unavailable */ }
    return ctx;
  }
  /** @param ids post ids in play order · @param index starting position */
  function set(ids: string[], index: number = 0, meta: { label?: string; spec?: QuerySpec | null; origin?: string } = {}): FeedContext {
    ctx = { ids: ids.slice(), index: util.clamp(index, 0, Math.max(0, ids.length - 1)), label: meta.label || "", spec: meta.spec || null, origin: meta.origin || "", at: Date.now() };
    try { sessionStorage.setItem(KEY, JSON.stringify(ctx)); } catch { /* ignore */ }
    return ctx;
  }
  function get(): FeedContext | null { return restore(); }
  function setIndex(i: number): void { if (ctx) { ctx.index = i; try { sessionStorage.setItem(KEY, JSON.stringify(ctx)); } catch { /* ignore */ } } }
  function clear(): void { ctx = null; try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }
  return { set, get, setIndex, clear };
});
