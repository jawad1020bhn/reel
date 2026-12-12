/* app.diagnostics — what the debug panel shows: boot timings (performance marks), a ring
   buffer of the last events on the bus, environment facts and a snapshot() for bug reports.
   Enable the event log with ?debug in the URL hash query or Settings → About → Debug. */
XR.define("app.diagnostics", ["core.events", "app.ports.storage", "app.ports.platform"], function (events: { bus: EventBus }, storage: StoragePort, platform: PlatformPort) {
  "use strict";
  const marks: Array<{ name: string; at: number }> = [];
  const t0 = (typeof performance !== "undefined" && performance.timeOrigin) ? 0 : Date.now();
  const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now() - t0);
  function mark(name: string): void {
    marks.push({ name, at: Math.round(now()) });
    try { performance.mark("xreels:" + name); } catch { /* unsupported */ }
  }
  /* event log — always on, cheap (ring of 200 names + tiny payload summaries) */
  const LOG_MAX = 200;
  const log: Array<{ at: number; name: string; info: string }> = [];
  const summarise = (p: unknown): string => {
    if (p == null) return "";
    if (typeof p !== "object") return String(p).slice(0, 60);
    const keys = Object.keys(p).slice(0, 6).map((k) => { const v = (p as Record<string, unknown>)[k]; return `${k}=${Array.isArray(v) ? `[${v.length}]` : typeof v === "object" && v ? "{…}" : String(v).slice(0, 24)}`; });
    return keys.join(" ");
  };
  events.bus.tap((name, payload) => { log.push({ at: Math.round(now()), name, info: summarise(payload) }); if (log.length > LOG_MAX) log.shift(); });

  /* Mark at an explicit time. Only for tests and for replaying marks that arrived before
     this module was alive (e.g. anything perf-marked in index.html). */
  function markAt(at: number, name: string): void { marks.push({ name, at: Math.round(at) }); }

  /* timingSummary only ever understood "<thing>:start"/"<thing>:end" pairs, and every mark
     in this app is "<phase>:<event>" — boot:start, storage:ready, catalog:ready. So it
     returned [] every time it was called, which is why this project has never had a boot
     number to argue about. Kept for the importer, whose marks do use the :start/:end form. */
  function timingSummary(): Array<{ name: string; durationMs: number }> {
    const open = new Map<string, number>(), out: Array<{ name: string; durationMs: number }> = [];
    for (const item of marks) {
      const match = item.name.match(/^(.*):(start|end)$/);
      if (!match) continue;
      if (match[2] === "start") open.set(match[1], item.at);
      else if (open.has(match[1])) {
        out.push({ name: match[1], durationMs: item.at - open.get(match[1])! });
        open.delete(match[1]);
      }
    }
    return out;
  }

  /* The boot budget, as the plan asked for it: manifest.js → shell.app → first cell painted.
     Every step is a mark the boot sequence already emits, in order, so the phases are just
     consecutive pairs. A missing final mark is reported as incomplete rather than silently
     measuring a shorter — and therefore faster-looking — boot. */
  const BOOT_STEPS = [
    "boot:start",         // shell.app is running: scripts are parsed, DOM is ready
    "storage:ready",
    "migrations:done",
    "activity:ready",
    "catalog:ready",      // the dataset is in memory
    "app:ready",          // first route mounted, splash gone
  ];
  const DEFAULT_BUDGET_MS = 1500;   // a phone on a slow 3G should still be usable by here
  function bootBudget({ budgetMs = DEFAULT_BUDGET_MS, navigation = null }: { budgetMs?: number; navigation?: NavigationTiming | null } = {}): BootBudget {
    const at = new Map<string, number>();
    for (const item of marks) if (!at.has(item.name)) at.set(item.name, item.at);   // first occurrence wins
    const seen: Array<{ name: string; at: number }> = [];
    for (const name of BOOT_STEPS) {
      const t = at.get(name);
      if (t === undefined) break;            // boot stops at the first mark it did not reach
      seen.push({ name, at: t });
    }
    const phases: Array<{ from: string; to: string; ms: number }> = [];
    for (let i = 1; i < seen.length; i++) {
      phases.push({ from: seen[i - 1].name, to: seen[i].name, ms: seen[i].at - seen[i - 1].at });
    }
    const complete = seen.length === BOOT_STEPS.length;
    const totalMs = seen.length > 1 ? seen[seen.length - 1].at - seen[0].at : 0;
    const slowest = phases.length ? phases.reduce((a, b) => (b.ms > a.ms ? b : a)) : null;
    const overByMs = Math.max(0, totalMs - budgetMs);
    /* Fetching the scripts is not our code, and folding it into the app number would hide
       the phases worth fixing. Report it beside the app cost and add them for the figure
       the user actually waits through. */
    const networkMs = navigation && Number.isFinite(navigation.fetchMs) ? navigation.fetchMs : null;
    return {
      budgetMs, complete, totalMs, phases, slowest,
      withinBudget: complete ? totalMs <= budgetMs : null,
      overByMs,
      networkMs,
      appMs: totalMs,
      toFirstScreenMs: networkMs === null ? totalMs : networkMs + totalMs,
      steps: seen,
    };
  }

  function env(): DiagnosticsEnv {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    return {
      version: (typeof window !== "undefined" && window.XREELS_MANIFEST?.version) || "?",
      protocol: typeof location !== "undefined" ? location.protocol : "?",
      storage: storage.kind,
      touch: platform.isTouch(), dpr: platform.dpr(), reducedMotion: platform.reducedMotion(),
      viewport: typeof innerWidth !== "undefined" ? `${innerWidth}×${innerHeight}` : "?",
      ua: ua.slice(0, 160),
      /* performance.memory is Chrome-only and not in lib.dom. */
      memory: (typeof performance !== "undefined" && (performance as any).memory) ? Math.round((performance as any).memory.usedJSHeapSize / 1048576) + " MB heap" : "n/a",
      hls: typeof window !== "undefined" && !!window.Hls,
      h264: (() => { try { return document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"') || "no"; } catch { return "?"; } })(),
    };
  }
  async function snapshot(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    let estimate = null; try { estimate = await storage.estimate(); } catch { /* n/a */ }
    return { when: new Date().toISOString(), env: env(), marks: marks.slice(), timings: timingSummary(), events: log.slice(-60), storageEstimate: estimate, ...extra };
  }
  /* The browser's own view of the same boot: fetch + parse for the scripts, and the two
     paint entries. Null where the API does not exist; never guessed. */
  function navigationTiming(): NavigationTiming | null {
    try {
      const nav = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
      const paints = (performance.getEntriesByType?.("paint") || []) as PerformanceEntry[];
      const firstPaint = paints.find((p) => p.name === "first-paint");
      const firstContentful = paints.find((p) => p.name === "first-contentful-paint");
      if (!nav && !paints.length) return null;
      const fetchMs = nav ? Math.round(nav.responseEnd) : null;
      return {
        fetchMs,
        scriptEvalMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.responseEnd) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventStart) : null,
        firstPaintMs: firstPaint ? Math.round(firstPaint.startTime) : null,
        firstContentfulPaintMs: firstContentful ? Math.round(firstContentful.startTime) : null,
        transferKB: nav && nav.transferSize ? Math.round(nav.transferSize / 1024) : null,
      };
    } catch { return null; }
  }
  /** Everything D1 asks for, in one call: the budget plus the environment it ran in. */
  function bootReport(opts: { budgetMs?: number } = {}): { budget: BootBudget; navigation: NavigationTiming | null; env: DiagnosticsEnv } {
    return { budget: bootBudget({ ...opts, navigation: navigationTiming() }), navigation: navigationTiming(), env: env() };
  }

  return { mark, markAt, marks: (): Array<{ name: string; at: number }> => marks.slice(), log: (): typeof log => log.slice(), env, snapshot, timingSummary, bootBudget, navigationTiming, bootReport };
});
