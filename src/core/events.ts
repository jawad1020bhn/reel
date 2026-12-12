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

/** The bus as modules receive it. `on` is generic over the event name so the handler's
    payload comes from EventPayloads (types/domain.d.ts), not from `any`. */
interface EventBus {
  on<K extends keyof EventPayloads>(name: K, fn: (payload: EventPayloads[K]) => void): () => void;
  on(name: string, fn: (payload: any) => void): () => void;
  off(name: string, fn: (payload: any) => void): void;
  once<K extends keyof EventPayloads>(name: K, fn: (payload: EventPayloads[K]) => void): () => void;
  once(name: string, fn: (payload: any) => void): () => void;
  /** Returns how many handlers ran — used by tests and the diagnostics tap. */
  emit<K extends keyof EventPayloads>(name: K, payload: EventPayloads[K]): number;
  emit(name: string, payload?: any): number;
  /** Observe every emit (diagnostics). Returns an unsubscribe. */
  tap(fn: (name: string, payload: any) => void): () => boolean;
}

interface EventsBusModule {
  createBus(): EventBus & { _handlers: Map<string, Set<(payload: any) => void>> };
  bus: EventBus & { _handlers: Map<string, Set<(payload: any) => void>> };
}
