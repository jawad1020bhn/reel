/* features.discover — the home screen: a pulse header (greeting-scale type,
   library pulse stats), a bento hero (spotlight feature + two stacked picks,
   ambient-tinted from the artwork), the "Just watched" strip, shelves with
   sentence-case titles incl. the ranked shelf with oversized outline numerals,
   and a quiet footer. */
XR.define("features.discover", ["ui.dom", "ui.icons", "ui.widgets", "ui.rail", "ui.tiles", "ui.postMenu", "ui.keys", "ui.pullToShuffle", "app.ports.platform", "app.catalog", "app.activity", "app.actions", "app.prefs", "app.media", "app.nav", "core.query.engine", "core.display.ambient", "core.events", "core.domain.events", "core.util", "core.i18n"],
  function (dom: DomModule, icons: IconsModule, W: WidgetsModule, railUI: RailModule, tiles: TilesModule, postMenu: PostMenuModule, keys: KeysModule, pullToShuffle: PullToShuffleModule, platform: PlatformPort, catalog: CatalogModule, activity: ActivityModule, actions: ActionsModule, prefs: PrefsModule, media: MediaModule, nav: NavModule, engine: EngineModule, Ambient: AmbientModule, events: { bus: EventBus }, EV: EventsModule, util: UtilModule, i18n: I18nModule) {
    "use strict";
    const t = i18n.t;
    const h = dom.h;
    let host: HTMLElement | null = null;
    let rails: RailHandle<Post>[] = [], offs: (() => void)[] = [];
    let refreshTimer: ReturnType<typeof setTimeout> | 0 = 0;

    /* The page mix is seeded once per page load: a refresh deals a new mix (new
       shelves, new spotlight, new line-ups inside the shelves that stay), while
       browsing away and coming back within the same load keeps the mix you left.
       Pressing R (or pull-to-shuffle) reseeds on demand. */
    const newSeed = (): number => 1 + Math.floor(Math.random() * 2147483646);
    let loadSeed = newSeed();
    function sessionSeed(): number { return loadSeed; }
    function reseed(): number { loadSeed = newSeed(); return loadSeed; }
    function shuffle(): void {
      platform.vibrate?.(6);
      reseed();
      render();
      if (host) host.scrollTo?.({ top: 0, behavior: "smooth" });
      actions.toast("Discover reshuffled");
    }

    const KIND_LABEL: Record<string, string> = { photo: "Photo", carousel: "Album", short: "Short", long: "Long video", gif: "GIF", text: "Post" };
    const isFresh = (p: Post): boolean => Date.now() - (p.savedAt || 0) < 7 * 864e5;

    function render(): void {
      if (!host) return;
      for (const r of rails) r.destroy(); rails = [];
      dom.clear(host);
      if (!catalog.size) { host.appendChild(W.empty({ icon: catalog.source.error ? "alert" : "inbox", title: catalog.source.error ? "Couldn't read data/posts.js" : "Your library is empty", text: catalog.source.error ? catalog.source.error : "Import your X bookmarks export to get started.", action: { label: "Import posts", icon: "upload", run: () => nav.go("import") } })); return; }

      const stats = catalog.stats();
      const page = h("div.discover");
      const seed = sessionSeed();
      const spot = catalog.spotlight({ seed });
      page.appendChild(pulseHeader(stats));
      if (spot) {
        const picks = pickPosts(spot);
        page.appendChild(h("section.bento-hero", billboard(spot), picks.length ? h("aside.pulse-picks", { "aria-label": t("Today's picks") }, picks.map((p) => pickCard(p))) : null));
      }

      const built = catalog.buildRails({ limit: 24, seed });
      /* The log first, when there is one: "what I just watched" is the most personal
         row on the page, and it is the only one the rails cannot build — they read
         the catalog, this reads the visit history. */
      const recent = recentStrip();
      if (recent) page.appendChild(recent);
      page.appendChild(shelfBar(built.length));
      built.forEach((r, i) => page.appendChild(rail(r, i)));
      page.appendChild(foot(stats));
      host.appendChild(page);
    }

    /* -------------------------------------------------------- pulse header -- */
    function pulseHeader(stats: CatalogStats): HTMLElement {
      const hour = new Date().getHours();
      const greet = hour < 12 ? t("Good morning") : hour < 18 ? t("Good afternoon") : t("Good evening");
      let unseen = 0;
      try { unseen = Math.max(0, catalog.query({ state: "unseen", limit: 1 }).total || 0); } catch { unseen = 0; }
      const stat = (v: string, label: string): HTMLElement => h("span.pulse-stat", h("b", v), h("span", label));
      return h("header.pulse-head",
        h("h1.pulse-greet", greet),
        h("p.pulse-stats",
          stat(dom.compact(stats.posts), t("posts")),
          stat(dom.hours(stats.seconds), t("of footage")),
          unseen ? stat(dom.compact(unseen), t("unseen")) : null));
    }
    function pickPosts(spot: Post): Post[] {
      try {
        const pool = catalog.query({ state: "unseen", limit: 8 }).items;
        const alt = pool.length > 1 ? pool : catalog.query({ limit: 8 }).items;
        return alt.filter((p) => p.id !== spot.id && p.media.length).slice(0, 2);
      } catch { return []; }
    }
    function pickCard(post: Post): HTMLElement {
      const kind = catalog.ctx.kindOf(post);
      const m = post.media[0];
      return h("button.pulse-pick", { onclick: () => actions.open([post.id], 0, { label: t("Today's picks") }, prefs.get("tileOpens")), title: `@${post.author.username}` },
        m ? artReveal(h("img.pulse-pick-art", { src: media.poster(m, 640), alt: m?.alt || "", loading: "lazy", decoding: "async" })) : h("div.pulse-pick-art"),
        h("span.pulse-pick-scrim"),
        h("span.pulse-pick-info",
          h("b.pulse-pick-title", headlineOf(post) || KIND_LABEL[kind] || "Post"),
          h("span.pulse-pick-meta", `@${post.author.username} · ${KIND_LABEL[kind] || "Post"}${m?.duration && m.kind !== "photo" ? " · " + dom.duration(m.duration) : ""}`)));
    }

    /* ----------------------------------------------------------- billboard -- */
    /** Fade the hero artwork in once it has pixels (avoids an empty frame flash). */
    function artReveal<T extends HTMLImageElement>(img: T): T {
      const reveal = () => img.classList.add("is-loaded");
      img.addEventListener("load", reveal, { once: true });
      img.addEventListener("error", reveal, { once: true });
      if (img.complete && img.naturalWidth > 0) reveal();
      return img;
    }
    function billboard(post: Post): HTMLElement {
      const m = post.media[0];
      const kind = catalog.ctx.kindOf(post);
      const hasVideo = m && m.kind !== "photo" && m.sources?.length;
      const bg = m ? media.poster(m, 1200) : "";
      const bgDesk = m ? media.still(m, 800, true) : null;
      const bgMob = m ? media.still(m, 412, true) : null;

      /* title treatment: a short headline (first sentence, hashtags stripped) */
      const headline = headlineOf(post) || KIND_LABEL[kind] || "Spotlight";

      /* meta line: @creator • kind • duration • date • likes */
      const meta = h("div.billboard-meta",
        h("b", "@" + post.author.username),
        h("i.dot", "•"), h("span", KIND_LABEL[kind] || "Post"),
        m?.duration && m.kind !== "photo" ? [h("i.dot", "•"), h("span", dom.duration(m.duration))] : [],
        post.createdAt ? [h("i.dot", "•"), h("span", dom.date(post.createdAt))] : [],
        post.metrics.likes ? [h("i.dot", "•"), h("span.billboard-likes", icons.icon("heart", 12, { filled: true }), dom.compact(post.metrics.likes))] : []);

      /* description: only the part the headline did not already say */
      const title = headlineOf(post);
      const descBody = descBodyOf(post, title);
      const clipped = descBody.length > 160;
      const desc = descBody ? h("p.billboard-desc", clipped ? descBody.slice(0, 160).trimEnd() + "…" : descBody) : null;
      const descEl = desc as HTMLElement | null;
      const moreBtn: HTMLElement | null = clipped ? h("button.billboard-more", { onclick: () => {
        const open = document.body.contains(descEl as Node) && (descEl as HTMLElement).classList.toggle("is-open");
        (descEl as HTMLElement).textContent = open ? descBody : descBody.slice(0, 160).trimEnd() + "…";
        (moreBtn as HTMLElement).firstChild!.textContent = open ? t(" Less") : t(" Read more");
      } }, " Read more") : null;

      const open = (mode?: "auto" | "watch" | "viewer"): void => actions.open([post.id], 0, { label: "Spotlight" }, mode || prefs.get("tileOpens"));
      const starBtn = h("button.btn.btn-icon.billboard-star", { title: "Star", "aria-label": "Star", onclick: () => actions.star(post) }, icons.icon("star", 20, { filled: true }));
      const actions_ = h("div.billboard-actions",
        W.btn(kind === "photo" || kind === "carousel" ? "View" : "Play", { icon: "play", kind: "light", onClick: () => open() }),
        W.btn("More info", { icon: "info", kind: "glass", onClick: () => actions.view([post.id], 0, { label: "Spotlight" }) }),
        starBtn);

      /* a genuine state marker instead of a decorative eyebrow: this is the newest unseen post */
      const slateNode = (): HTMLElement => h("p.billboard-slate",
        h("span.billboard-slate-dot", { "aria-hidden": "true" }),
        h("span", t("Spotlight")),
        h("i", { "aria-hidden": "true" }, "·"),
        h("span.billboard-slate-soft", t("newest unseen")));
      const slate = slateNode();
      const content = h("div.billboard-content",
        h("h1.billboard-title", headline),
        meta,
        desc ? h("div.billboard-desc-wrap", desc, moreBtn) : null,
        actions_);

      /* callout, bottom right: when it entered your library (the like count now lives in the meta row) */
      const callout = h("div.billboard-callout", icons.icon("bookmark", 14),
        h("span", post.savedAt ? `${t("Saved")} ${dom.relative(post.savedAt)}` : t("In your library")));

      /* The trailer belongs to the desktop billboard. Phones get a static card
         (styles/editorial.css hides .billboard-frame below 768px), so attaching
         the source there would stream a video nobody sees. */
      let video: HTMLVideoElement | null = null, muteBtn: HTMLElement | null = null;
      const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 768px)") : null;
      const saveData = !!(navigator.connection && navigator.connection.saveData);
      const reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (hasVideo && !saveData && !reduceMotion) {
        const vid: HTMLVideoElement = h("video.billboard-video", { muted: true, loop: true, playsInline: true, preload: "metadata", poster: bg || undefined, "aria-hidden": "true" });
        video = vid;
        const attachTrailer = () => {
          if (!wide || !wide.matches) {
            vid.pause();
            if (vid.getAttribute("src")) { vid.removeAttribute("src"); vid.load(); }
            return;
          }
          if (!vid.getAttribute("src")) {
            const best = [...(catalog.ctx.sources ? catalog.ctx.sources(m) : m.sources)].filter((s) => /^https?:/.test(s.url)).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
            if (best) vid.src = best.url;
          }
          if (vid.getAttribute("src")) vid.play().catch(() => {});
        };
        const onChange = () => {
          /* The billboard is replaced on every post change; drop the listener
             with the node instead of holding a detached <video> forever. */
          if (!vid.isConnected) { (wide as MediaQueryList).removeEventListener("change", onChange); return; }
          attachTrailer();
        };
        wide?.addEventListener?.("change", onChange);
        attachTrailer();
        muteBtn = h("button.billboard-mute", { title: "Unmute trailer", "aria-label": "Unmute trailer", onclick: () => {
          if (!video) return;
          video.muted = !video.muted;
          dom.replace(muteBtn as HTMLElement, icons.icon(video.muted ? "mute" : "volume", 18));
          (muteBtn as HTMLElement).title = video.muted ? "Unmute trailer" : "Mute trailer";
        } }, icons.icon("mute", 18));
      }

      const frame = h("div.billboard-frame",
        video || (bg ? artReveal(h("img.billboard-art", { src: bg, srcset: bgDesk?.srcset || undefined, sizes: bgDesk?.sizes || undefined, alt: m?.alt || "", draggable: false, fetchpriority: wide?.matches ? "high" : "low", decoding: "async" })) : h("div.billboard-art")),
        h("div.billboard-scrim-x"),
        h("div.billboard-vignette"),
        slate, content, callout, muteBtn);

      /* mobile: compact artwork, one clear primary action, details on demand */
      const mobile = h("div.bb-mobile",
        h("div.bb-mobile-card",
          bg ? artReveal(h("img.bb-mobile-art", { src: bg, srcset: bgMob?.srcset || undefined, sizes: bgMob?.sizes || undefined, alt: m?.alt || "", draggable: false, fetchpriority: wide?.matches ? "low" : "high", decoding: "async" })) : h("div.bb-mobile-art"),
          h("div.bb-mobile-scrim"),
          slateNode(),
          h("div.bb-mobile-info",
            h("h1.bb-mobile-title", headline),
            h("div.bb-mobile-meta", h("b", "@" + post.author.username), h("i.dot", "•"), h("span", KIND_LABEL[kind] || "Post"), m?.duration && m.kind !== "photo" ? [h("i.dot", "•"), h("span", dom.duration(m.duration))] : []),
            descBody ? h("p.bb-mobile-desc", descBody) : null,
            h("div.bb-mobile-actions",
              W.btn(kind === "photo" || kind === "carousel" ? "View" : "Play", { icon: "play", kind: "light", onClick: () => open() }),
              W.iconBtn("info", "More info", () => actions.view([post.id], 0, { label: "Spotlight" }), { cls: "bb-mobile-details" })))));

      const section = h("section.billboard", frame, mobile);
      if (bg) dominantColor(bg).then((rgb) => { if (rgb) section.style.setProperty("--ambient", rgb); });
      return section;
    }

    /** The part of the caption the headline did not already say; a bare tag is not a caption. */
    function descBodyOf(post: Post, title: string): string {
      const text = (post.text || "").trim();
      const base = String(title || "").replace(/…$/, "").trim();
      let body = text;
      if (base && body.toLowerCase().startsWith(base.toLowerCase())) body = body.slice(base.length).trim();
      body = body.replace(/^[-—–:;,.\s]+/, "").trim();
      return body.length >= 24 ? body : "";
    }

    /** Banner title: always the first 3 words of the caption (hashtags stripped). */
    function headlineOf(post: Post): string {
      const clean = (post.text || "").replace(/#[\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim();
      if (!clean) return "";
      const words = clean.split(/\s+/).filter(Boolean);
      return words.slice(0, 3).join(" ");
    }

    /** Ambient tint of the artwork: one tiny sample, cached by URL in
        core.display.ambient, darkened to a flat field colour. */
    function dominantColor(url: string): Promise<string> {
      return new Promise((resolve) => {
        try {
          const im = new Image();
          im.crossOrigin = "anonymous";
          im.onload = () => {
            try {
              const c = document.createElement("canvas"); c.width = 10; c.height = 7;
              const x = c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
              x.drawImage(im, 0, 0, 10, 7);
              resolve(Ambient.ambientFor(url, x.getImageData(0, 0, 10, 7).data));
            } catch { resolve(""); }
          };
          im.onerror = () => resolve("");
          im.src = url;
        } catch { resolve(""); }
      });
    }

    /* ------------------------------------------------------- recent strip -- */
    /* A horizontal minute-by-minute rail of the posts watched most recently, in the
       order they were watched. It is not a shelf of recommendations: tapping resumes
       the post where it stopped. */
    function recentStrip(): HTMLElement | null {
      const visits = activity.recentWatches(14)
        .map((e): HistoryEntry & { post: Post | null } => ({ ...e, post: catalog.post(e.id) }))
        .filter((e): e is HistoryEntry & { post: Post } => !!e.post && !!e.post.media.length);
      if (visits.length < 2) return null;
      const ids = visits.map((e) => e.post.id);
      return h("section.recent-strip", { "aria-label": "Just watched" },
        h("header.recent-head",
          h("h2.recent-title", t("Just watched")),
          h("div.recent-acts",
            h("button.recent-act", { onclick: () => nav.go("history"), title: "Open History" }, icons.icon("clock", 14), h("span", t("All history")))),
        ),
        h("div.recent-track", { role: "list" }, visits.map((e, i) => {
          const p = e.post, m = p.media[0];
          const ratio = e.ratio || 0;
          return h("button.recent-item", { role: "listitem", onclick: () => actions.watch(ids, i, { label: "Just watched" }), title: `@${p.author.username} · ${dom.relative(e.at)}` },
            h("span.recent-art",
              media.lazy(h("img", { alt: "", loading: "lazy", decoding: "async" }), media.thumb(m, 220)),
              h("span.recent-kind", icons.icon(catalog.ctx.kindOf(p) === "photo" ? "image" : "play", 12)),
              /* the thumb of the visit: how much of the clip played */
              h("span.recent-bar", h("span.recent-bar-fill", { style: { width: Math.round(Math.max(ratio, e.ms > 1200 ? 0.08 : 0.02) * 100) + "%" } }))),
            h("span.recent-meta",
              h("b", "@" + p.author.username),
              h("span.recent-when", dom.relative(e.at))));
        })));
    }

    /* ---------------------------------------------------------------- rails -- */
    /** Thin bar above the shelves: how many are on this mix. */
    function shelfBar(n: number): HTMLElement {
      return h("div.discover-bar",
        h("p.discover-bar-note", t("{n} shelves picked for this visit", { n })));
    }

    function rail(r: Rail, railIndex = 99): HTMLElement {
      const ids = r.items.map((p) => p.id);
      /* above the fold: the first row of the first two shelves fetches at high priority
         so thumbnails land before the billboard trailer starts streaming */
      const hot = railIndex < 2;
      const title = t(r.title, r.params), hint = r.hint ? t(r.hint, r.hintParams) : "";
      const acts = [];
      if (r.watchable) acts.push({ label: "Watch", icon: "play", run: () => actions.watch(ids, 0, { label: title, spec: r.spec }) });
      if (r.spec && !r.specDisabled) acts.push({ label: "Explore all", icon: "grid", run: () => actions.goLibrary(engine.toParams(r.spec as QuerySpec)), title: "Open in Library" });
      const ranked = r.layout === "rank";

      const api = railUI.createRail({
        id: r.id, title, hint, size: r.layout === "wide" ? "wide" : ranked ? "rank" : "",
        actions: acts,
        /* shelves build their tiles when they approach the viewport: Discover mounts
           in one frame instead of allocating ~200 cards up front */
        items: r.items, lazy: true, skeleton: ranked ? 5 : 7,
        render: (post, i) => ranked ? rankCard(post, i, { ids, label: title })
          : tiles.make(post, {
            ids, index: i, label: title,
            width: r.layout === "wide" ? 320 : 260,
            shape: "wide",
            tag: (r.id === "recent" || r.id === "fresh") && isFresh(post) ? "NEW" : "",
            priority: hot && i < 5,
          }),
      });
      rails.push(api);
      return api.el;
    }

    /* ranked Top-10 card: giant gradient numeral + portrait poster */
    function rankCard(post: Post, i: number, { ids, label }: { ids: string[]; label: string }): MasonryItem & { post: Post } {
      const tone = i === 0 ? "1" : i < 3 ? "2" : "3";
      const tile = tiles.make(post, { ids, index: i, label, width: 167, shape: "poster", priority: i < 5 });
      return { el: h("div.rank-card", h("span.rank-num", { "data-tone": tone, "aria-hidden": "true" }, String(i + 1)), h("div.rank-tile", tile.el)), post, update: tile.update.bind(tile), destroy: () => tile.destroy() };
    }

    /* --------------------------------------------------------------- footer -- */
    function foot(stats: CatalogStats): HTMLElement {
      return h("footer.foot",
        h("div.foot-hairline"),
        h("div.foot-in",
          h("div.foot-brand", icons.icon("bookmark", 18), h("span.foot-word", "saves")),
          h("p.foot-meta",
            `${dom.compact(stats.posts)} ${t("posts")} · ${dom.compact(stats.videos)} ${t("videos")} · ${dom.hours(stats.seconds)} ${t("of footage")} · ${stats.collections} ${t("collections")}`),
          h("p.foot-note", t("Local-first — everything stays in this browser. Nothing is sent anywhere.")),
          h("p.foot-copy", "saves © 2026")));
    }

    function scheduleRefresh(): void { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => { if (host) { for (const r of rails) r.each((t2) => t2.update && t2.update()); } }, 150); }

    return {
      id: "discover", title: "Discover", icon: "compass", route: "/discover", nav: true, order: 10, key: "d",
      mount(outlet: HTMLElement): void {
        host = outlet;
        render();
        keys.bind("discover", "r", () => shuffle(), { desc: "Shuffle Discover" });
        keys.push("discover");
        offs = [
          pullToShuffle.attach(outlet, shuffle),
          events.bus.on(EV.ACTIVITY_CHANGED, ({ kind }) => { if (kind === "bulk" || kind === "hide") render(); else scheduleRefresh(); }),
          events.bus.on(EV.DATASET_CHANGED, render),
          events.bus.on(EV.PREFS_CHANGED, ({ patch }) => { if (["tileShape", "tileInfo", "blur", "seenDim", "shortMaxSeconds", "hideSensitive"].some((k) => k in patch)) render(); }),
        ];
      },
      unmount(): void { for (const off of offs) off(); offs = []; keys.pop("discover"); keys.unbindScope("discover"); for (const r of rails) r.destroy(); rails = []; host = null; },
      commands: (): FeatureCommand[] => [
        { id: "discover.shuffle", title: "Shuffle play", hint: "Random posts in Watch", icon: "shuffle", run: () => actions.shufflePlay() },
        { id: "discover.refresh", title: "Reshuffle Discover", hint: "New shelves and a new spotlight", icon: "shuffle", run: shuffle },
      ],
    };
  });
