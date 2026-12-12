/* app.unreachable — one place that remembers which posts' media no longer loads.

   The feed needs this answer on every query (it decides what stays out of the main
   content), and a page needs it on demand. Both read from here, so they can never
   disagree. Two pieces of state:

     · reachable — the last scan's verdict per post id. Only posts that were actually
       probed appear; a post the scan never looked at has no verdict and is therefore
       never hidden (absence of evidence is not evidence).
     · filter    — the user's switch. It is a preference, because "keep the dead ones out
       of my feed" is a choice about their library, not a transient view state.

   The verdicts live in the storage port (not app.activity) because they are about the
   SOURCE, not about the user's behaviour: clearing "unavailable" marks in Settings is a
   different intention from a scan that found a 404, and one should not silently undo the
   other. A scan is cancellable and reports through DATASET_PROGRESS with phase
   "unreachable", the same channel the old health check used, so any screen can show it. */
/* Deliberately NOT dependent on app.catalog: the catalog depends on this module (every
   query asks it which posts to leave out), so a dependency back would be a cycle. The two
   places that need the post list take it as an argument instead. */
XR.define("app.unreachable", ["app.ports.storage", "app.prefs", "core.unreachable.policy", "core.unreachable.scan", "core.events", "core.domain.events"],
  function (storage: StoragePort, prefs: PrefsModule, policy: UnreachablePolicyModule, scan: UnreachableScanModule, events: { bus: EventBus }, EV: EventsModule) {
    "use strict";
    const KEY = "xreels.unreachable.v1";

    /* id → true|false. Only ids that were probed. */
    let reachable: ReachableMap = {};
    let lastScan = 0;
    let loaded = false;
    let loading: Promise<{ reachable: ReachableMap; lastScan: number }> | null = null;
    let running: { promise: Promise<ScanReport>; cancel(): void } | null = null;

    const on = (): boolean => prefs.get("hideUnreachable") !== false;

    async function load(): Promise<{ reachable: ReachableMap; lastScan: number }> {
      if (loading) return loading;
      loading = (async () => {
        try {
          const stored = await storage.get(KEY);
          if (stored && typeof stored === "object") {
            if (stored.reachable && typeof stored.reachable === "object") reachable = { ...stored.reachable };
            lastScan = Number(stored.at) || 0;
          }
        } catch (err) { console.warn("[unreachable] load failed", err); }
        loaded = true;
        /* The filter can only be applied once the verdicts are here, or the first paint
           after a reload would briefly show posts that are about to be filtered. */
        events.bus.emit(EV.UNREACHABLE_CHANGED, { filtered: on(), lastScan });
        return { reachable, lastScan };
      })();
      return loading;
    }

    function persist(): void {
      storage.set(KEY, { reachable, at: lastScan }).catch(() => {});
    }

    /** The filter's state object, in the shape app.unreachable.policy expects. */
    function state(): UnreachableFilterState { return { filterOn: on(), reachable: loaded ? reachable : null }; }

    /** True when this post should stay out of the main content right now. */
    function isExcluded(id: string): boolean { return policy.isExcluded(state(), id); }

    /** The predicate every query and feed uses. Cheap: one object read per post. */
    function excluder(): (p: Post) => boolean { return policy.excluder(state()); }

    /** Ids the last scan called unreachable, worst first. */
    function unreachableIds(): string[] {
      return policy.summarise(
        Object.keys(reachable).filter((id) => reachable[id] === false).map((id) => ({ id, reason: "missing", at: lastScan })),
      ).map((r) => r.id);
    }

    const counts = (posts: Post[] = []): UnreachableCounts => ({
      total: policy.scannable(posts).length,
      unreachable: Object.values(reachable).filter((v) => v === false).length,
      timeouts: Object.values(reachable).filter((v) => v === null).length,
      lastScan,
      scanned: Object.keys(reachable).length,
    });

    /** Scan every source. Cancellable; a second call while one is running returns the first.
        `posts` is the library to scan: passing nothing scans nothing, which is better than
        silently scanning a different library than the page shows. */
    function run(opts: { posts?: Post[]; onProgress?: (done: number, total: number, dead: number) => void } = {}): Promise<ScanReport> {
      if (running) return running.promise;
      const list = policy.scannable(opts.posts || []);
      const signal = { cancelled: false };
      const report = (done: number, total: number, dead: number): void => {
        events.bus.emit(EV.DATASET_PROGRESS, {
          phase: "unreachable",
          message: `Checked ${done}/${total} · ${dead} unreachable`,
          progress: total ? done / total : 1,
        });
      };
      const promise = scan.scan(list, {
        concurrency: 6,
        signal,
        onProgress: (done, total, dead) => { opts.onProgress?.(done, total, dead); if (done % 5 === 0 || done === total) report(done, total, dead); },
      }).then((res) => {
        const cutShort = res.cancelled || signal.cancelled;
        const next = { ...reachable };
        for (const r of res.results) {
          /* Merge, do not overwrite. The same rule policy.summarise states for one scan
             applies across scans: a proven 404 is not undone by a later timeout, or a
             re-scan would quietly let a dead post back into the feed on zero evidence.
             Only a positive answer may change a stored verdict, and only in a direction
             that is itself evidence. */
          if (r.reachable === null) next[r.id] = (next[r.id] === false ? false : null);
          else next[r.id] = r.reachable;
        }
        reachable = next;
        loaded = true;
        /* A cancelled scan is not a finished one: it covered part of the library, so the
           headline must not date-stamp it as complete. Verdicts it did establish are
           real and are kept above. */
        if (!cutShort) lastScan = Date.now();
        persist();
        running = null;
        events.bus.emit(EV.UNREACHABLE_CHANGED, { filtered: on(), lastScan });
        events.bus.emit(EV.DATASET_CHANGED, { reason: "unreachable-scan" });
        events.bus.emit(EV.DATASET_PROGRESS, { phase: "unreachable-done", message: `${res.results.filter((r) => r.reachable === false).length} unreachable of ${res.checked}`, progress: 1 });
        return { checked: res.checked, cancelled: res.cancelled || signal.cancelled, results: res.results, ...counts(opts.posts || []) };
      }).catch((err) => {
        running = null;
        console.warn("[unreachable] scan failed", err);
        throw err;
      });
      running = { promise, cancel: () => { signal.cancelled = true; } };
      return promise;
    }

    const cancel = (): void => running?.cancel();
    const isRunning = (): boolean => !!running;

    /** The user's switch. Turning it off restores everything; nothing was deleted. */
    function setFilter(onOff: boolean): void {
      prefs.set({ hideUnreachable: !!onOff });
      events.bus.emit(EV.UNREACHABLE_CHANGED, { filtered: !!onOff, lastScan });
      events.bus.emit(EV.DATASET_CHANGED, { reason: "unreachable-filter" });
    }

    /** One post loads again: drop its verdict. The smallest useful undo, and the one the
        Unreachable page offers per row — a single post should not need a whole re-scan. */
    function forget(id: string): void {
      if (!(id in reachable)) return;
      const next = { ...reachable };
      delete next[id];
      reachable = next;
      persist();
      events.bus.emit(EV.UNREACHABLE_CHANGED, { filtered: on(), lastScan });
      events.bus.emit(EV.DATASET_CHANGED, { reason: "unreachable-forget" });
    }

    /** Forget every verdict: the feeds go back to showing everything. */
    function clear(): void {
      reachable = {}; lastScan = 0; persist();
      events.bus.emit(EV.UNREACHABLE_CHANGED, { filtered: on(), lastScan: 0 });
      events.bus.emit(EV.DATASET_CHANGED, { reason: "unreachable-clear" });
    }

    return {
      load, isExcluded, excluder, unreachableIds, counts, run, cancel, isRunning,
      setFilter, forget, clear, state, on,
      get lastScan(): number { return lastScan; },
      get loaded(): boolean { return loaded; },
    };
  });
