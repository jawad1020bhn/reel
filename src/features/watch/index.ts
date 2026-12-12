/* features.watch — the vertical, one-post-at-a-time feed (TikTok style).
   Virtualised: only the current cell ±2 exist. Navigation is transform based so
   wheel notches, swipes and keys all move exactly one post. */
XR.define("features.watch", ["features.watch.cell", "features.watch.gesture", "ui.dom", "ui.icons", "ui.widgets", "ui.menu", "ui.postMenu", "ui.keys", "app.catalog", "app.activity", "app.actions", "app.feedContext", "app.playback", "app.prefs", "app.media", "app.nav", "app.ports.platform", "app.ports.mediaPrefetch", "app.ports.badge", "ui.imageWall", "ui.idle", "ui.videoPool", "core.events", "core.domain.events", "core.display.fit", "core.util", "core.media.actions"],
  function (cellUI: WatchCellModule, gesture: WatchGestureModule, dom: DomModule, icons: IconsModule, W: WidgetsModule, menu: MenuModule, postMenu: PostMenuModule, keys: KeysModule, catalog: CatalogModule, activity: ActivityModule, actions: ActionsModule, feed: FeedContextModule, playback: PlaybackModule, prefs: PrefsModule, media: MediaModule, nav: NavModule, platform: PlatformPort, prefetch: MediaPrefetchPort, badge: BadgeModule, imageWall: ImageWallModule, idle: IdleModule, videoPool: VideoPoolModule, events: { bus: EventBus }, EV: EventsModule, Fit: FitModule, util: UtilModule, msActions: MediaActionsModule) {
    "use strict";
    const h = dom.h;
    const WINDOW = 2;
    const IDLE_AFTER = 3500;   // stillness before the chrome fades
    interface WatchEls {
      top: HTMLElement;
      side: HTMLElement;
      arrows: HTMLElement;
      hud: HTMLElement;
      upnext: HTMLElement;
      info: HTMLElement;
      nextup: HTMLElement;
      counter: HTMLElement;
      label: HTMLElement;
    }
    interface WatchVisit { id: string; at: number; held: number; since: number; creator: string }
    interface WatchState {
      host: HTMLElement | null;
      root: HTMLElement | null;
      track: HTMLElement | null;
      ids: string[];
      index: number;
      cells: Map<number, CellApi>;
      label: string;
      spec: QuerySpec | null;
      fitOverride: string | null;
      offs: (() => void)[];
      seenTimer: ReturnType<typeof setTimeout> | 0;
      lastNav: number;
      wheelAcc: number;
      wheelTimer: ReturnType<typeof setTimeout> | 0;
      els: WatchEls | Record<string, never>;
      endCard: HTMLElement | null;
      infoOpen: boolean;
      nextCancelled: boolean;
      nextT: ReturnType<typeof setInterval> | 0;
      nextEnd: number;
      posAt: number;
      visit: WatchVisit | null;
      wall: ImageWallHandle | null;
      wallEl: HTMLElement | null;
      leaving: boolean;
      msBound: string[] | null;
    }
    const S: WatchState = { host: null, root: null, track: null, ids: [], index: 0, cells: new Map(), label: "", spec: null, fitOverride: null, offs: [], seenTimer: 0, lastNav: 0, wheelAcc: 0, wheelTimer: 0, els: {}, endCard: null, infoOpen: false, nextCancelled: false, nextT: 0, nextEnd: 0, posAt: 0, visit: null, wall: null, wallEl: null, leaving: false, msBound: null };

    /* -------------------------------------------------------- attention -- */
    /* One visit = a post held the screen. The moment it stops being the active cell
       (swipe, jump, key, unmount) the visit is banked: how long it held, and how much
       of its clip played. That is what the smart shuffle learns from — a sub-second
       swipe past is a skip, five seconds on a clip is attention.

       Wall-clock alone lies: a paused clip with the phone in a pocket, or the tab hidden
       for ten minutes, would read as rapt attention. A visit therefore runs a stopwatch
       that only ticks while the post is genuinely on screen and (for video) playing. */
    const now = (): number => Date.now();
    function beginVisit(): void {
      const p = current();
      S.visit = p ? { id: p.id, at: now(), held: 0, since: 0, creator: p.author?.username || "" } : null;
      startClock();
    }
    /* start/stop the stopwatch; called on play/pause and on tab visibility */
    function startClock(): void {
      const v = S.visit;
      if (!v || v.since) return;
      if (document.hidden) return;
      v.since = now();
    }
    function stopClock(): void {
      const v = S.visit;
      if (!v || !v.since) return;
      v.held += now() - v.since;
      v.since = 0;
    }
    function endVisit(): void {
      const v = S.visit;
      S.visit = null;
      if (!v) return;
      stopClock();
      const ms = v.held;
      /* how much of the clip actually played (saved continuously by playback.js) */
      const p = catalog.post(v.id);
      const ratio = p ? activity.progressOf(p) : 0;
      /* a visit that never really started (instant unmount) is noise, not a skip */
      if (ms < 120) return;
      activity.noteDwell(v.id, ms, { ratio, creator: v.creator });
    }

    /* ------------------------------------------------------------ warm -- */
    /* The feed is what makes the cache useful: it knows exactly which clips come next, so
       it warms them before the swipe. Depth follows the connection — two clips ahead on a
       good link, one when connection details are unavailable, and none on reported
       slow links, Save-Data, or when "Preload neighbours" is off. The clip right after this one jumps the queue. */
    function warmDepth(): number {
      if (!prefs.get("preload") || document.hidden || navigator.onLine === false) return 0;
      const c = typeof navigator !== "undefined" ? navigator.connection : null;
      if (c?.saveData) return 0;
      if (!c) return 1;
      if (c.effectiveType && /(^|-)2g$/.test(c.effectiveType)) return 0;
      if (c.effectiveType === "3g") return 0;
      return prefs.get("preloadDepth") === "deep" ? 3 : 2;
    }
    function warmPost(post: Post | null | undefined, priority = 1): void {
      const depth = warmDepth();
      if (!depth || !post) return;
      const src = playerSource(post);
      if (src) {
        const duration = post.media[0]?.duration || 0;
        const bitrate = Number(src.bitrate) || 0;
        prefetch.prefetch(src.url, { type: src.type, expectedBytes: duration && bitrate ? duration * bitrate / 8 : 0 }, { priority });
      }
    }
    function playerSource(post: Post | null | undefined): MediaVariant | null {
      const media = post?.media?.[0];
      if (!media || prefs.get("localMediaDir") || media.hlsFirst || media.kind === "photo") return null;
      const list = media.sources || [];
      return list.find((s) => s && s.url && !/\.m3u8(\?|$)/i.test(s.url)) || null;
    }
    function retainWarmWindow(): void {
      const depth = warmDepth();
      const retained: string[] = [];
      // Keep every possible current source (including carousel slides/fallbacks),
      // but only the chosen remote source for each speculative neighbour.
      const currentMedia = depth ? catalog.post(S.ids[S.index])?.media || [] : [];
      for (const m of currentMedia) {
        for (const src of m.sources || []) retained.push(src.url);
      }
      if (depth) {
        for (let d = -1; d <= depth; d++) {
          if (!d) continue;
          const src = playerSource(catalog.post(S.ids[S.index + d]));
          if (src) retained.push(src.url);
        }
      }
      prefetch.retain?.(retained);
    }
    /** Warm the neighbours around the current post: next first, then the one after. */
    function warmWindow(): void {
      retainWarmWindow();
      const depth = warmDepth();
      if (!depth) return;
      for (let d = 1; d <= depth; d++) {
        const next = catalog.post(S.ids[S.index + d]);
        if (next) warmPost(next, d === 1 ? 0 : 1);
      }
      /* one behind, so a swipe back is instant too */
      const prev = catalog.post(S.ids[S.index - 1]);
      if (prev) warmPost(prev, 1);
    }

    /* ------------------------------------------------------------ context -- */
    function resolveContext(route: Route): void {
      let ctx = feed.get();
      const want = route.query.post;
      if (want && (!ctx || !ctx.ids.includes(want))) {
        const all = catalog.query({ sort: "saved" }).items.map((p) => p.id);
        const i = Math.max(0, all.indexOf(want));
        ctx = feed.set(all, i, { label: "Everything", origin: "deeplink" });
      } else if (want && ctx) { ctx.index = ctx.ids.indexOf(want); }
      if (!ctx || !ctx.ids.length) {
        /* Smart shuffle, not a plain random draw: unseen + learned attention + creator spread,
           and the previous deck's opening is demoted so Watch does not loop the same clips. */
        let list = catalog.query({ kind: "short", state: "unseen", sort: "smart", seed: util.daySeed() }).items;
        let label = "Unseen shorts";
        if (list.length < 5) { list = catalog.query({ state: "unseen", sort: "smart", seed: util.daySeed() }).items; label = "Unseen"; }
        if (list.length < 5) { list = catalog.query({ sort: "smart", seed: Date.now() % 99999 }).items; label = "Shuffle"; }
        ctx = feed.set(list.map((p) => p.id), 0, { label, origin: "auto" });
        /* The launcher icon carries how much is still unwatched — the one number
           that is true the moment the feed is built, and false the moment it is
           emptied. set(0) clears rather than showing a zero. */
        try { badge.set(catalog.query({ state: "unseen" }).items.length); } catch { /* not in this build */ }
      }
      // drop ids that no longer exist (dataset replaced)
      const ids = ctx.ids.filter((id) => catalog.post(id));
      S.ids = ids; S.index = util.clamp(ctx.index || 0, 0, Math.max(0, ids.length - 1)); S.label = ctx.label || "Watch"; S.spec = ctx.spec || null;
    }

    /* -------------------------------------------------------------- mount -- */
    function mount(outlet: HTMLElement, route: Route): void {
      S.host = outlet;
      S.leaving = false;
      resolveContext(route);
      S.fitOverride = null;
      const track = h("div.watch-track");
      const top = h("div.watch-top",
        W.iconBtn("arrowLeft", "Back (Esc)", () => nav.back("discover"), { cls: "watch-back" }),
        h("div.watch-title", h("b.watch-label", S.label), h("span.watch-counter")),
        h("div.watch-top-actions",
          W.iconBtn("fit", "Fit / fill (x)", () => cycleFit(), { cls: "watch-fit" }),
          W.iconBtn("sliders", "Player options", () => playerOptions(), { cls: "watch-options" })));
      const side = h("div.watch-side",
        /* Save sits in the rail, not only in the ⋯ menu: it is the one action a reels
           feed is judged on, and it has to be one tap with a state you can see. The
           button carries its own on/off affordance — the heart, the class, and
           `aria-pressed` — so the confirmation is the control itself rather than a toast
           that has to be read before it disappears. */
        h("button.side-btn.side-save", { "aria-label": "Save", "aria-pressed": "false", title: "Save (s)", onclick: (e: MouseEvent) => { e.stopPropagation(); toggleStar(); syncSave(); } },
          icons.icon("heart", 26), h("span.side-label", "Save")),
        h("button.side-btn.side-mute", { "aria-label": "Mute / unmute", title: "Mute (m)", onclick: () => playback.toggleMuted() }, icons.icon(playback.muted ? "mute" : "volume", 26), h("span.side-label", "Sound")),
        h("button.side-btn.side-info", { "aria-label": "Caption and details", title: "Caption & details (i)", onclick: (e: MouseEvent) => { e.stopPropagation(); toggleInfo(); } }, icons.icon("info", 26), h("span.side-label", "Info")),
        h("button.side-btn.side-options", { "aria-label": "Player options", title: "Player options", onclick: (e: MouseEvent) => { e.stopPropagation(); playerOptions(); } }, icons.icon("sliders", 26), h("span.side-label", "Options")),
        h("button.side-btn", { "aria-label": "Post actions", title: "More", onclick: (e: MouseEvent) => { const p = current(); if (p) postMenu.open(p, e.currentTarget as Element, { ids: S.ids, index: S.index, label: S.label, noWatch: true, noOpen: true }); } }, icons.icon("more", 26), h("span.side-label", "More")));
      const arrows = h("div.watch-arrows", W.iconBtn("chevronUp", "Previous (↑)", () => go(-1), { cls: "watch-arrow watch-arrow-up", size: 24 }), W.iconBtn("chevronDown", "Next (↓)", () => go(1), { cls: "watch-arrow watch-arrow-down", size: 24 }));
      const hud = h("div.watch-hud");
      const upnext = h("button.watch-upnext", { title: "Up next (↓)", onclick: () => go(1) });
      const info = h("div.watch-info-card");
      const nextup = h("div.watch-nextup",
        h("div.nextup-progress", h("div.nextup-fill")),
        h("div.nextup-row",
          h("img.nextup-thumb", { alt: "" }),
          h("div.nextup-text", h("i", "Up next"), h("b.nextup-creator"), h("span.nextup-count"))),
        h("div.nextup-actions",
          W.btn("Next", { icon: "chevronDown", kind: "primary", onClick: (e) => { e.stopPropagation(); fireNext(); } }),
          W.btn("Cancel", { icon: "x", onClick: (e) => { e.stopPropagation(); cancelNext(); } })));
      const root = h("div.watch", { tabindex: "-1" }, track, top, side, arrows, hud, upnext, info, nextup, h("div.watch-heart", icons.icon("heart", 96, { filled: true })), h("div.watch-seekflash"));
      outlet.appendChild(root);
      S.root = root; S.track = track; S.els = { top, side, arrows, hud, upnext, info, nextup, counter: top.querySelector(".watch-counter") as HTMLElement, label: top.querySelector(".watch-label") as HTMLElement };
      S.infoOpen = false; S.nextCancelled = false;
      const unbindGestures = bindGestures();
      bindKeys();
      poke();
      renderWindow();
      bindMediaSession();
      syncMediaSession();
      S.offs = [
        unbindGestures,
        events.bus.on(EV.POST_DELETED, ({ id }) => { if (S.ids.includes(id)) { feed.clear(); nav.go("library"); } }),
        events.bus.on(EV.ACTIVITY_CHANGED, () => { if (S.infoOpen) renderInfo(); syncSave(); }),
        events.bus.on(EV.PLAYBACK_CHANGED, ({ muted }) => dom.replace(side.querySelector(".side-mute") as HTMLElement, icons.icon(muted ? "mute" : "volume", 26), h("span.side-label", muted ? "Muted" : "Sound"))),
        events.bus.on(EV.PREFS_CHANGED, ({ patch }) => { if ("fit" in patch) { S.fitOverride = null; S.cells.forEach((c) => c.fit(fitMode())); } if ("preload" in patch || "preloadDepth" in patch) warmWindow(); }),
        dom.on(window, "resize", dom.rafThrottle(() => S.cells.forEach((c) => c.fit(fitMode())))),
        dom.on(window, "keydown", poke),
        dom.on(document, "visibilitychange", () => {
          if (document.hidden) { stopClock(); setWake(false); prefetch.retain?.([]); return; }
          warmWindow();
          const cellNow = S.cells.get(S.index);
          if (!cellNow?.video || !cellNow.video.paused) startClock();
          const c = S.cells.get(S.index);
          if (c?.video && !c.video.paused) setWake(true);
        }),
      ];
      if (!S.ids.length) dom.replace(root, W.empty({ icon: "play", title: "Nothing to watch", text: "Import posts or pick a list from Discover or Library.", action: { label: "Go to Library", run: () => nav.go("library") } }));
      root.focus({ preventScroll: true });
    }
    function unmount(): void {
      endVisit();
      /* Remember the deck's opening so the next shuffle does not deal the same first posts. */
      if (S.ids.length) activity.rememberDeck(S.spec?.seed || util.daySeed(), S.ids, { reached: S.index });
      for (const off of S.offs) off(); S.offs = [];
      setWake(false);
      const ms = mediaApi();
      if (ms) {
        msActions.unmount(ms, S.msBound); S.msBound = null;
        try { ms.metadata = null; ms.playbackState = "none"; } catch { /* unsupported */ }
      }
      keys.pop("watch"); keys.unbindScope("watch");
      clearTimeout(S.seenTimer); clearTimeout(S.wheelTimer); clearTimeout(flashTimer);
      menu.close();
      for (const c of S.cells.values()) c.destroy(); S.cells.clear();
      /* Leaving Watch releases its decoders. A pool is only useful for the surface that
         swipes; holding 3-5 hardware decoders behind Library would take memory from the
         grids and thumbnails that now need it. */
      videoPool.clear();
      prefetch.retain?.([]);
      feed.setIndex(S.index);
      S.endCard?.remove(); S.endCard = null;
      closeWall();
      /* the leave animation is waiting on timers that this teardown outruns; a stale flag
         would make the next visit unable to dismiss */
      S.leaving = false;
      S.root = null; S.host = null; S.track = null;
      idle.stop();
      killNextup(); S.infoOpen = false;
    }
    function update(route: Route): void { if (route.query.post && S.ids[S.index] !== route.query.post) { const i = S.ids.indexOf(route.query.post); if (i >= 0) jump(i); else { const host = S.host as HTMLElement; unmount(); mount(host, route); } } }

    const current = (): Post | null => catalog.post(S.ids[S.index]) || null;
    /* One preference for both players: the per-session override only exists until
       the next change, and pressing Fit writes the choice back so it survives a
       reload and reaches the Viewer too. */
    const fitMode = (): string => Fit.normalize(S.fitOverride || prefs.get("fit"));

    /* ------------------------------------------------------------- window -- */
    function cellEnv(): CellEnv {
      return {
        playback, media, prefs, catalog, fitMode,
        onEnded: () => { if (prefs.get("autoAdvance")) go(1); },
        onVideoEnded: () => { if (prefs.get("autoAdvance")) armUpNext(); },
        onOpenCreator: (u) => actions.goCreator(u),
        onTag: (t) => actions.goTag(t),
        onOpenX: (p) => actions.openOnX(p),
        /* inspecting a still stands the feed's swipe down (see pointerdown) and
           takes the chrome out of the way for the pixels */
        onZoomChange: (zoomed, el) => el.classList.toggle("is-zoomed", zoomed),
        onNext: () => go(1),
        onRetry: () => { const c = S.cells.get(S.index); if (c) { c.destroy(); S.cells.delete(S.index); renderWindow(true); } },
        onHide: (p) => { actions.hide(p); if (!go(1)) go(-1); },
        onUnplayable: () => { S.els?.upnext?.classList.remove("on"); },
        onPlayState: (playing, el) => {
          const cell = S.cells.get(S.index);
          if (cell?.el !== el) return;
          /* the stopwatch follows playback, so a paused clip stops counting as attention */
          if (playing) { startClock(); poke(); } else stopClock();
          const ms = mediaApi(); if (ms) ms.playbackState = playing ? "playing" : "paused";
          if (cell.video) syncMediaPosition(cell.video);
          setWake(playing);
        },
        onProgress: () => {
          const cell = S.cells.get(S.index);
          if (!cell?.video) return;
          const now = Date.now();
          if (now - S.posAt < 900) return;
          S.posAt = now;
          syncMediaPosition(cell.video);
        },
        onCarouselEnd: () => {}, onCarouselStart: () => {},
        markSeen: () => {},
        warm: (post) => warmPost(post, 1),
      };
    }
    function renderWindow(reuse = false): void {
      if (!S.track) return;
      retainWarmWindow();
      const lo = Math.max(0, S.index - WINDOW), hi = Math.min(S.ids.length - 1, S.index + WINDOW);
      for (const [i, c] of S.cells) if (i < lo || i > hi) { c.destroy(); S.cells.delete(i); }
      for (let i = lo; i <= hi; i++) {
        if (S.cells.has(i)) continue;
        const post = catalog.post(S.ids[i]);
        if (!post) continue;
        const c = cellUI.createCell(post, cellEnv());
        c.el.style.transform = `translate3d(0, ${(i - S.index) * 100}%, 0)`;
        c.el.classList.add("no-anim");
        S.cells.set(i, c);
        S.track.appendChild(c.el);
        requestAnimationFrame(() => c.el.classList.remove("no-anim"));
      }
      // end card as a pseudo cell
      if (S.index >= S.ids.length - 1 - WINDOW && S.ids.length) {
        if (!S.endCard) { S.endCard = endCard(); S.track.appendChild(S.endCard); }
        S.endCard.inert = true; S.endCard.setAttribute("aria-hidden", "true"); S.endCard.classList.remove("is-active");
        S.endCard.style.transform = `translate3d(0, ${(S.ids.length - S.index) * 100}%, 0)`;
      } else if (S.endCard) { S.endCard.remove(); S.endCard = null; }
      position(0);
      // Stop all outgoing handles before activating a destination, regardless of DOM order.
      for (const [i, c] of S.cells) if (i !== S.index) {
        c.deactivate();
        /* prepare() attaches a source now, so it is aimed at the direction of travel only:
           the cell being left is animating out and already has its bytes retained by
           warmWindow(), so attaching it would spend a decoder to warm a surface nobody sees. */
        if (Math.abs(i - S.index) === 1 && i > S.index) c.prepare();
      }
      S.cells.get(S.index)?.activate();
      syncSave();
      (S.els as WatchEls).counter.textContent = S.ids.length ? `${S.index + 1} / ${S.ids.length}` : "";
      renderUpNext();
      ((S.els as WatchEls).arrows.querySelector(".watch-arrow-up") as HTMLButtonElement).disabled = S.index <= 0;
      ((S.els as WatchEls).arrows.querySelector(".watch-arrow-down") as HTMLButtonElement).disabled = S.index >= S.ids.length;
      scheduleSeen();
      /* A new post took the screen: bank the previous visit and start timing this one.
         When reuse is set (a re-render for the same post — rotation, controls, a seek)
         the visit carries on, so a frame repaint cannot split one visit into two. */
      if (!reuse && S.visit?.id !== S.ids[S.index]) { endVisit(); beginVisit(); }
      feed.setIndex(S.index);
      syncMediaSession();
      /* Position too, not just metadata: the lock-screen bar is draggable the moment
         seekto is registered, so it must agree with the video before the first
         progress tick — otherwise the first drag starts from 0. */
      { const v = S.cells.get(S.index)?.video; if (v) syncMediaPosition(v); }
      warmWindow();
      /* A swipe between posts may land on a photo or an unstarted clip; the
         wake lock follows the active cell, not the previous one's events. */
      const active = S.cells.get(S.index);
      setWake(!!(active?.video && !active.video.paused));
    }
    /* Gesture prediction.
       The window already contains the next cell, and it was `prepare()`d while it was a
       neighbour — so by the time a finger touches the screen, the clip behind that finger
       can already be attached and decoded. Starting it on `pointerdown` (rather than on
       release, or on the swipe's arrival) removes the last ordering gap: the transition
       begins over a surface that is already showing a frame, instead of over a black box
       that fills in afterwards. The prediction is cheap to be wrong about — `prepare()` is
       a no-op when the element is already warm, and nothing here plays. */
    let predicted: number | null = null;
    function predict(target: number): void {
      if (predicted === target) return;
      predicted = target;
      const c = S.cells.get(target);
      if (c) { c.prepare(); return; }
      /* not in the window yet: warm the bytes so creating the cell has something to read */
      const post = catalog.post(S.ids[target]);
      if (post) warmPost(post, 0);
    }
    function unpredicted(): void { predicted = null; }
    function position(dragPx = 0): void {
      (S.track as HTMLElement).classList.toggle("is-dragging", dragPx !== 0);
      for (const [i, c] of S.cells) c.el.style.transform = `translate3d(0, calc(${(i - S.index) * 100}% + ${dragPx}px), 0)`;
      if (S.endCard) S.endCard.style.transform = `translate3d(0, calc(${(S.ids.length - S.index) * 100}% + ${dragPx}px), 0)`;
    }
    function go(delta: number): boolean {
      const moving = S.infoOpen || S.els.nextup.classList.contains("on");
      const next = S.index + delta;
      if (next < 0) { bounce(); return false; }
      if (next > S.ids.length) return false;
      if (next === S.ids.length && !S.endCard) return false;
      S.lastNav = Date.now();
      /* A landing is confirmation, and on a phone confirmation is felt. The pulse fires on
         a committed move only — not on an edge bounce, and not on a cancelled drag — so it
         means exactly one thing. Cost is one call; the platform port already no-ops where
         there is no vibration motor. */
      platform.vibrate?.(8);
      if (moving) { S.infoOpen = false; S.els.info.classList.remove("on"); killNextup(); }
      endVisit();
      S.index = next;
      activity.noteDeckProgress(S.index);
      poke();
      if (S.index === S.ids.length) { // end card
        for (const c of S.cells.values()) c.deactivate();
        const end = S.endCard as HTMLElement;
        end.inert = false; end.removeAttribute("aria-hidden"); end.classList.add("is-active");
        position(0);
        S.els.counter.textContent = `${S.ids.length} / ${S.ids.length}`;
        syncMediaSession();
        return true;
      }
      renderWindow(true);
      return true;
    }
    function jump(i: number): void { endVisit(); S.index = util.clamp(i, 0, S.ids.length - 1); for (const c of S.cells.values()) c.destroy(); S.cells.clear(); renderWindow(); poke(); }
    function bounce(): void { const track = S.track; track?.classList.add("bounce"); setTimeout(() => track?.classList.remove("bounce"), 300); }
    /* Released out of the feed: the whole surface slides down and the deck leaves, the way
       a sheet is flicked away. The comment card is closed on the way out so a re-entry does
       not open onto a stale card, and the route goes back the same way the Back button
       does — this is the gesture for a button that already exists, not a new exit. */
    function dismiss(): void {
      if (S.leaving) return;
      S.leaving = true;
      const root = S.root;
      const still = () => {
        if (!S.leaving) return;
        S.leaving = false;
        S.root?.classList.remove("is-leaving");
        if (S.infoOpen) closeInfo();
        nav.back("discover");
      };
      if (!root || document.documentElement.dataset.motion === "reduce" || platform.reducedMotion?.()) {
        root?.classList.add("is-leaving");
        raf2(still);
        return;
      }
      /* let the finger's throw finish the travel instead of snapping to a fixed slot */
      root.style.setProperty("--watch-settle", "240ms");
      raf2(() => { if (root) root.classList.add("is-leaving"); });
      setTimeout(still, 240);
    }
    function raf2(fn: () => void): void { requestAnimationFrame(() => requestAnimationFrame(fn)); }
    function endCard(): HTMLElement {
      return h("section.cell.cell-end", h("div.end-card", icons.icon("check", 40), h("h2", "You're all caught up"), h("p.muted", `${S.ids.length} posts · ${S.label}`),
        h("div.end-actions", W.btn("Shuffle more", { icon: "shuffle", kind: "primary", onClick: () => actions.shufflePlay() }), W.btn("Unseen shorts", { icon: "zap", onClick: () => { const list = catalog.query({ kind: "short", state: "unseen", sort: "random", seed: Date.now() % 9999 }).items.map((p) => p.id); if (list.length) { feed.set(list, 0, { label: "Unseen shorts" }); jump(0); S.label = "Unseen shorts"; S.els.label.textContent = S.label; } else actions.toast("No unseen shorts left"); } }), W.btn("Back", { icon: "arrowLeft", onClick: () => nav.back("discover") }))));
    }
    function scheduleSeen(): void {
      clearTimeout(S.seenTimer);
      const p = current(); if (!p) return;
      S.seenTimer = setTimeout(() => { if (current() === p) activity.noteOpen(p); }, 1500);
    }
    /* ----------------------------------------------------- info & rail -- */
    function toggleInfo(): void { if (S.infoOpen) closeInfo(); else openInfo(); }
    function openInfo(): void {
      S.infoOpen = true;
      renderInfo();
      S.els.info.classList.add("on");
      poke();
    }
    function closeInfo(): void {
      S.infoOpen = false;
      if (S.els?.info) S.els.info.classList.remove("on");
      poke();
    }
    function renderInfo(): void {
      const p = current(); if (!p || !S.els.info) return;
      const card = S.els.info;
      dom.clear(card);
      const m = p.media[0];
      const colls = activity.collectionsOf(p.id);
      card.appendChild(h("div.wi-head", h("b", "Caption & details"),
        h("button.btn.btn-icon.wi-close", { title: "Close", onclick: (e: MouseEvent) => { e.stopPropagation(); closeInfo(); } }, icons.icon("x", 16))));
      /* the account circle (was on the side rail): avatar + name/handle, tap for profile */
      card.appendChild(h("button.wi-creator", { title: "View profile", onclick: (e: MouseEvent) => { e.stopPropagation(); actions.goCreator(p.author.username); } },
        h("span.wi-creator-avatar", W.avatar(media.avatar(p, 64), p.author.name, 40)),
        h("span.wi-creator-text",
          h("b", p.author.name || p.author.username),
          h("span.wi-creator-handle", "@" + p.author.username))));
      if (p.text) {
        card.appendChild(h("div.wi-caption",
          dom.richText(p.rawText || p.text, { onTag: (t) => actions.goTag(t), onUser: (u) => actions.goCreator(u) })));
      }
      if (p.quoted) {
        card.appendChild(h("blockquote.wi-quote",
          h("b", p.quoted.author_name || "@" + p.quoted.author_username),
          h("span", " @" + p.quoted.author_username),
          h("p", p.quoted.text || "")));
      }
      if (p.hashtags && p.hashtags.length) {
        card.appendChild(h("div.wi-tags", p.hashtags.slice(0, 5).map((t) =>
          W.chip({ label: "#" + t, onClick: (e) => { e.stopPropagation(); actions.goTag(t); } }))));
      }
      card.appendChild(h("div.wi-metrics",
        p.metrics.likes ? h("span", icons.icon("heart", 14, { filled: true }), dom.compact(p.metrics.likes)) : null,
        p.metrics.reposts ? h("span", icons.icon("repeat", 14), dom.compact(p.metrics.reposts)) : null,
        p.metrics.replies ? h("span", icons.icon("message", 14), dom.compact(p.metrics.replies)) : null,
        p.metrics.views ? h("span", icons.icon("eye", 14), dom.compact(p.metrics.views)) : null));
      card.appendChild(h("dl.wi-facts",
        h("div", h("dt", "Posted"), h("dd", dom.dateTime(p.createdAt))),
        h("div", h("dt", "Saved"), h("dd", dom.dateTime(p.savedAt))),
        m && m.kind === "video" ? h("div", h("dt", "Length"), h("dd", dom.duration(m.duration))) : null,
        m && m.width ? h("div", h("dt", "Size"), h("dd", `${m.width}×${m.height}`)) : null,
        p.flags.repostedBy ? h("div", h("dt", "Reposted by"), h("dd", "@" + p.flags.repostedBy)) : null,
        colls.length ? h("div", h("dt", "Collections"), h("dd", colls.map((c) => c.name).join(", "))) : null));
    }

    /* ---------------------------------------------- up next overlay -- */
    function armUpNext(): void {
      const next = catalog.post(S.ids[S.index + 1]);
      const card = S.els.nextup;
      if (!next || !next.media.length || !card) return;
      if (S.nextCancelled) { S.nextCancelled = false; flash("Auto-advance skipped"); return; }
      if (card.classList.contains("on")) return;
      const cardEl = card as HTMLElement;
      (cardEl.querySelector(".nextup-thumb") as HTMLImageElement).src = media.thumb(next.media[0], 200);
      (cardEl.querySelector(".nextup-creator") as HTMLElement).textContent = "@" + next.author.username;
      card.classList.add("on");
      const secs = 6;
      S.nextEnd = Date.now() + secs * 1000;
      (cardEl.querySelector(".nextup-fill") as HTMLElement).style.transform = "scaleX(0)";
      (cardEl.querySelector(".nextup-count") as HTMLElement).textContent = `starts in ${secs}s`;
      clearInterval(S.nextT);
      S.nextT = setInterval(() => {
        if (!S.els?.nextup) { clearInterval(S.nextT); return; }
        const left = S.nextEnd - Date.now();
        if (left <= 0) { fireNext(); return; }
        const box = (S.els as WatchEls).nextup;
        (box.querySelector(".nextup-fill") as HTMLElement).style.transform = `scaleX(${Math.min(1, 1 - left / (secs * 1000)).toFixed(4)})`;
        (box.querySelector(".nextup-count") as HTMLElement).textContent = `starts in ${Math.max(1, Math.ceil(left / 1000))}s`;
      }, 150);
    }
    function fireNext(): void { killNextup(false); go(1); }
    function cancelNext(): void { killNextup(true); flash("Auto-advance skipped"); }
    function killNextup(consume = false): void {
      clearInterval(S.nextT); S.nextT = 0;
      if (S.els?.nextup) S.els.nextup.classList.remove("on");
      if (consume) S.nextCancelled = true;
      /* the countdown card was one of the reasons the chrome stayed up */
      if (S.root) poke();
    }

    /* -------------------------------------------------------------- idle -- */
    /* ------------------------------------------------ lock screen & wake -- */
    let wakeLock: WakeLockSentinel | null = null;
    async function setWake(on: boolean): Promise<void> {
      if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
      if (on) {
        if (wakeLock) return;
        try {
          wakeLock = await navigator.wakeLock.request("screen");
          wakeLock.addEventListener("release", () => { wakeLock = null; });
        } catch { wakeLock = null; }
        return;
      }
      if (!wakeLock) return;
      try { await wakeLock.release(); } catch { /* already gone */ }
      wakeLock = null;
    }

    const mediaApi = (): MediaSession | null => { try { return navigator.mediaSession || null; } catch { return null; } };

    function mediaArtwork(post: Post | null | undefined): MediaImage[] {
      const m = post && post.media && post.media[0];
      const src = m && (m.poster || m.thumb);
      return src ? [{ src, sizes: "512x512" }] : [];
    }

    function syncMediaSession(): void {
      const ms = mediaApi(); if (!ms) return;
      const post = current();
      if (!post) { try { ms.metadata = null; ms.playbackState = "none"; } catch { /* unsupported */ } return; }
      try {
        ms.metadata = new MediaMetadata({
          title: post.text ? post.text.slice(0, 90) : S.label,
          artist: "@" + (post.author?.username || "saves"),
          album: S.label || "saves",
          artwork: mediaArtwork(post),
        });
      } catch { /* MediaMetadata unavailable */ }
      const v = S.cells.get(S.index)?.video;
      ms.playbackState = v && !v.paused ? "playing" : "paused";
    }

    function syncMediaPosition(video: HTMLVideoElement | null | undefined): void {
      const ms = mediaApi(); if (!ms || !ms.setPositionState || !video) return;
      const d = video.duration;
      if (!(d > 0) || !Number.isFinite(d)) return;
      try { ms.setPositionState({ duration: d, playbackRate: video.playbackRate || 1, position: Math.min(video.currentTime || 0, d) }); } catch { /* ignore */ }
    }

    /* The action map lives in core.media.actions so that what is bound and what is
       unbound is one list. `S.msBound` is what mount() actually registered on this
       browser — see unmount, which nulls exactly that. */
    function bindMediaSession(): void {
      const ms = mediaApi(); if (!ms) return;
      const cell = () => S.cells.get(S.index);
      S.msBound = msActions.mount(ms, {
        play: () => { const v = cell()?.video; if (v) v.play(); },
        pause: () => { const v = cell()?.video; if (v) v.pause(); },
        prev: () => go(-1),
        next: () => go(1),
        seekBy: (d) => cell()?.seekBy(d),
        seekTo: (t) => cell()?.seekTo(t),
      });
    }
    /* The chrome fade used to be a 700ms setInterval that ran for as long as Watch was
       mounted: a wakeup every 700ms reading classList and :focus-visible to answer a
       question whose answer changes ~once a minute. Now activity arms one timeout; it
       fires once, decides once, and nothing is scheduled until the next interaction.
       The guards below are the reason the check has to happen at fire time and not on
       a tick: any of them opening (a menu, the info sheet, a scrub) means the chrome
       should come back, and any of them closing means a fresh stillness must elapse. */
    function shouldIdle(): boolean {
      if (!S.root) return false;
      const c = S.cells.get(S.index);
      const playing = c?.video && !c.video.paused && !c.video.ended;
      const upOpen = S.els.nextup?.classList.contains("on");
      const focusedControl = document.activeElement !== S.root && S.root.contains(document.activeElement) && (document.activeElement as HTMLElement).matches(":focus-visible");
      const scrubbing = c?.el.classList.contains("is-scrubbing");
      return Boolean(playing && !S.infoOpen && !upOpen && !menu.isOpen && !focusedControl && !scrubbing);
    }
    function armIdle(): void {
      idle.arm({
        after: IDLE_AFTER,
        shouldIdle,
        onIdle: () => { S.root?.classList.add("is-idle"); },
      });
    }
    /* Any sign of life: chrome back, clock restarted. Cheap — one clearTimeout/setTimeout,
       no DOM reads, no class writes unless the chrome was actually faded. */
    function poke(): void {
      if (!S.root) return;
      if (S.root.classList.contains("is-idle")) S.root.classList.remove("is-idle");
      armIdle();
    }
    function toggleStar(): void { const p = current(); if (!p) return; const on = actions.star(p); if (on) heart(); }
    /* The rail's save button reflects the post actually on screen — including when the
       star came from somewhere else (keyboard, ⋯ menu, the tile behind it). */
    function syncSave(): void {
      const btn = S.root?.querySelector(".side-save") as HTMLElement | null;
      if (!btn) return;
      const p = current();
      const on = !!p && activity.isStarred(p.id);
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", on ? "Saved — tap to remove" : "Save");
    }
    function heart(): void { const el = (S.root as HTMLElement).querySelector(".watch-heart") as HTMLElement; el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); platform.vibrate(15); }   /* "mark": the same weight as any other save */
    /** double-tap feedback: a pill at the finger, pointing where the video went */
    function seekFlash(text: string, x: number, y: number, side: string): void {
      const el = S.root?.querySelector(".watch-seekflash") as HTMLElement | null;
      const root = S.root as HTMLElement;
      if (!el) return;
      el.textContent = text;
      el.style.left = util.clamp(x, 58, root.clientWidth - 58) + "px";
      el.style.top = util.clamp(y, 74, root.clientHeight - 74) + "px";
      el.dataset.side = side;
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
      clearTimeout(seekFlashTimer); seekFlashTimer = setTimeout(() => el.classList.remove("pop"), 700);
    }
    let seekFlashTimer: ReturnType<typeof setTimeout> | 0 = 0;
    function playerOptions(): void {
      const items = [
        { label: "Fit / fill", icon: "fit", run: cycleFit },
        { label: "All images (g)", icon: "grid", run: () => (S.wallEl ? closeWall() : openWall()) },
        { label: "Up next", icon: "list", run: () => queueSheet() },
      ];
      /* Anchor on the control that is actually visible for this input mode. */
      menu.open(S.root?.querySelector(platform.canHover() ? ".watch-options" : ".side-options") as Element | null, items, { title: "Player options" });
    }
    function cycleFit(): void {
      const cell = S.cells.get(S.index);
      const mediaItem = cell?.post.media[cell.carousel?.index ?? 0];
      const aspect = Number(mediaItem?.aspect) || (mediaItem?.width && mediaItem?.height ? mediaItem.width / mediaItem.height : 1);
      if (platform.isMobileView() && mediaItem?.kind !== "photo" && aspect > 1.05 && cell?.video) {
        void platform.landscapeFullscreen(S.root as HTMLElement, cell.video);
      }
      const next = Fit.cycle(fitMode());
      S.fitOverride = next;
      prefs.set({ fit: next as Prefs["fit"] });            // the setting, not just this session
      S.cells.forEach((c) => c.fit(next));
      flash(Fit.label(next));
    }
    function renderUpNext(): void {
      const el = S.els?.upnext; if (!el) return;
      const next = catalog.post(S.ids[S.index + 1]);
      if (!next || !next.media.length) { el.classList.remove("on"); return; }
      const m = next.media[0];
      dom.replace(el, h("img", { src: media.thumb(m, 120), alt: "" }), h("span.upnext-text", h("i", XR.resolve("core.i18n").t("Up next")), h("b", "@" + next.author.username)));
      el.classList.add("on");
    }
    function queueSheet(anchor: Element | null = null): void {
      const t = (XR.resolve("core.i18n") as I18nModule).t;
      const items: MenuItem[] = [];
      for (let i = Math.max(0, S.index - 2); i < Math.min(S.ids.length, S.index + 12); i++) {
        const p = catalog.post(S.ids[i]); if (!p) continue;
        items.push({ label: `${i + 1}. @${p.author.username} — ${(p.text || "").slice(0, 48) || p.media[0]?.kind || ""}`, checked: i === S.index, icon: i < S.index ? "check" : (p.media[0]?.kind === "video" ? "play" : "image"), run: () => jump(i) });
      }
      menu.open(anchor, items, { title: t("Up next") + ` · ${S.index + 1}/${S.ids.length}` });
    }
    let flashTimer: ReturnType<typeof setTimeout> | 0 = 0;
    function flash(text: string, sticky = false): void { const hud = S.els.hud; hud.textContent = text; hud.classList.add("on"); clearTimeout(flashTimer); if (!sticky) flashTimer = setTimeout(() => hud.classList.remove("on"), 700); }
    const hideFlash = (): void => { clearTimeout(flashTimer); S.els.hud.classList.remove("on"); };

    /* ----------------------------------------------------------- gestures -- */
    function bindGestures(): (() => void) {
      const root = S.root as HTMLElement;
      root.addEventListener("pointermove", poke, { passive: true });
      root.addEventListener("pointerdown", poke, { passive: true });
      // wheel: one post per notch, with a cooldown so trackpad inertia doesn't skip
      root.addEventListener("wheel", (e: WheelEvent) => {
        if ((e.target as Element).closest(".watch-info-card")) return;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // horizontal → carousel scroller
        e.preventDefault();
        if (!prefs.get("wheelStep")) { if (Math.abs(e.deltaY) > 30 && Date.now() - S.lastNav > 300) go(e.deltaY > 0 ? 1 : -1); return; }
        if (Date.now() - S.lastNav < 450) { S.wheelAcc = 0; return; }
        S.wheelAcc += e.deltaY;
        clearTimeout(S.wheelTimer); S.wheelTimer = setTimeout(() => { S.wheelAcc = 0; }, 160);
        if (Math.abs(S.wheelAcc) >= 40) { const d = S.wheelAcc > 0 ? 1 : -1; S.wheelAcc = 0; go(d); }
      }, { passive: false });

      interface WatchDrag {
        x0: number; y0: number; t0: number; samples: Array<{ y: number; at: number }>;
        axis: "x" | "y" | null; id: number; type: string; cell: CellApi | undefined;
        seekFrom: number; seekTo?: number; seekRaf?: number; dur: number; moved: boolean;
        carousel: HTMLElement | null; wasIdle: boolean; scrollFrom?: number;
      }
      interface WatchTap { at: number; x: number; y: number; cell: CellApi | undefined }
      let drag: WatchDrag | null = null;
      let lastTap: WatchTap | null = null;
      let tapTimer: ReturnType<typeof setTimeout> | 0 = 0;
      let holdTimer: ReturnType<typeof setTimeout> | 0 = 0;
      let holding = false;
      const H = (): number => (root as HTMLElement).clientHeight || innerHeight;
      root.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.isPrimary === false) return;
        if (drag) return;
        /* inspecting a zoomed still owns the pointer: no swipe, no tap-to-skip */
        if (S.cells.get(S.index)?.zoomed) return;
        clearTimeout(tapTimer); lastTap = lastTap?.cell === S.cells.get(S.index) ? lastTap : null;
        if ((e.target as Element).closest("button, a, .cell-bar, .watch-top, .watch-side, .watch-arrows, .watch-info-card, .watch-nextup, .carousel-arrow, .cell-unplayable")) return;
        const cell = S.cells.get(S.index);
        drag = { x0: e.clientX, y0: e.clientY, t0: Date.now(), samples: [{ y: e.clientY, at: Date.now() }], axis: null, id: e.pointerId, type: e.pointerType, cell, seekFrom: 0, dur: 0, moved: false, carousel: (e.target as Element).closest(".carousel") as HTMLElement | null, wasIdle: root.classList.contains("is-idle") };
        unpredicted();
        root.classList.remove("is-idle", "chrome-hidden");
        holding = false;
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => { if (drag && !drag.moved && cell?.video) { holding = true; cell.setRate(Math.max(2, playback.speed)); flash("2×", true); root.classList.add("is-holding"); } }, 450);
      });
      root.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
        const now = Date.now();
        drag.samples.push({ y: e.clientY, at: now });
        while (drag.samples.length > 2 && now - drag.samples[1].at > 100) drag.samples.shift();
        if (!drag.axis) {
          if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
          drag.moved = true; clearTimeout(holdTimer);
          if (holding) return;
          drag.axis = gesture.axis(dx, dy);
          if (!drag.axis) return;
          if (drag.axis === "x") {
            if (drag.carousel) {
              drag.scrollFrom = drag.carousel.scrollLeft;
              root.classList.add("is-carousel-dragging");
            } else {
              if (!drag.cell?.video) { drag = null; return; }
              const v = drag.cell.video; drag.seekFrom = v.currentTime; drag.dur = v.duration || (drag.cell.handle as PlaybackHandle).media.duration;
              if (!Number.isFinite(drag.dur) || drag.dur <= 0) { drag = null; return; }
            }
            root.setPointerCapture?.(e.pointerId);
          } else root.setPointerCapture?.(e.pointerId);
        }
        if (drag.axis === "y") {
          /* predict the destination from the direction the finger is already moving —
             `release()` will decide the same thing on lift-off, this just starts earlier */
          predict(S.index + (dy < 0 ? 1 : -1));
          position(gesture.offset(dy, H(), S.index === 0, S.index === S.ids.length));
        } else if (drag.axis) unpredicted();
        else if (drag.axis === "x" && drag.carousel) {
          drag.carousel.scrollLeft = (drag.scrollFrom as number) - dx;
        } else if (drag.axis === "x") {
          const w = root.clientWidth || innerWidth;
          const t = util.clamp(drag.seekFrom + (dx / w) * drag.dur, 0, drag.dur);
          drag.seekTo = t;
          flash(`${dom.duration(t)} / ${dom.duration(drag.dur)}`, true);
          if (!drag.seekRaf) drag.seekRaf = requestAnimationFrame(() => { if (drag) (drag.cell!.handle as PlaybackHandle).seek(drag.seekTo as number); if (drag) drag.seekRaf = 0; });
        }
      });
      const end = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag; drag = null;
        clearTimeout(holdTimer); if (d.seekRaf) cancelAnimationFrame(d.seekRaf);
        if (root.hasPointerCapture?.(e.pointerId)) root.releasePointerCapture(e.pointerId);
        if (holding) { holding = false; d.cell?.setRate(playback.speed); hideFlash(); root.classList.remove("is-holding"); return; }
        const dx = e.clientX - d.x0, dy = e.clientY - d.y0, dt = Date.now() - d.t0;
        if (d.axis === "y") {
          const recent = d.samples.find(sample => Date.now() - sample.at <= 120) || { y: e.clientY, at: Date.now() };
          const velocity = (e.clientY - recent.y) / Math.max(1, Date.now() - recent.at);
          const delta = gesture.release(dy, velocity, H());
          const shown = gesture.offset(dy, H(), S.index === 0, S.index === S.ids.length);
          /* the settle is measured, not guessed: a short throw lands quickly, a
             long one takes the time it needs. Reduce-motion snaps instead. */
          const reduced = platform.reducedMotion?.() || document.documentElement.dataset.motion === "reduce";
          root.style.setProperty("--watch-settle", (reduced ? 0 : gesture.duration(delta ? H() - Math.abs(shown) : shown, velocity)) + "ms");
          /* released downwards on the first post: there is nothing above, so the pull
             means "leave" rather than "go back one" */
          if (gesture.dismiss(dy, velocity, H(), S.index === 0)) { dismiss(); return; }
          if (!delta || !go(delta)) position(0);
        } else if (d.axis === "x" && d.carousel) {
          const w = d.carousel.clientWidth;
          const from = Math.round((d.scrollFrom as number) / w);
          const advance = Math.abs(dx) > w * 0.15 || Math.abs(dx) / Math.max(1, dt) > 0.5;
          const to = util.clamp(from + (advance ? (dx < 0 ? 1 : -1) : 0), 0, (d.cell!.carousel as CellCarousel).length - 1);
          root.classList.remove("is-carousel-dragging");
          d.carousel.scrollTo({ left: to * w, behavior: document.documentElement.dataset.motion === "reduce" ? "auto" : "smooth" });
        } else if (d.axis === "x") { hideFlash(); ((d.cell as CellApi).handle as PlaybackHandle).seek(d.seekTo ?? d.seekFrom); }
        else if (!d.moved && dt < 350) { // tap
          const now = Date.now();
          if (lastTap && now - lastTap.at < 280 && lastTap.cell === d.cell && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 44) {
            clearTimeout(tapTimer); lastTap = null;
            const cell = S.cells.get(S.index);
            const r = root.getBoundingClientRect();
            const x = (e.clientX - r.left) / Math.max(1, r.width);
            /* double-tap on the flanks skips, double-tap in the middle stars —
               the gesture a phone expects, without losing the like */
            if (cell?.video && d.type === "touch" && x < 0.4) { cell.seekBy(-10); seekFlash("−10s", e.clientX - r.left, e.clientY - r.top, "left"); }
            else if (cell?.video && d.type === "touch" && x > 0.6) { cell.seekBy(10); seekFlash("+10s", e.clientX - r.left, e.clientY - r.top, "right"); }
            else { const p = current(); if (p && !activity.isStarred(p.id)) actions.star(p); heart(); }
          }
          else {
            clearTimeout(tapTimer);
            lastTap = { at: now, x: e.clientX, y: e.clientY, cell: d.cell };
            tapTimer = setTimeout(() => {
              lastTap = null;
              if (S.root !== root || S.cells.get(S.index) !== d.cell || d.wasIdle) return;
              if (d.cell?.video) d.cell.togglePlay(); else root.classList.toggle("chrome-hidden");
            }, 280);
          }
        }
      };
      root.addEventListener("pointerup", end);
      function cancelGesture() {
        clearTimeout(holdTimer); clearTimeout(tapTimer); lastTap = null;
        if (drag) {
          if (drag.seekRaf) cancelAnimationFrame(drag.seekRaf);
          if (drag.carousel) drag.carousel.scrollTo({ left: (drag.cell?.carousel?.index || 0) * drag.carousel.clientWidth, behavior: "auto" });
          if (root.hasPointerCapture?.(drag.id)) root.releasePointerCapture(drag.id);
        }
        if (holding) { holding = false; drag?.cell?.setRate(playback.speed); hideFlash(); }
        drag = null; root.classList.remove("is-holding", "is-carousel-dragging");
        if (S.root === root) position(0);
      }
      root.addEventListener("pointercancel", cancelGesture);
      root.addEventListener("lostpointercapture", (e) => {
        // Transferring implicit capture from a touched child to the root also bubbles here.
        if (drag && e.target === root && e.pointerId === drag.id && !root.hasPointerCapture?.(e.pointerId)) cancelGesture();
      });
      const onInterrupt = () => cancelGesture();
      window.addEventListener("resize", onInterrupt);
      window.addEventListener("blur", onInterrupt);
      document.addEventListener("visibilitychange", onInterrupt);
      root.addEventListener("focusin", poke);
      root.addEventListener("contextmenu", (e) => { if ((e.target as Element).closest(".cell-stage")) e.preventDefault(); });
      root.addEventListener("dblclick", (e) => e.preventDefault());
      return () => {
        window.removeEventListener("resize", onInterrupt); window.removeEventListener("blur", onInterrupt);
        document.removeEventListener("visibilitychange", onInterrupt);
        cancelGesture(); clearTimeout(seekFlashTimer);
      };
    }
    /* ------------------------------------------------------ stills ---- */
    /* `g` on a photo opens the shared image wall; a click jumps the feed. This is
       the Viewer's wall, not a second one: same grid, same window, same keys. */
    function openWall(): void {
      if (S.wallEl || !S.ids.length) return;
      S.wall = imageWall.openImageWall({
        ids: S.ids, index: S.index, label: S.label, host: S.root as HTMLElement,
        media, catalog,
        onPick: (i) => { const cell = S.cells.get(S.index); cell?.zoomReset(); jump(i); },
        onClose: () => { S.wallEl = null; S.wall = null; },
      });
      S.wallEl = S.wall?.el || null;
    }
    function closeWall(): void {
      if (!S.wall) return;
      const wall = S.wall;
      S.wall = null; S.wallEl = null;
      wall.close();
    }
    /* +/−/0 inspect the still under the post; a clip has nothing to zoom. */
    function zoomCurrent(factor: number): void {
      const cell = S.cells.get(S.index);
      if (!cell || cell.video) return;
      if (!factor) { cell.zoomReset(); flash("Reset"); return; }
      cell.zoomBy(factor);
      flash(Math.round(cell.zoomScale * 100) + "%", true);
    }

    function bindKeys(): void {
      const b = (k: string, fn: (e: KeyboardEvent) => void, desc: string): (() => void) => keys.bind("watch", k, fn, { desc });
      b("arrowdown", () => go(1), "Next post"); b("j", () => go(1), "Next post"); b("pagedown", () => go(1), "");
      b("arrowup", () => go(-1), "Previous post"); b("k", () => go(-1), "Previous post"); b("pageup", () => go(-1), "");
      b("space", () => S.cells.get(S.index)?.togglePlay(), "Play / pause");
      b("arrowright", () => { const c = S.cells.get(S.index); if (!c) return; if (c.carousel) c.carousel.next(); else { c.seekBy(5); flash("+5s"); } }, "Next image / seek +5s");
      b("arrowleft", () => { const c = S.cells.get(S.index); if (!c) return; if (c.carousel) c.carousel.prev(); else { c.seekBy(-5); flash("−5s"); } }, "Previous image / seek −5s");
      b("l", () => { S.cells.get(S.index)?.seekBy(10); flash("+10s"); }, "Seek +10s");
      b("q", () => queueSheet(), "Up next list");
      b("h", () => { S.cells.get(S.index)?.seekBy(-10); flash("−10s"); }, "Seek −10s");
      b("s", () => { toggleStar(); syncSave(); }, "Star");
      b("c", () => { const p = current(); if (p) actions.addToCollection(p.id); }, "Add to collection");
      b("o", () => { const p = current(); if (p) actions.openOnX(p); }, "Open original post");
      b("m", () => playback.toggleMuted(), "Mute / unmute");
      b("i", () => toggleInfo(), "Caption & details");
      b("x", () => cycleFit(), "Fit / fill");
      /* the still under the post is inspectable here too — same gestures, same
         keys as the Viewer, so `g` shows the whole list from the feed as well */
      b("g", () => (S.wallEl ? closeWall() : openWall()), "All images");
      b("plus", () => zoomCurrent(1.5), "Zoom in"); b("equal", () => zoomCurrent(1.5), "Zoom in");
      b("minus", () => zoomCurrent(1 / 1.5), "Zoom out");
      b("0", () => zoomCurrent(0), "Reset zoom");
      b("escape", () => {
        if (S.wallEl) closeWall();
        else if (S.infoOpen) closeInfo();
        else nav.back("discover");
      }, "Back");
      b("home", () => jump(0), ""); b("end", () => jump(S.ids.length - 1), "");
      b("shift+.", () => { const r = Math.min(3, playback.speed + 0.25); playback.setSpeed(r); flash(r + "×"); }, "Faster");
      b("shift+,", () => { const r = Math.max(0.25, playback.speed - 0.25); playback.setSpeed(r); flash(r + "×"); }, "Slower");
      keys.push("watch");
    }

    return {
      id: "watch", title: "Watch", icon: "play", route: "/watch", nav: true, order: 30, key: "w", layout: "immersive",
      mount, unmount, update,
      pageTitle: () => "Watch",
      commands: (): FeatureCommand[] => [
        { id: "watch.resume", title: "Watch: resume last feed", icon: "play", run: () => nav.go("watch") },
        { id: "watch.unseen", title: "Watch: unseen shorts", icon: "zap", run: () => { const ids = catalog.query({ kind: "short", state: "unseen", sort: "random", seed: Date.now() % 9999 }).items.map((p) => p.id); if (ids.length) actions.watch(ids, 0, { label: "Unseen shorts" }); } },
        { id: "watch.continue", title: "Watch: continue watching", icon: "clock", run: () => { const ids = catalog.query({ state: "progress" }).items.sort((a, b) => activity.progressAt(b) - activity.progressAt(a)).map((p) => p.id); if (ids.length) actions.watch(ids, 0, { label: "Continue watching" }); else actions.toast("Nothing in progress"); } },
      ],
    };
  });
