/* app.actions — the verbs every surface shares (tile menus, viewer, watch, palette).
   Keeping them here means a feature never needs to know how another feature works:
   "watch these" just sets the feed context and navigates. */
XR.define("app.actions", ["app.activity", "app.catalog", "app.feedContext", "app.nav", "app.media", "app.ports.platform", "core.domain.model", "core.events", "core.domain.events"],
  function (activity: ActivityModule, catalog: CatalogModule, feed: FeedContextModule, nav: NavModule, media: MediaModule, platform: PlatformPort, model: ModelModule, events: { bus: EventBus }, EV: EventsModule) {
    "use strict";
    const toast = (message: string, kind: "info" | "success" | "error" = "info", extra?: { icon?: string; timeout?: number; action?: { label: string; run(): void } }): void => { events.bus.emit(EV.TOAST, { message, kind, ...extra }); };

    function star(post: Post): boolean { const on = activity.toggleStar(post.id); toast(on ? "Starred" : "Star removed", "success", { icon: "star", timeout: 1400 }); return on; }
    function hide(post: Post): boolean {
      const on = activity.toggleHidden(post.id);
      toast(on ? "Hidden from your library" : "Post restored", "info", { timeout: 4000, action: on ? { label: "Undo", run: () => activity.toggleHidden(post.id, false) } : undefined });
      return on;
    }
    const openOnX = (post: Post): void => platform.openExternal(post.url);
    /** Menu label for opening the original post on the site it came from. */
    const openLabel = (post: Post): string => `Open on ${model.platformLabel(post)}`;
    async function copyLink(post: Post): Promise<void> { const ok = await platform.copy(post.url); toast(ok ? "Link copied" : "Couldn't copy — " + post.url, ok ? "success" : "error"); }
    async function copyText(post: Post): Promise<void> { const ok = await platform.copy(post.rawText || post.text); toast(ok ? "Caption copied" : "Couldn't copy", ok ? "success" : "error"); }
    const canShare = (): boolean => typeof platform.canShare === "function" ? platform.canShare() : false;
    async function share(post: Post): Promise<boolean> {
      const url = post.url || "";
      const data = { title: post.author?.name ? `${post.author.name} on ${model.platformLabel(post)}` : "saves", text: post.text ? post.text.slice(0, 280) : "", url };
      const ok = await platform.share(data);
      /* A cancelled share sheet also resolves false; only fall back when the API is absent. */
      if (!ok && !canShare()) { const copied = await platform.copy(url); toast(copied ? "Link copied" : "Couldn't share", copied ? "success" : "error"); }
      return ok;
    }
    function download(post: Post, index: number = 0): void { const m = post.media[index] || post.media[0]; if (m) media.open(m); }

    /** Watch a list starting at index: feed context + navigate. */
    function watch(ids: string[], index: number = 0, meta: { label?: string; spec?: QuerySpec | null; origin?: string } = {}): void { feed.set(ids, index, meta); nav.go("watch"); }
    function view(ids: string[], index: number = 0, meta: { label?: string; spec?: QuerySpec | null; origin?: string } = {}): void { events.bus.emit(EV.VIEWER_OPEN, { ids, index, ...meta }); }
    /** Opens a tile: "viewer" | "watch" | "auto". Auto = each player gets what it is
        best for: video posts (short, long, gif) continue into the Watch feed;
        photos and albums open the Viewer theatre for browsing. */
    function open(ids: string[] | string, index: number = 0, meta: { label?: string; spec?: QuerySpec | null; origin?: string } = {}, prefOpens?: "auto" | "watch" | "viewer"): void {
      /* A single id is accepted for convenience but a player surface needs the list. */
      const list = Array.isArray(ids) ? ids : [ids];
      const pref = prefOpens || "auto";
      if (pref === "watch") return watch(list, index, meta);
      if (pref === "viewer") return view(list, index, meta);
      const post = catalog.post(list[index]);
      const kind = post ? model.kindOf(post) : "photo";
      return (kind === "short" || kind === "long" || kind === "gif") ? watch(list, index, meta) : view(list, index, meta);
    }

    const goCreator = (username: string): void => nav.go("creators", { user: username });
    const goTag = (tag: string): void => nav.go("library", {}, { q: "#" + tag });
    const goCollection = (id: string): void => nav.go("collections", { id });
    const goLibrary = (query: Record<string, string> = {}): void => nav.go("library", {}, query);

    /** Ask the user which collection(s) to add posts to. Emits COLLECTION_PICK for the UI to answer. */
    function addToCollection(postIds: string | string[]): void { events.bus.emit(EV.COLLECTION_PICK, { ids: Array.isArray(postIds) ? postIds : [postIds] }); }

    /* Shuffle play uses the same learned order as the Library (smart shuffle), so Watch
       and the grid agree on what "shuffle" means: unseen first, dwell/skip aware, creator
       spread, and the previous deck's opening demoted. The seed is fresh every press. */
    function shufflePlay(limit: number = 200, spec: QuerySpec = {}): void {
      const seed = 1 + Math.floor(Math.random() * 2147483646);
      const picked = catalog.query({ kind: "all", ...spec, sort: "smart", seed, limit }).items;
      if (!picked.length) return toast("Nothing to play yet");
      watch(picked.map((p) => p.id), 0, { label: "Smart shuffle", spec: { ...spec, sort: "smart", seed } });
    }

    return { star, hide, openOnX, openLabel, copyLink, copyText, canShare, share, download, watch, view, open, goCreator, goTag, goCollection, goLibrary, addToCollection, shufflePlay, toast };
  });
