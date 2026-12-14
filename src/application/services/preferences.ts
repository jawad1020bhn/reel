/* app.prefs — user preferences: defaults, persistence, change events.
   UI never writes localStorage directly; it calls prefs.set(). The shell
   applies document-level effects (theme, density…) by listening to PREFS_CHANGED. */
XR.define("app.prefs", ["app.ports.storage", "core.events", "core.domain.events", "core.domain.model"], function (storage: StoragePort, events: { bus: EventBus }, EV: EventsModule, model: ModelModule) {
  "use strict";
  const KEY = "xreels.prefs.v1";

  const DEFAULTS = Object.freeze({
    /* appearance */
    language: "auto",         // auto | en  (the app ships English only)
    accentColor: "red", // red | blue | violet | green | orange
    density: "cozy",          // compact | cozy | comfortable
    tileShape: "natural",     // natural | portrait | square
    tileInfo: "hover",        // hover | always | never  (creator/caption strip on tiles)
    hoverPreview: true,       // muted preview when the pointer rests on a video tile
    reduceMotion: "system",   // system | on | off
    leanEffects: false, // reduce blur, shadow, and nonessential visual work on slower devices
    landing: "discover",      // discover | library | watch
    /* playback */
    autoplay: true,
    startMuted: true,
    loopShorts: true,         // clips ≤ 60s loop, longer ones auto-advance
    autoAdvance: true,        // move to the next post when a clip ends
    imageSeconds: 0,          // 0 = images never auto-advance in Watch
    fit: "auto",              // auto | contain | cover
    rememberProgress: true,
    preload: true,            // warm the next/previous cells
    preloadDepth: "near",     // near: 2 clips ahead · deep: 3 (see features/watch warmDepth)
    offlineCache: true,       // keep the shell + watched media on the device (service worker)
    speed: 1,
    shortMaxSeconds: model.SHORT_MAX_SECONDS,
    tileOpens: "auto",        // auto: videos → Watch, photos/albums → Viewer
    /* shuffle — how the smart shuffle weighs your history (see core.query.engine smartShuffle) */
    shuffleMode: "balanced",  // fresh | balanced | discovery
    shuffleLearn: true,       // learn from dwell/skips and creator affinity
    shuffleFreshDeck: true,   // a page reload deals a new deck (off = keep the same order)
    wheelStep: true,          // one post per mouse-wheel notch in Watch
    /* privacy */
    blur: false,              // blur stills until hover/tap
    seenDim: true,            // dim tiles you already opened
    discreet: false,          // neutral tab title + icon
    hideSensitive: false,     // hide posts flagged sensitive (X), or NSFW (Reddit)
    lockMinutes: 0,           // auto-lock after N minutes hidden (0 = only on launch)
    /* sources — switch each site's saves in or out of every list (data stays loaded) */
    showX: true,              // posts from the X library (data/x-posts.json + x-posts2.json…, uploads…)
    showReddit: true,         // posts from data/r-posts.json
    redditImagesOnly: false,  // with Reddit on: photos & galleries only, no Reddit videos
    /* data */
    dataPriority: "file",     // legacy (pre-1.1): migrated into the libraries index
    keepTextOnly: false,
    /* keep posts whose media a scan found unreachable out of the feeds. Nothing is deleted:
       they stay openable on the Unreachable page and come back when the switch is off. */
    hideUnreachable: false,
    localMediaDir: "",        // e.g. "media" → media/<postId>_<n>.<ext> is tried first
  });

  let prefs = { ...DEFAULTS };
  let loaded = false;

  async function load(): Promise<Prefs> {
    try {
      const stored = await storage.get(KEY);
      if (stored && typeof stored === "object") prefs = { ...DEFAULTS, ...stored };
    } catch (err) { console.warn("[prefs] load failed", err); }
    loaded = true;
    events.bus.emit(EV.PREFS_CHANGED, { prefs, patch: prefs, initial: true });
    return prefs;
  }
  function get<K extends keyof Prefs>(key: K): Prefs[K];
  function get(): Prefs;
  function get(key?: keyof Prefs): Prefs | Prefs[keyof Prefs] { return key === undefined ? prefs : prefs[key]; }
  function set(patch: Partial<Prefs>): Prefs {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (k in DEFAULTS && (prefs as Record<string, unknown>)[k] !== v) clean[k] = v;
    if (!Object.keys(clean).length) return prefs;
    prefs = { ...prefs, ...clean };
    storage.set(KEY, prefs).catch(() => {});
    events.bus.emit(EV.PREFS_CHANGED, { prefs, patch: clean });
    return prefs;
  }
  function reset(): void {
    prefs = { ...DEFAULTS };
    storage.set(KEY, prefs).catch(() => {});
    events.bus.emit(EV.PREFS_CHANGED, { prefs, patch: prefs, reset: true });
  }
  const onChange = (fn: (payload: { prefs: Prefs; patch: Partial<Prefs> }) => void): (() => void) => events.bus.on(EV.PREFS_CHANGED, fn);

  return { DEFAULTS, load, get, set, reset, onChange, isLoaded: () => loaded, KEY };
});
