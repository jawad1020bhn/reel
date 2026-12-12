/* shell.app — boot sequence and global wiring.
   Order matters: storage → prefs → theme → activity → lock → catalog data →
   features → layout → router → outlet. Each step reports to the splash. */
XR.define("shell.app", ["ui.dom", "ui.keys", "ui.toast", "ui.dialog", "ui.menu", "app.ports.storage", "app.ports.platform", "app.migrations", "app.diagnostics", "app.prefs", "app.activity", "app.unreachable", "app.lock", "app.importer", "app.catalog", "app.features", "app.nav", "app.startupIntent", "app.playback", "shell.theme", "shell.layout", "shell.outlet", "shell.lockGate", "shell.siteGate", "shell.availability", "shell.splash", "app.ports.offlineCache", "app.ports.installApp", "app.lazyIntent", "core.events", "core.domain.events"],
  function (dom: DomModule, keys: KeysModule, toast: ToastModule, dialog: DialogModule, menu: MenuModule, storage: StoragePort, platform: PlatformPort, migrations: MigrationsModule, diag: DiagnosticsModule, prefs: PrefsModule, activity: ActivityModule, unreachable: UnreachableModule, lock: LockModule, importer: ImporterModule, catalog: CatalogModule, features: FeaturesModule, nav: NavModule, startupIntent: StartupIntentModule, playback: PlaybackModule, theme: ThemeModule, layout: LayoutModule, outlet: OutletModule, lockGate: LockGateModule, siteGate: SiteGateModule, availability: AvailabilityShellModule, splash: SplashModule, offline: OfflineCachePort, install: InstallModule, lazyIntent: LazyIntentModule, events: { bus: EventBus }, EV: EventsModule) {
    "use strict";

    async function start(): Promise<void> {
      /* The site password comes first: a deployed build must not boot (or fetch
         the dataset) before the visitor is let in. No password configured → the
         promise resolves immediately and nothing changes for a local copy.
         The markup splash from index.html has to go first — it is above everything
         else on the page, so leaving it up would hide the passcode form entirely
         (the app then waits for a passcode nobody can type: a deadlock). */
      window.XREELS_READY = true;      // loaders stop showing their own "still opening" notice
      splash.clear();
      try { await siteGate.ensure(); } catch (err) { console.error("[app] site gate failed", err); }
      splash.show();
      try {
        diag.mark("boot:start");
        splash.set("Opening local storage…");
        await (storage as StoragePort & { ready?: Promise<void> }).ready?.catch?.(() => {});
        diag.mark("storage:ready");
        await migrations.run();
        diag.mark("migrations:done");
        await prefs.load();
        theme.start();
        splash.set("Loading your activity…");
        await activity.load();
        /* The media-availability verdicts must be here before the first query, or the feed
           briefly deals posts the user asked to keep out and then re-renders them away. */
        await unreachable.load();
        await lock.load();
        diag.mark("activity:ready");
        splash.set("Reading posts…");
        await importer.boot();
        diag.mark("catalog:ready");
        splash.set("Building the interface…");
        features.registerAll();
        for (const f of features.all()) { try { f.init?.(); } catch (err) { console.error(`[app] init ${f.id} failed`, err); } }
        layout.build();
        wireGlobals();
        keys.start(document);
        lockGate.start();
        availability.start();   // opening hours: warns, then re-locks when the window closes
        /* A launcher shortcut arrives as "./?view=watch" or "./?shuffle=1". The
           intent wins over the saved landing page — the user asked for that screen
           by long-pressing the icon — but only for a view the allowlist knows.
           The query is then consumed so a reload does not re-apply it. */
        const intent = startupIntent.parse(location.search);
        const landing = catalog.size ? (intent.path ? null : prefs.get("landing")) : "import";
        if (intent.path) nav.goPath(intent.path, { replace: true });
        else nav.start(landing || undefined);
        if (intent.shuffle) {
          try { history.replaceState(null, "", location.pathname + location.hash); } catch { /* file:// */ }
        }
        outlet.start(layout.outlet as HTMLElement);
        if (!catalog.size && nav.current?.name !== "import") nav.go("import", {}, {}, { replace: true });
        splash.hide();
        diag.mark("app:ready");
        document.documentElement.classList.add("app-ready");
        /* Warm the screens a thumb reaches first, one chunk at a time, when the phone
           is otherwise idle. Every one of them is lazy, so the first tap on Discover
           or Library used to pay for a network fetch and a skeleton. This changes
           *when* code loads, never what works: a missing chunk still loads on demand
           through the same features.load the route uses. After idle and in order, so
           it never competes with the paint that just happened. */
        prefetchRoutes(["discover", "library", "import"]);
        /* Only now, with the app on screen, may the service worker take over: registering
           earlier would put a worker install in front of the first paint. */
        try { offline.start({ enabled: prefs.get("offlineCache") !== false }); } catch (err) { console.warn("[app] offline cache unavailable", err); }
        /* Listen for the install prompt from boot, but never act on it: the user
           finds it in Settings. Capturing it early means the event is not missed
           (the browser fires it once, sometimes before the first route paints). */
        try { install.start(); } catch { /* no prompt support */ }
        /* Paint and boot timings, so "it feels slow" can be answered with numbers. */
        try {
          const marks = (performance.getEntriesByType?.("mark") || []).filter((m) => m.name.startsWith("xreels:"));
          const paint = performance.getEntriesByType?.("paint") || [];
          for (const m of marks) diag.mark(m.name.replace("xreels:", "") + " @" + Math.round(m.startTime) + "ms");
          for (const p of paint) diag.mark(`${p.name} @${Math.round(p.startTime)}ms`);
        } catch { /* diagnostics must never break boot */ }
      } catch (err) {
        console.error("[app] boot failed", err);
        splash.clear();
        splash.fail(err);
      }
    }

    function wireGlobals(): void {
      /* Keyboard insets: Chrome Android resizes the layout viewport, other engines
         overlay it. --kb-inset is 0 when nothing is covered, so bottom sheets can
         pad by it unconditionally. */
      const vv = window.visualViewport;
      if (vv) {
        const syncKeyboardInset = (): void => {
          const inset = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
          document.documentElement.style.setProperty("--kb-inset", inset + "px");
        };
        vv.addEventListener("resize", syncKeyboardInset, { passive: true });
        vv.addEventListener("scroll", syncKeyboardInset, { passive: true });
        syncKeyboardInset();
      }
      /* Pause when the page is hidden. Resume only when the same video was actually
         playing, we were away briefly, and the user is still in Watch. */
      let hiddenAt = 0;
      let resumeHandle: PlaybackHandle | null = null;
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          const active = playback.active;
          resumeHandle = active && active.video && !active.video.paused ? active : null;
          hiddenAt = Date.now();
          playback.pauseAll();
          return;
        }
        const handle = resumeHandle;
        resumeHandle = null;
        if (handle && handle.video?.isConnected && Date.now() - hiddenAt < 60000 && nav.current?.name === "watch") {
          handle.play();
        }
      });
      /* Viewer code is loaded only on first use. Queue the latest request until its
         listener and stylesheet are ready, then replay it once. */
      let viewerLoading = false, queuedViewer: EventPayloads["viewer:open"] | null = null;
      events.bus.on(EV.VIEWER_OPEN, (payload) => {
        const viewer = features.get("viewer");
        if (viewer && !viewer.lazy) return;
        queuedViewer = payload;
        if (viewerLoading) return;
        viewerLoading = true;
        features.load("viewer").then(() => {
          viewerLoading = false;
          const pending = queuedViewer; queuedViewer = null;
          if (pending) events.bus.emit(EV.VIEWER_OPEN, pending);
        }).catch((err) => {
          viewerLoading = false; queuedViewer = null;
          console.error("[app] viewer failed to load", err);
          toast.toast("Couldn't open the viewer: " + String((err as Error | undefined)?.message || err), "error");
        });
      });
      // drag & drop a JSON/JS export anywhere → Import screen handles it
      let dragDepth = 0;
      document.addEventListener("dragenter", (e: DragEvent) => { if (hasFiles(e)) { dragDepth++; document.documentElement.classList.add("is-dragging"); } });
      document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.documentElement.classList.remove("is-dragging"); } });
      document.addEventListener("dragover", (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); });
      document.addEventListener("drop", (e: DragEvent) => {
        dragDepth = 0; document.documentElement.classList.remove("is-dragging");
        if (!hasFiles(e)) return;
        e.preventDefault();
        const file = (e.dataTransfer as DataTransfer).files[0];
        if (file) { nav.go("import"); setTimeout(() => events.bus.emit(EV.DATASET_PROGRESS, { phase: "dropped", message: file.name, file }), 50); }
      });
      // global shortcuts
      const g = (combo: string, run: () => void, desc: string): void => { keys.bind("global", combo, run, { desc }); };
      for (const f of features.all()) if (f.nav && f.key) g("g " + f.key, () => { nav.go(f.id); }, `Go to ${f.title}`);
      g("/", () => layout.focusSearch(), "Focus search");
      /* features.palette is lazy: emitting at a listener that does not exist yet is a
         dead keystroke, so the intent loads it first and then re-emits. */
      g("mod+k", () => lazyIntent.open("palette", EV.PALETTE_OPEN, {}), "Command palette");
      g("m", () => playback.toggleMuted(), "Mute / unmute");
      g("shift+l", () => { if (lock.isEnabled()) lock.lock(); else toast.toast("Set a PIN in Settings → Privacy first"); }, "Lock");
      g("shift+b", () => prefs.set({ blur: !prefs.get("blur") }), "Toggle privacy blur");
      g("shift+?", () => events.bus.emit(EV.PALETTE_OPEN, { query: "?" }), "Show shortcuts");
      g("escape", () => { menu.close(); }, "");
      // playback hint when autoplay-with-sound was blocked
      let warned = false;
      /* playback does not publish userUnmuted today, so this stays false: kept verbatim
         rather than deleted, because the hook is the intended place for the hint. */
      events.bus.on(EV.PLAYBACK_CHANGED, ({ muted }) => { if (muted && !warned && (playback as PlaybackModule & { userUnmuted?: boolean }).userUnmuted) { warned = true; } });
      events.bus.on(EV.DATASET_ERROR, ({ error }) => toast.toast(String((error as unknown as Error | undefined)?.message || error), "error", { timeout: 6000 }));
    }
    /* One chunk per idle period, never in parallel with itself. requestIdleCallback is
       absent in Safari: a plain timeout is the same intent, just less polite. */
    const idleWhen = typeof requestIdleCallback === "function"
      ? (fn: () => void): number => requestIdleCallback(fn, { timeout: 2500 })
      : (fn: () => void): number => setTimeout(fn, 1200) as unknown as number;
    function prefetchRoutes(ids: string[]): void {
      const queue = ids.slice();
      const next = (): void => {
        const id = queue.shift();
        if (!id) return;
        features.load(id).catch(() => { /* a failed prefetch is not an error: the route will retry */ });
        idleWhen(next);
      };
      idleWhen(next);
    }

    const hasFiles = (e: DragEvent): boolean => !!(e.dataTransfer && [...e.dataTransfer.types || []].includes("Files"));

    return { start };
  });
