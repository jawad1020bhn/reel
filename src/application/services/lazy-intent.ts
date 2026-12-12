/* app.lazyIntent — reach a lazily-loaded feature on demand.

   A lazy feature is not listening when it is not loaded. `mod+k` emits PALETTE_OPEN,
   but before features.palette has been fetched nothing subscribes to that event, so
   the keystroke goes nowhere and the palette looks broken. Same for any future
   feature reached by an event rather than a route.

   The shape: `open(id, event, payload)` loads the feature, waits for its `init()` to
   have subscribed, then emits. The event therefore arrives at a listener that exists.
   If the feature is already loaded the emit happens immediately — the common case
   costs one promise.

   This is what makes "move a feature to lazyFeatures" safe, which is the whole point:
   moving a feature should change when its code loads, never whether its entry points
   work. */
XR.define("app.lazyIntent", ["app.features", "core.events"], function (features: FeaturesModule, events: { bus: EventBus }) {
  "use strict";

  const pending = new Map<string, Promise<boolean>>();

  /** Resolves true when delivered to a loaded feature, false when it could not load.
      Never rejects: a broken optional feature must not break the keystroke that asked. */
  function open(id: string, eventName: EventName, payload: Record<string, unknown> = {}): Promise<boolean> {
    const feature = features.get(id);
    /* An unknown id is a programming error worth reporting, but not worth throwing
       into a key handler. */
    if (!feature) { console.warn(`[lazyIntent] no feature "${id}"`); return Promise.resolve(false); }
    if (!feature.lazy) { events.bus.emit(eventName, payload); return Promise.resolve(true); }

    /* Coalesce: holding mod+k must not start five parallel fetches of the same script. */
    if (pending.has(id)) {
      return pending.get(id)!.then((ok) => { if (ok) events.bus.emit(eventName, payload); return ok; });
    }
    const load = features.load(id)
      .then(() => { events.bus.emit(eventName, payload); return true; })
      .catch((err) => { console.error(`[lazyIntent] could not load "${id}"`, err); return false; })
      .finally(() => pending.delete(id));
    pending.set(id, load);
    return load;
  }

  return { open, get loading(): boolean { return pending.size > 0; } };
});
