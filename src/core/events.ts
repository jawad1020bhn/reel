/* core.events — a tiny synchronous event bus.
   Features never import each other; they talk through this bus (or through
   application services). Payloads are plain objects; names live in
   core.domain.events so typos fail loudly in one place.
   Source: events.ts (npm run ts:build). */
XR.define("core.events", [], function () {
  "use strict";

  type Handler = (payload: any) => void;

  function createBus() {
    const handlers = new Map<string, Set<Handler>>();

    function on(name: string, fn: Handler): () => void {
      if (!handlers.has(name)) handlers.set(name, new Set());
      (handlers.get(name) as Set<Handler>).add(fn);
      return () => off(name, fn);
    }
    function off(name: string, fn: Handler): void { handlers.get(name)?.delete(fn); }
    function once(name: string, fn: Handler): () => void {
      const stop = on(name, (payload) => { stop(); fn(payload); });
      return stop;
    }
    const taps = new Set<(name: string, payload: any) => void>();   // observers of every emit (diagnostics)
    function emit(name: string, payload?: any): number {
      for (const t of taps) { try { t(name, payload); } catch { /* never break emit */ } }
      const set = handlers.get(name);
      if (!set) return 0;
      for (const fn of [...set]) {
        try { fn(payload); } catch (err) { console.error(`[bus] handler for "${name}" failed`, err); }
      }
      return set.size;
    }
    const tap = (fn: (name: string, payload: any) => void): (() => boolean) => { taps.add(fn); return () => taps.delete(fn); };
    return { on, off, once, emit, tap, _handlers: handlers };
  }

  return { createBus, bus: createBus() };
});
