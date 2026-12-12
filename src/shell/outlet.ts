/* shell.outlet — mounts/unmounts features in response to route changes, keeps
   per-route scroll positions, animates the swap and updates the document title.

   Motion: when the browser supports the View Transitions API we let it snapshot the
   page area and cross-fade old → new while the new DOM is already mounted (so the
   route is interactive the moment the animation starts). Without it the feature's
   own `page-in` entrance still runs. Reduced-motion users get a hard cut either way. */
XR.define("shell.outlet", ["ui.dom", "ui.widgets", "ui.imageload", "app.features", "app.nav", "app.playback", "shell.theme", "core.events", "core.domain.events"],
  function (dom: DomModule, W: WidgetsModule, imageload: ImageLoadModule, features: FeaturesModule, nav: NavModule, playback: PlaybackModule, theme: ThemeModule, events: { bus: EventBus }, EV: EventsModule) {
    "use strict";
    /* start() assigns it before any other entry point runs; the null starts keep the
       original shape (a route event can only arrive after start). */
    let host = null as unknown as HTMLElement;
    let current: RegisteredFeature | null = null;
    let currentKey = "", currentPageKey = "", booted = false, routeLoadSeq = 0;
    let wanted: Route | null = null; /* the most recent route the shell was asked to show */
    const scrollMemo = new Map<string, number>();
    const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    let vtRunning: ViewTransition | null = null, vtSeq = 0;
    let loadingTimer: ReturnType<typeof setTimeout> | null = null;
    /* How long the previous page may hold the screen before a skeleton replaces it.
       Long enough that a warm chunk never flashes one; short enough that a cold one
       is not mistaken for a frozen app. */
    const SKELETON_AFTER = 400;

    const pageKeyOf = (route: Route): string => route.name + JSON.stringify(route.params);
    const keyOf = (route: Route): string => pageKeyOf(route) + JSON.stringify(Object.entries(route.query || {}).sort(([a], [b]) => a.localeCompare(b)));
    const reduced = (): boolean => (mq && mq.matches) || document.documentElement.dataset.motion === "reduce";
    const canTransition = (): boolean =>
      booted &&
      typeof document.startViewTransition === "function" &&
      document.visibilityState === "visible" &&
      !reduced();

    function unmountCurrent(): void {
      if (current) {
        try { current.unmount?.(); } catch (err) { console.error(`[outlet] unmount ${current.id} failed`, err); }
        current = null;
      }
      dom.clear(host);
      host.scrollTop = 0;
    }

    function showLazyLoading(feature: RegisteredFeature): void {
      if (current) scrollMemo.set(currentKey, host.scrollTop);
      playback.pauseAll();
      unmountCurrent();
      dom.clear(host);
      host.dataset.feature = feature.id;
      host.setAttribute("aria-busy", "true");
      host.appendChild(dom.h("div.feature-loading", { role: "status", "aria-label": "Loading page…" },
        dom.h("span.sr-only", "Loading page…"),
        dom.h("div.feature-loading-heading.sk", { "aria-hidden": "true" }),
        dom.h("div.feature-loading-grid", { "aria-hidden": "true" },
          ...Array.from({ length: 8 }, () => dom.h("div.feature-loading-card.sk")))));
      host.scrollTop = 0;
      theme.setTitle(XR.resolve("core.i18n").t(feature.title));
    }

    function showLazyError(route: Route, feature: RegisteredFeature, seq: number, initial: boolean, error: unknown): void {
      if (seq !== routeLoadSeq || route !== wanted) return;
      showLazyLoading(feature);
      host.removeAttribute("aria-busy");
      dom.replace(host, W.empty({
        icon: "alert", title: `Couldn't load ${feature.title}`,
        text: String((error as Error | undefined)?.message || error),
        action: { label: "Retry", run: () => mount(route, initial) },
      }));
      theme.setTitle(XR.resolve("core.i18n").t(feature.title));
    }

    /** Mount a route. Everything here runs inside the transition callback, so it must
        stay synchronous: the new page has to exist before the snapshot is taken. */
    function apply(route: Route): void {
      wanted = route;
      host.removeAttribute("aria-busy");
      const f = features.get(route.name);
      const key = keyOf(route);
      if (current) scrollMemo.set(currentKey, host.scrollTop);
      playback.pauseAll();
      unmountCurrent();
      // Capture the old scroll before changing chrome geometry. Hiding the dock
      // first can clamp a near-bottom Library position by its 84px reserve.
      theme.setLayout?.(f);

      if (!f || !f.mount) {
        host.dataset.feature = "notfound";
        host.appendChild(W.empty({
          icon: "compass",
          title: "Nothing here",
          text: `No screen answers to “${route.path}”.`,
          action: { label: "Go to Discover", run: () => nav.go("discover") },
        }));
        theme.setTitle("");
      } else {
        current = f; currentKey = key; currentPageKey = pageKeyOf(route);
        host.dataset.feature = f.id;
        try { f.mount(host, route); }
        catch (err) {
          console.error(`[outlet] mount ${f.id} failed`, err);
          dom.replace(host, W.empty({ icon: "alert", title: `${f.title} crashed`, text: String((err as Error | undefined)?.message || err), action: { label: "Reload", run: () => location.reload() } }));
        }
        theme.setTitle(typeof f.pageTitle === "function" ? f.pageTitle(route) : XR.resolve("core.i18n").t(f.title));
      }

      /* restore scroll synchronously: the View Transition snapshot is taken after this
         callback returns, so a rAF here would photograph the page at the top. */
      const y = scrollMemo.get(key);
      if (y) {
        host.scrollTop = y;
        /* a second pass once the browser has laid the page out; skipped while a
           View Transition is mid-flight to keep the snapshot stable */
        requestAnimationFrame(() => { if (route === wanted && !vtRunning && Math.abs(host.scrollTop - y) > 2) host.scrollTop = y; });
      }
      imageload.sweep(host);
    }

    /** If the newest transition was skipped before its update callback ran, the DOM
        can still be showing the previous screen. Make sure the route in the URL wins. */
    function catchUp(): void {
      if (!wanted) return;
      const f = features.get(wanted.name);
      if (f?.lazy) return;
      if (current && f && current.id === f.id && keyOf(wanted) === currentKey) return;
      apply(wanted);
    }

    function transitionTo(route: Route): void {
      /* on <html> before startViewTransition: the snapshot captures the DOM right then.
         Both ends primary (order < 100, the dock's own cut) = lateral tab move. */
      const primary = (id: string): boolean => (features.get(id)?.order ?? 999) < 100;
      document.documentElement.dataset.navDir = nav.direction?.() < 0 ? "back" : "forward";
      document.documentElement.dataset.navKind =
        (current && current.id !== route.name && primary(current.id) && primary(route.name)) ? "tab" : "push";
      if (vtRunning) {
        /* a second navigation landed mid-animation: finish the old snapshot now,
           then run the new one from whatever is actually on screen */
        const prev = vtRunning; vtRunning = null;
        try { prev.skipTransition(); } catch { /* already finished */ }
      }
      const seq = ++vtSeq;
      let t;
      try {
        t = document.startViewTransition(() => {
          /* a skipped transition can still invoke its callback later; never let an
             old snapshot overwrite a newer route */
          if (route !== wanted) return;
          apply(route);
          /* the snapshot is the entrance; a second page-in would double the fade */
          const fresh = host.firstElementChild;
          if (fresh) (fresh as HTMLElement).style.animation = "none";
        });
      } catch {
        apply(route);
        return;
      }
      vtRunning = t;
      const done = () => {
        if (seq !== vtSeq) return;
        vtRunning = null;
        catchUp();
      };
      t.finished.then(done, done);
      /* a newer navigation skips this transition; the API rejects `ready` and Chrome
         reports that as an uncaught rejection unless somebody listens */
      t.ready.then(null, () => {});
      t.updateCallbackDone.then(null, (err) => console.error("[outlet] transition update failed", err));
    }

    function mount(route: Route, initial = false): void {
      wanted = route;
      clearTimeout(loadingTimer as number);
      loadingTimer = null;
      /* Cancel snapshots even when the destination is still loading or only updates
         filters. Late callbacks must never remount an obsolete route. */
      if (vtRunning) {
        const previous = vtRunning;
        vtRunning = null;
        ++vtSeq;
        try { previous.skipTransition(); } catch { /* already finished */ }
      }
      const seq = ++routeLoadSeq;
      const f = features.get(route.name);
      if (f?.lazy) {
        playback.pauseAll();
        // Keep the current content for fast cached loads; no minimum loading time.
        /* A cold deep link (?view=library on a fresh profile) has no current content to
           keep, so the outlet would stay blank until the script lands. Skeleton
           immediately in that case: blank is the one thing a fast load cannot fix. */
        if (!current) showLazyLoading(f);
        /* The old page holds the screen while the chunk loads. A skeleton is a third
           visual state - page, then placeholder, then page - and at 150ms a warm chunk
           on a phone landed right on the boundary and flashed one. Nothing may replace
           a mounted page until a chunk has plainly failed to be quick; by then the
           wait is real and a skeleton is the honest answer. */
        else loadingTimer = setTimeout(() => {
          if (seq === routeLoadSeq && route === wanted) showLazyLoading(f);
        }, SKELETON_AFTER);
        features.load(route.name).then(() => {
          if (seq !== routeLoadSeq || route !== wanted) return;
          clearTimeout(loadingTimer as number);
          if (initial || !canTransition()) apply(route);
          else transitionTo(route);
        }).catch((err) => {
          if (seq !== routeLoadSeq || route !== wanted) return;
          clearTimeout(loadingTimer as number);
          showLazyError(route, f, seq, initial, err);
        });
        return;
      }
      const key = keyOf(route);
      /* query-only updates (filters, sort) re-render in place — never animate those,
         it would make every chip press feel like a page load */
      if (f && current && current.id === f.id && pageKeyOf(route) === currentPageKey && typeof f.update === "function") {
        if (key !== currentKey) scrollMemo.set(currentKey, host.scrollTop);
        currentKey = key;
        try { f.update(route); } catch (err) { console.error(`[outlet] update ${f.id} failed`, err); }
        return;
      }
      if (canTransition()) transitionTo(route);
      else apply(route);
    }

    function start(outletEl: HTMLElement): void {
      host = outletEl;
      imageload.install();
      events.bus.on(EV.ROUTE_CHANGED, ({ route }) => mount(route));
      if (nav.current) {
        mount(nav.current, true);
        booted = true;
        imageload.sweep(host);
      }
    }
    return { start, get current(): RegisteredFeature | null { return current; }, get host(): HTMLElement { return host; } };
  });
