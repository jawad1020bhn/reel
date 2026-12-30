/* app.importer — how posts get into the catalog, and the registry of *libraries*.

   Sources (DataSourcePort implementations live in infra.datasources):
     auto   : data/posts.js (script tag) → data/x-posts.json (http only), together with
              its continuation files data/x-posts2.json, data/x-posts3.json … — one
              library, merged by post id (the most recent capture of a post wins)
     reddit : data/r-posts.json (http only). Read on every boot and merged into the
              catalog beside the active X library; never stored inside an X library.
     file   : a File dropped/picked by the user
     text   : JSON pasted by the user
     url    : a remote JSON (http contexts only)

   Libraries (datasets). `xreels.datasets.v1` = { active, items: [{id, key, label, count, adapter, fingerprint, at}] }.
     "auto"  is the implicit library for data/posts.js (cached under xreels.dataset.auto.v1).
     Every upload/paste can REPLACE the active imported library, MERGE into it, or become a NEW one.
     Switching libraries only changes which Post[] the catalog holds; activity is global (keyed by post id).

   What gets stored is always the *normalised* Post[] (small, vendor-free), keyed with a
   fingerprint so an unchanged data/posts.js costs no re-parsing. Large exports are indexed in
   chunks (and in a Worker when served over http) so the splash keeps animating. */
XR.define("app.importer", ["app.ports.storage", "app.ports.dataSources", "app.ports.platform", "core.adapters.registry", "core.util", "core.events", "core.domain.events", "app.catalog", "app.prefs", "app.diagnostics"],
  function (storage: StoragePort, sources: DataSourcesPort, platform: PlatformPort, registry: RegistryModule, util: UtilModule, events: { bus: EventBus }, EV: EventsModule, catalog: CatalogModule, prefs: PrefsModule, diag: DiagnosticsModule) {
    "use strict";
    const KEY_AUTO = "xreels.dataset.auto.v1";       // cache of the normalised data/posts.js
    const AUTO_NORMALIZER_VERSION = "xdash-media-v2"; // invalidate caches when X media mapping changes
    const KEY_INDEX = "xreels.datasets.v1";          // libraries index
    const KEY_REDDIT = "xreels.dataset.reddit.v1";   // cache of the normalised data/r-posts.json
    const keyFor = (id: string): string => `xreels.dataset.${id}.v1`;
    const deletedIds = new Set<string>();
    const withoutDeleted = (posts: Post[]): Post[] => posts.filter((p) => !deletedIds.has(String(p.id)));
    const WORKER_MIN = 3000;                         // posts; below this the main thread is fine
    const MAIN_THREAD_ADAPTERS = ["twe", "chrome-ext", "api-v2", "generic"];
    /** Reddit posts sit beside the X library. Only X posts are ever written into a library. */
    const isReddit = (p: Post): boolean => p.platform === "reddit";
    /** The active X library as loaded now (deleted posts removed, Reddit excluded). */
    const libraryPosts = (): Post[] => (catalog.all || []).filter((p) => !isReddit(p));
    let reddit: { posts: Post[]; status: RedditStatus } = { posts: [], status: { id: "reddit", label: "data/r-posts.json", count: 0, state: "unavailable" } };

    const progress = (phase: string, message: string, extra: Record<string, unknown> = {}): void => { events.bus.emit(EV.DATASET_PROGRESS, { phase, message, ...extra }); };
    const mark = (name: string): void => diag.mark(`importer:${name}`);

    function fingerprintOf(json: unknown): string {
      const text = typeof json === "string" ? json : JSON.stringify(json);
      return `${text.length}:${util.fnv1a(text.length > 4e6 ? text.slice(0, 2e6) + text.slice(-2e6) : text)}`;
    }

    /* ------------------------------------------------------------- index -- */
    /* Non-null from the first statement: `loadIndex()` is the only reader of storage, and
       the default is the empty index, so every caller can use `index` straight after
       awaiting it without a null check on a closure variable TypeScript cannot narrow. */
    let index: LibrariesIndex = { active: "auto", items: [] };
    let indexLoaded = false;
    async function loadIndex(): Promise<LibrariesIndex> {
      if (!indexLoaded) {
        index = (await storage.get(KEY_INDEX).catch(() => null)) || { active: "auto", items: [] };
        indexLoaded = true;
      }
      if (!Array.isArray(index.items)) index.items = [];
      if (!index.active) index.active = "auto";
      return index;
    }
    const saveIndex = (): Promise<unknown> => storage.set(KEY_INDEX, index).catch(() => {});
    /** All libraries, auto first. */
    async function libraries(): Promise<LibraryEntry[]> {
      await loadIndex();
      const live = catalog.source?.id === "auto" ? catalog.source : null;
      const auto = { id: "auto", label: live?.label || "data/posts.js", builtin: true, parts: live?.parts, count: live ? libraryPosts().length : (await storage.get(KEY_AUTO).catch(() => null))?.posts?.length || 0 };
      return [auto, ...index.items.map((d): LibraryEntry => ({ ...d, builtin: false }))];
    }
    const activeId = async (): Promise<string> => (await loadIndex()).active;

    /* ----------------------------------------------------------- analyse -- */
    async function normalizeInput(input: unknown): Promise<NormalizeOutcome> {
      const json = registry.parseInput(input);
      let detected = registry.detect(json);
      // Deleting the last post leaves a valid, intentionally empty library.
      const j = json as Record<string, unknown> | null | undefined;
      const rows = Array.isArray(json) ? json : j?.bookmarks ?? j?.posts ?? j?.tweets ?? j?.data ?? j?.items ?? j?.results ?? j?.list;
      if (!detected && Array.isArray(rows) && rows.length === 0) return { json, result: { posts: [], adapter: "empty", dropped: 0, textOnly: 0 }, detected: null };
      /* Only an unknown or generic result needs the lazy export adapters. An
         xreels/xdash/reddit library is read by an eager adapter, so booting must
         not fetch the four alternate-format scripts before first paint. */
      if ((!detected || detected.adapter.id === "generic") && sources.ensureAdapters) {
        await sources.ensureAdapters();
        detected = registry.detect(json);
      }
      if (!detected) throw new Error("Unrecognised format — see README.md §3 for the shapes saves understands.");
      const approx = Array.isArray(json) ? json.length : ((j?.bookmarks || j?.tweets || j?.posts || j?.data || []) as unknown[]).length || 0;
      let result = null;
      if (approx >= WORKER_MIN && !MAIN_THREAD_ADAPTERS.includes(detected.adapter.id) && !platform.isFile() && typeof Worker === "function" && XR.has("infra.workers")) {
        try { result = await XR.resolve("infra.workers").normalize(json, { keepTextOnly: true }, (done: number, total: number) => progress("index", `Indexing ${done}/${total}…`, { progress: done / total })); }
        catch (err) { console.warn("[importer] worker failed, falling back to main thread", err); }
      }
      if (!result) result = await registry.normalizeAsync(json, { keepTextOnly: true }, (done: number, total: number) => { if (total > 1500) progress("index", `Indexing ${done}/${total}…`, { progress: done / total }); });
      return { json, result, detected };
    }

    /**
     * Parse + normalise without touching the catalog (used for previews). Includes a diff
     * against the current library so the Import page can say what is new / gone / changed.
     */
    async function analyze(input: unknown, { label = "import" }: { label?: string } = {}): Promise<ImportAnalysis> {
      const { json, result } = await normalizeInput(input);
      const withMedia = result.posts.filter((p) => p.media.length).length;
      const videos = result.posts.filter((p) => p.media.some((m) => m.kind !== "photo")).length;
      return { ...result, label, fingerprint: fingerprintOf(json), withMedia, videos, creators: new Set(result.posts.map((p) => p.author.username)).size, diff: diffAgainstCatalog(result.posts) };
    }
    /** {added, missing, changed, same, missingIds, addedIds} relative to what is loaded now. */
    function diffAgainstCatalog(posts: Post[]): CatalogDiff {
      const current = libraryPosts();
      const currentIds = new Set(current.map((p) => p.id));
      const incoming = new Map(posts.map((p) => [p.id, p]));
      const addedIds = [], missingIds = [], changedIds = [];
      let same = 0;
      for (const p of posts) if (!currentIds.has(p.id)) addedIds.push(p.id);
      for (const p of current) {
        const q = incoming.get(p.id);
        if (!q) { missingIds.push(p.id); continue; }
        if (q.text !== p.text || q.media.length !== p.media.length || (q.metrics.likes || 0) !== (p.metrics.likes || 0)) changedIds.push(p.id); else same++;
      }
      return { added: addedIds.length, missing: missingIds.length, changed: changedIds.length, same, addedIds, missingIds, changedIds, empty: current.length === 0 };
    }

    /** Loads the active library together with the Reddit posts. Reddit is always merged in,
        so switching or re-importing the X library never hides the Reddit saves. */
    async function activate(posts: Post[], source: DatasetSource): Promise<DatasetSource | null> {
      /* "Keep text-only posts" governs the X library only. Reddit saves without media were
         already left out by loadReddit. */
      const xPosts = withoutDeleted(posts);
      const xKept = prefs.get("keepTextOnly") ? xPosts : xPosts.filter((p) => p.media.length);
      const list = xKept.concat(withoutDeleted(reddit.posts));
      progress("index", "Building your library index…");
      mark("catalog-index:start");
      await catalog.load(list, { ...source, reddit: reddit.status } as DatasetSource);
      mark("catalog-index:end");
      return catalog.source;
    }

    /* ------------------------------------------------------------ reddit -- */
    /** Reads data/r-posts.json. Never throws: a broken Reddit file must not stop the X library
        from opening. Its state is kept for Settings to explain. */
    async function loadReddit(): Promise<void> {
      const src = sources.get("reddit");
      const label = src?.label || "data/r-posts.json";
      const status = (state: RedditState, extra: Partial<RedditStatus> = {}): RedditStatus => ({ id: "reddit", label, count: 0, state, ...extra });
      if (!src?.available()) { reddit = { posts: [], status: status("unavailable") }; return; }
      try {
        const res = await src.load();
        if (!res) {
          reddit = { posts: [], status: status("missing") };
          await storage.remove(KEY_REDDIT).catch(() => {});
          return;
        }
        // The prefix is the adapter version: a change to how posts are normalised must
        // invalidate the cache. "v6" = Reddit videos carry captured CMAF files + an audio
        // track; "v5" caches would keep the HLS-first posts without the file ladder.
        const fp = "v6:" + fingerprintOf(res.text);
        const cached = await storage.get(KEY_REDDIT).catch(() => null);
        if (cached && cached.fingerprint === fp && Array.isArray(cached.posts)) {
          reddit = { posts: cached.posts, status: status("ready", { count: cached.posts.length, fingerprint: fp, cached: true }) };
          return;
        }
        progress("index", "Indexing Reddit posts…");
        const { result } = await normalizeInput(res.text);
        if (result.adapter !== "reddit") throw new Error(`${label} is not a Reddit export (found the ${result.adapter} format). Put the saved-posts file there instead.`);
        // Reddit saves without media are left out: the library shows only saves with a picture.
        const shown = result.posts.filter((p) => p.media.length);
        await storage.set(KEY_REDDIT, { fingerprint: fp, posts: shown, adapter: result.adapter, at: Date.now() }).catch(() => {});
        reddit = { posts: shown, status: status("ready", { count: shown.length, fingerprint: fp, cached: false }) };
      } catch (err) {
        console.warn("[importer] Reddit posts were not loaded", err);
        reddit = { posts: [], status: status("error", { error: (err as Error).message || String(err) }) };
      }
    }

    /* --------------------------------------------------------- auto path -- */
    /** Union of several normalised exports of the same library, by post id. A post found in
        more than one file keeps its most complete capture: a re-export that failed to pull the
        tweet body or media URLs must not clobber an earlier capture that did fetch them, or a
        newer-but-empty file would silently blank posts the library already had. Equal completeness
        still falls back to the newer capture (later file on ties), so a good re-export still refreshes
        metrics without duplicating the post. Pure. */
    function captureRank(p: Post): number {
      return (p.media && p.media.length ? 2 : 0) + (p.text && String(p.text).trim() ? 1 : 0);
    }
    /** True when `a` should win over `b` for the same post id. More complete wins; equal
        completeness falls back to newer capture, then later file (the previous behaviour). */
    function captureWins(a: Post, b: Post, aFile: number, bFile: number): boolean {
      const ra = captureRank(a), rb = captureRank(b);
      if (ra !== rb) return ra > rb;
      const ta = Number(a.savedAt) || 0, tb = Number(b.savedAt) || 0;
      if (ta !== tb) return ta > tb;
      return aFile >= bFile;
    }
    function mergeParts(lists: Post[][]): Post[] {
      const byId = new Map<string, { post: Post; file: number }>();
      lists.forEach((posts, fileIndex) => {
        for (const p of posts || []) {
          const prev = byId.get(p.id);
          if (!prev || captureWins(p, prev.post, fileIndex, prev.file)) byId.set(p.id, { post: p, file: fileIndex });
        }
      });
      return [...byId.values()].map((e) => e.post);
    }
    /** data/posts.js, or data/x-posts.json with its continuation files (data/x-posts2.json …)
        — one library whichever way it arrives. The cache key spans every part, so adding a
        continuation file later re-indexes exactly once. */
    async function loadAuto(): Promise<LoadedLibrary | null> {
      const auto = sources.get("auto");
      if (!auto?.available()) return null;
      progress("read", "Reading data/posts.js…");
      mark("auto-read:start");
      const res = await auto.load();          // throws with a precise message on a syntax error
      mark("auto-read:end");
      if (!res) return null;
      const parts = Array.isArray(res.parts) && res.parts.length ? res.parts : [res];
      mark("fingerprint:start");
      const fp = `${AUTO_NORMALIZER_VERSION}:` + parts.map((part) => fingerprintOf(part.json ?? part.text)).join("+");
      mark("fingerprint:end");
      mark("auto-cache-read:start");
      const cached = await storage.get(KEY_AUTO).catch(() => null);
      mark("auto-cache-read:end");
      if (cached && cached.fingerprint === fp && Array.isArray(cached.posts) && cached.posts.length) {
        mark("normalize:cache-hit");
        return { posts: cached.posts, source: { id: "auto", label: res.label, fingerprint: fp, adapter: cached.adapter, cached: true, parts: cached.parts || [{ label: res.label, count: cached.posts.length }] } };
      }
      progress("index", parts.length > 1 ? `Indexing posts (${parts.length} files)…` : "Indexing posts…");
      mark("normalize:start");
      const lists: Post[][] = [], summary: LibraryPartSummary[] = [];
      let adapter = "";
      for (const [i, part] of parts.entries()) {
        const label = part.label || res.label;
        try {
          const { result } = await normalizeInput(part.json ?? part.text);
          lists.push(result.posts);
          summary.push({ label, count: result.posts.length, adapter: result.adapter });
          adapter = adapter || result.adapter;
        } catch (err) {
          if (i === 0) throw err;                 // the main file must be readable
          // A broken continuation file must not take the whole library down with it.
          console.warn(`[saves] ${label} skipped: ${(err as Error).message}`);
          summary.push({ label, count: 0, error: (err as Error).message });
        }
      }
      const posts = parts.length > 1 ? mergeParts(lists) : lists[0];
      mark("normalize:end");
      mark("auto-cache-write:start");
      await storage.set(KEY_AUTO, { fingerprint: fp, posts, adapter, parts: summary, at: Date.now() }).catch(() => {});
      mark("auto-cache-write:end");
      return { posts, source: { id: "auto", label: res.label, fingerprint: fp, adapter, cached: false, parts: summary } };
    }
    async function loadLibrary(id: string): Promise<LoadedLibrary | null> {
      await loadIndex();
      const meta = index.items.find((d) => d.id === id);
      if (!meta) return null;
      mark("library-cache-read:start");
      const stored = await storage.get(meta.key || keyFor(id)).catch(() => null);
      mark("library-cache-read:end");
      if (!stored || !Array.isArray(stored.posts)) return null;
      return { posts: stored.posts, source: { id, label: meta.label, fingerprint: stored.fingerprint || "", adapter: stored.adapter, at: stored.at, library: meta } };
    }

    /** Called once at boot (and after switching libraries). Resolves with the catalog source. */
    async function boot(): Promise<DatasetSource | null> {
      mark("boot:start");
      mark("dataset-index-read:start");
      await loadIndex();
      mark("dataset-index-read:end");
      try { await refreshDeletions(); }
      catch (err) {
        events.bus.emit(EV.DATASET_ERROR, { error: err });
        return activate([], { id: "none", label: "No data", error: (err as Error).message });
      }
      await loadReddit();
      const steps: Array<() => Promise<LoadedLibrary | null>> = index.active && index.active !== "auto" ? [() => loadLibrary(index.active), loadAuto] : [loadAuto];
      let lastError: Error | null = null;
      for (const step of steps) {
        try {
          const found = await step();
          if (found) {
            const source = await activate(found.posts, found.source);
            mark("boot:end");
            return source;
          }
        } catch (err) {
          console.error("[importer] source failed", err);
          lastError = err as Error;
          events.bus.emit(EV.DATASET_ERROR, { error: err });
        }
      }
      /* nothing usable: fall back to the first stored library, if any */
      for (const d of index.items) {
        try {
          const found = await loadLibrary(d.id);
          if (found) {
            index.active = d.id;
            await saveIndex();
            const source = await activate(found.posts, found.source);
            mark("boot:end");
            return source;
          }
        } catch { /* next */ }
      }
      /* No X library, but Reddit posts exist: show them as the source instead of "No data". */
      const error = lastError ? String(lastError.message || lastError) : "";
      const source = await activate([], reddit.posts.length
        ? { id: "reddit", label: reddit.status.label, error }
        : { id: "none", label: "No data", error });
      mark("boot:end");
      return source;
    }

    /* --------------------------------------------------------- user path -- */
    /**
     * Commit a previously analysed import.
     * @param {Awaited<ReturnType<analyze>>} an
     * @param {{mode?: "replace"|"merge"|"new", merge?: boolean, name?: string}} opts
     *   replace → overwrite the active imported library (or create "imported" when the active one is data/posts.js)
     *   merge   → union by post id with the current catalog
     *   new     → create a separate library and switch to it
     */
    async function commit(an: ImportAnalysis, opts: CommitOptions = {}): Promise<DatasetSource | null> {
      await loadIndex();
      const mode = opts.mode || (opts.merge ? "merge" : "replace");
      await refreshDeletions();
      let posts = withoutDeleted(an.posts);
      if (mode === "merge" && libraryPosts().length) {
        const seen = new Set(posts.map((p) => p.id));
        posts = [...posts, ...withoutDeleted(libraryPosts()).filter((p) => !seen.has(p.id))];
      }
      let id = index.active && index.active !== "auto" ? index.active : "imported";
      if (mode === "new") id = "lib-" + util.uid();
      let meta = index.items.find((d) => d.id === id);
      const label = opts.name || (mode === "merge" && meta?.label ? meta.label : an.label);
      if (!meta) { meta = { id, key: keyFor(id), label, count: 0, adapter: an.adapter, fingerprint: an.fingerprint, at: Date.now() }; index.items.push(meta); }
      Object.assign(meta, { label, count: posts.length, adapter: an.adapter, fingerprint: an.fingerprint, at: Date.now() });
      await storage.set(meta.key || keyFor(id), { fingerprint: an.fingerprint, posts, adapter: an.adapter, label, at: Date.now() });
      index.active = id;
      await saveIndex();
      return activate(posts, { id, label, fingerprint: an.fingerprint, adapter: an.adapter, at: Date.now(), library: meta });
    }
    async function importFile(file: File): Promise<ImportAnalysis> { const src = sources.get("file"); if (!src) throw new Error("No file source is available."); const res = await src.load(file); if (!res) throw new Error("The file could not be read."); return analyze(res.text, { label: res.label }); }
    async function importText(text: string, label: string = "Pasted JSON"): Promise<ImportAnalysis> { return analyze(text, { label }); }
    async function importUrl(url: string): Promise<ImportAnalysis> { const src = sources.get("url"); if (!src?.available()) throw new Error("URL import needs the app to be served over http(s)."); const res = await src.load(url); if (!res) throw new Error(`Could not read ${url}.`); return analyze(res.json ?? res.text, { label: res.label }); }

    /* ------------------------------------------------------- libraries -- */
    async function switchTo(id: string): Promise<DatasetSource | null> {
      await loadIndex();
      if (id !== "auto" && !index.items.some((d) => d.id === id)) throw new Error("Unknown library " + id);
      index.active = id; await saveIndex();
      sources.clearGlobals?.();
      return boot();
    }
    async function renameLibrary(id: string, name: string): Promise<void> { await loadIndex(); const d = index.items.find((x) => x.id === id); if (d) { d.label = String(name || d.label).slice(0, 80); await saveIndex(); if (catalog.source?.id === id) catalog.source.label = d.label; } }
    async function removeLibrary(id: string): Promise<DatasetSource | null | void> {
      await loadIndex();
      const d = index.items.find((x) => x.id === id);
      if (!d) return;
      await storage.remove(d.key || keyFor(id)).catch(() => {});
      index.items = index.items.filter((x) => x.id !== id);
      if (index.active === id) index.active = "auto";
      await saveIndex();
      if (catalog.source?.id === id || index.active === "auto") return boot();
    }
    /** Back-compat name used by Settings: removes the active imported library. */
    async function forgetImported(): Promise<DatasetSource | null | void> { const id = (await loadIndex()).active; if (id && id !== "auto") return removeLibrary(id); return boot(); }
    /** "Re-read file": drop every cached dataset (auto + Reddit) so the next boot re-reads
        and re-normalises the files, even when their contents have not changed. */
    async function clearCache(): Promise<void> { await storage.remove(KEY_AUTO).catch(() => {}); await storage.remove(KEY_REDDIT).catch(() => {}); }
    /** Re-read from disk: bypass the HTTP cache for this one boot, then restore normal caching. */
    async function reload(): Promise<DatasetSource | null> {
      await clearCache();
      sources.clearGlobals?.();
      sources.setRevalidate?.(true);
      try { return await boot(); } finally { sources.setRevalidate?.(false); }
    }

    /** Refresh once before loading any source (including imported caches). */
    async function refreshDeletions(): Promise<boolean> {
      const state = await sources.deletionState?.();
      for (const id of state?.deletedIds || []) deletedIds.add(id);
      return !!state?.enabled;
    }
    async function deletionReady(): Promise<void> {
      if (!await refreshDeletions()) throw new Error("Permanent deletion needs server setup. Open the hosted app after configuring it as described in README.md §6.");
    }
    let deleting = false;
    async function deletePost(id: string, password: string): Promise<void> {
      if (reddit.posts.some((p) => p.id === String(id))) throw new Error("Reddit posts are not in the shared X data file, so they can't be deleted here. Hide them instead.");
      if (deleting) throw new Error("Another deletion is in progress. Please wait.");
      deleting = true;
      try {
        const result = await sources.deletePost(String(id), password);
        // Only apply locally AFTER the server confirms the durable Git commit.
        for (const deleted of result.deletedIds) deletedIds.add(deleted);
        const posts = withoutDeleted(catalog.all), source = { ...catalog.source };
        await catalog.load(posts, source);
        events.bus.emit(EV.POST_DELETED, { id: String(id) });
        // Purge cached copies too. Even if storage fails, the shared ledger
        // filters them on every subsequent boot, library switch and import.
        try {
          const keys = ((await storage.keys?.()) || []).filter((key) => /^xreels\.dataset\..+\.v1$/.test(key));
          for (const key of keys) {
            const cached = await storage.get(key);
            if (Array.isArray(cached?.posts)) await storage.set(key, { ...cached, posts: withoutDeleted(cached.posts) });
          }
          await loadIndex();
          for (const item of index.items) {
            const cached = await storage.get(item.key || keyFor(item.id));
            if (Array.isArray(cached?.posts)) item.count = cached.posts.length;
          }
          await saveIndex();
        } catch (err) { console.warn("[importer] deleted post cache cleanup failed", err); }
      } finally { deleting = false; }
    }

    /** Export helpers (the normalised shape, re-importable). */
    function exportPosts(posts: Post[], { asScript = false }: { asScript?: boolean } = {}): string {
      const payload = { export_version: "saves-1", exported_at: new Date().toISOString(), count: posts.length, posts };
      const json = JSON.stringify(payload, null, 1);
      return asScript ? `window.XREELS_DATA =\n${json}\n;\n` : json;
    }

    return {
      boot, analyze, commit, importFile, importText, importUrl, diffAgainstCatalog,
      libraries, activeId, switchTo, renameLibrary, removeLibrary, forgetImported, clearCache, reload,
      deletionReady, deletePost, exportPosts, fingerprintOf, mergeParts, KEY_AUTO, KEY_INDEX, KEY_REDDIT, keyFor,
      libraryPosts, redditStatus: (): RedditStatus => reddit.status,
    };
  });
