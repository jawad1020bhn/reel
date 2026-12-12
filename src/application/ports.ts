/* app.ports — the contracts the application layer needs from the outside world.

   Nothing here is implemented. Infrastructure modules implement these shapes
   and boot.js binds the abstract names to concrete modules:

     XR.bind("app.ports.storage",       "infra.storage.auto");
     XR.bind("app.ports.router",        "infra.router.hash");
     XR.bind("app.ports.mediaResolver", "infra.media.twimg");
     XR.bind("app.ports.playerEngine",  "infra.media.player");
     XR.bind("app.ports.mediaPrefetch", "infra.media.prefetch");
     XR.bind("app.ports.platform",      "infra.platform");
     XR.bind("app.ports.dataSources",   "infra.datasources");
     XR.bind("app.ports.offlineCache",  "infra.media.offline");
     XR.bind("app.ports.badge",         "infra.platform.badge");
     XR.bind("app.ports.installApp",    "infra.platform.install");

   Swap a binding (e.g. a server-backed storage) without touching app/* code.

   StoragePort       { kind, get(key)→Promise<any>, set(key,val)→Promise, remove(key)→Promise,
                       keys()→Promise<string[]>, clear()→Promise, estimate()→Promise<{used,quota}|null> }
   RouterPort        { current()→string ("/path?query"), navigate(path,{replace?}), back(), onChange(fn)→unsubscribe, href(path)→string }
   MediaResolverPort { thumb(media,size,opts)→url, poster(media,size,opts)→url, full(media,opts)→url,
                       avatar(url,px)→url, sources(media,opts)→[{url,type,bitrate}], download(media)→url, canHls()→bool }
   PlayerEnginePort  { attach(videoEl, media, opts)→optional {ready?:Promise<boolean>}, detach(videoEl), reuse(videoEl)→record|null, canHls()→bool }
   MediaPrefetchPort { blobUrl(url)→blob: URL of an already-warm clip, or "",
                       warm(url,opts)→Promise<blobUrl|null>, prefetch(url,opts,{priority})→Promise,
                       warmAhead(video,url,{duration,bitrate}), has(url)→bool,
                       stats()→{entries,bytes,hits,misses,…}, clear(), setEnabled(on),
                       retain?(urls) cancels obsolete speculative jobs without evicting cached clips }
   OfflineCachePort  { start({enabled})→Promise<state>, warmShell()→Promise<bool>,
                       usage()→Promise<{bytes,entries}|null>, clearMedia()→Promise<bool> }
   PlatformPort      { copy(text)→Promise<bool>, share(data)→Promise<bool>, download(url,name)→Promise<bool>,
                       isTouch()→bool, isMobileView()→bool, landscapeFullscreen(el,video)→Promise<bool>,
                       reducedMotion()→bool, openExternal(url), sha256(text)→Promise<hex>,
                       randomId(bytes)→hex, dpr()→number, isFile()→bool, vibrate(ms) }
   DataSourcesPort   { get(kind)→DataSource|null, all()→DataSource[],
                       deletionState()→Promise<{enabled, deletedIds}>, deletePost(id,password)→Promise<{deleted,id,deletedIds}> }
   DataSource        { id, label, kind:'auto'|'file'|'text'|'url'|'reddit', available()→bool,
                       load(arg?)→Promise<{json?, text?, label}|{parts:[{json?, text?, label}], label}|null> }
                     ('parts' = one library spread over several files, e.g. data/x-posts.json + data/x-posts2.json;
                      the importer merges them by post id)
*/
XR.define("app.ports", [], function () {
  "use strict";
  const SHAPES: Record<string, string[]> = {
    storage: ["get", "set", "remove", "keys", "clear"],
    router: ["current", "navigate", "back", "onChange", "href"],
    mediaResolver: ["thumb", "poster", "full", "avatar", "sources", "download"],
    playerEngine: ["attach", "detach"],
    mediaPrefetch: ["blobUrl", "warm", "prefetch", "stats", "clear"],
    offlineCache: ["start", "warmShell", "usage", "clearMedia"],
    platform: ["copy", "download", "isTouch", "isMobileView", "landscapeFullscreen", "sha256", "randomId", "dpr", "openExternal"],
    dataSources: ["get", "all"],
    /* the launcher icon, and the install prompt: both are platform facts the UI
       may ask about, and neither may be reached from a feature directly */
    badge: ["set"],
    installApp: ["start", "prompt"],
  };
  /** Fail fast at boot when a bound implementation misses a method. */
  function assertPort<T>(name: string, impl: T): T {
    const required = SHAPES[name] || [];
    const missing = required.filter((m) => typeof (impl as Record<string, unknown> | null | undefined)?.[m] !== "function");
    if (missing.length) throw new Error(`port "${name}" is missing: ${missing.join(", ")}`);
    return impl;
  }
  return { SHAPES, assertPort };
});
