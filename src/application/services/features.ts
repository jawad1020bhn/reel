/* app.features — the feature registry (plugin host).

   A feature is a kernel module named "features.<id>" whose factory returns a manifest:
     {
       id: "library",                 // unique
       title: "Library",              // nav label
       icon: "grid",                  // ui.icons name
       route: "/library",             // pattern; may contain /:param or /:param?
       nav: true,                     // show in the sidebar/bottom bar
       order: 20,                     // nav order
       mount(outlet, route) {…},      // render into the outlet element
       unmount() {…},                 // cleanup (optional)
       update(route) {…},             // same route, new params/query (optional; default = unmount+mount)
       commands() → [{id,title,hint,run,keys?}]   // for the command palette (optional)
       shortcuts: { "g l": () => … } // optional global key chords
     }
   Features never import each other. They talk through app.nav, the event bus and app.* services. */
XR.define("app.features", ["app.nav", "core.util"], function (nav: NavModule, util: UtilModule) {
  "use strict";
  const list: RegisteredFeature[] = [];
  const byId = new Map<string, RegisteredFeature>();
  const loading = new Map<string, Promise<RegisteredFeature>>();
  const loadedScripts = new Set<string>();
  const loadedStyles = new Set<string>();
  const styleLoads = new Map<string, Promise<void>>();

  function register(manifest: FeatureManifest): RegisteredFeature {
    if (!manifest || !manifest.id) throw new Error("Feature manifest needs an id");
    const existing = byId.get(manifest.id);
    if (existing) {
      /* A lightweight nav descriptor is upgraded in place when its feature module arrives. */
      if (existing.lazy && !manifest.lazy) {
        Object.assign(existing, manifest);
        delete existing.lazy;
        delete existing.scripts;
        delete existing.styles;
        list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
        return existing;
      }
      console.warn(`[features] duplicate feature "${manifest.id}" ignored`);
      return existing;
    }
    const m: RegisteredFeature = { nav: false, order: 100, icon: "sparkles", title: manifest.id, ...manifest };
    list.push(m); byId.set(m.id, m);
    if (m.route) nav.register(m.id, m.route);
    list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return m;
  }

  /* Scripts in flight, not just scripts finished. Two lazy features share a UI
     module (ui/tiles.js serves both Discover and Library), and when both routes
     are loading at once the second feature used to start a fresh <script> tag
     before the first one had evaluated — the module then defined twice. The
     first caller's promise is shared until the file has run. */
  const loadingScripts = new Map<string, Promise<void>>();
  function loadScript(src: string): Promise<void> {
    /* A classic script may only evaluate once (XR.define throws on a second
       definition), and infra.datasources can have injected the same file for an
       alternate-format adapter before this route was opened. One shared record
       decides. */
    if (loadedScripts.has(src) || util.isScriptLoaded(src)) return Promise.resolve(undefined as void);
    const pending = loadingScripts.get(src);
    if (pending) return pending;
    const promise = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => { loadedScripts.add(src); util.markScriptLoaded(src); script.remove(); resolve(); };
      script.onerror = () => { script.remove(); reject(new Error(`Could not load ${src}`)); };
      document.head.appendChild(script);
    });
    loadingScripts.set(src, promise);
    const clear = (): void => { if (loadingScripts.get(src) === promise) loadingScripts.delete(src); };
    promise.then(clear, clear);
    return promise;
  }

  function loadStyle(href: string): Promise<void> {
    if (loadedStyles.has(href)) return Promise.resolve(undefined as void);
    if (styleLoads.has(href)) return styleLoads.get(href)!;
    const promise = new Promise<void>((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = () => { loadedStyles.add(href); resolve(undefined as void); };
      link.onerror = () => { link.remove(); reject(new Error(`Could not load ${href}`)); };
      document.head.appendChild(link);
    });
    styleLoads.set(href, promise);
    promise.then(() => styleLoads.delete(href), () => styleLoads.delete(href));
    return promise;
  }

  /** Load an optional feature's stylesheet and classic script(s), then register it. */
  function load(id: string): Promise<RegisteredFeature> {
    const feature = byId.get(id);
    if (!feature) return Promise.reject(new Error(`Unknown feature "${id}"`));
    if (!feature.lazy) return Promise.resolve(feature);
    if (loading.has(id)) return loading.get(id)!;

    const promise = (async () => {
      /* Styles and scripts of one chunk download in parallel with each other and with the
         other chunks. Awaiting them one by one made a 9-script chunk (Discover, since Watch
         moved its shared UI in) cost the sum of every script's latency instead of the slowest;
         classic scripts evaluate independently and the kernel resolves modules by name, so
         nothing here depends on their order. */
      await Promise.all([...(feature.styles || []).map(loadStyle), ...(feature.scripts || []).map(loadScript)]);
      const manifest = XR.resolve(`features.${id}`);
      const registered = register(manifest);
      try { registered.init?.(); } catch (err) { console.error(`[features] init ${id} failed`, err); }
      return registered;
    })();
    loading.set(id, promise);
    const clear = () => { if (loading.get(id) === promise) loading.delete(id); };
    promise.then(clear, clear);
    return promise;
  }

  /** The command palette uses this on demand so commands from unloaded features remain discoverable. */
  function loadAll(): Promise<Array<RegisteredFeature | null>> {
    return Promise.all(list.filter((feature) => feature.lazy).map((feature) =>
      load(feature.id).catch((err) => { console.error(`[features] load ${feature.id} failed`, err); return null; })));
  }

  /** Boot helper: resolve eager modules, then register lightweight nav descriptors for lazy ones. */
  function registerAll(): RegisteredFeature[] {
    for (const name of XR.names("features.").filter((n) => n.split(".").length === 2)) {
      try { const manifest = XR.resolve(name); if (manifest && manifest.id) register(manifest); }
      catch (err) { console.error(`[features] failed to load ${name}`, err); }
    }
    const lazyFeatures: Array<Partial<FeatureManifest> & { id: string }> = typeof window === "undefined" ? [] : (window.XREELS_MANIFEST?.lazyFeatures || []);
    for (const descriptor of lazyFeatures) {
      if (!byId.has(descriptor.id)) register({ ...descriptor, lazy: true });
    }
    return list.slice();
  }
  const get = (id: string): RegisteredFeature | null => byId.get(id) || null;
  const all = (): RegisteredFeature[] => list.slice();
  const navItems = (): RegisteredFeature[] => list.filter((m) => m.nav);
  function commands(): Array<{ id: string; title: string; hint?: string; run(): void; keys?: string; feature: string }> {
    const out: Array<{ id: string; title: string; hint?: string; run(): void; keys?: string; feature: string }> = [];
    for (const m of list) if (typeof m.commands === "function") { try { out.push(...(m.commands() || []).map((c) => ({ ...c, feature: m.id }))); } catch (err) { console.error(err); } }
    return util.uniq(out, (c) => c.id);
  }
  return { register, registerAll, get, all, navItems, commands, load, loadAll };
});
