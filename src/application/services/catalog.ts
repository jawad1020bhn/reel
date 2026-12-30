/* app.catalog — the in-memory library: posts, media, creators, indexes, queries.
   It owns nothing about *where* data comes from (see app.importer) or what the
   user did with it (see app.activity); it composes both into query results.

   Two lists: `all` holds every loaded post (X and Reddit); `posts` is the shown subset,
   after the Settings toggles Show X posts / Show Reddit posts. Every query, rail and
   count reads `posts`, so hiding a source is one filter here. Toggling rebuilds the
   indexes from `all`, so nothing is re-imported or lost. */
XR.define("app.catalog", ["core.domain.model", "core.util", "core.events", "core.domain.events", "app.activity", "app.prefs", "app.unreachable"],
  function (model: ModelModule, util: UtilModule, events: { bus: EventBus }, EV: EventsModule, activity: ActivityModule, prefs: PrefsModule, unreachable: UnreachableModule) {
    "use strict";

    /* The query engine and the rail builder are not constructor dependencies any more.
       They are only ever needed when a screen actually queries or builds shelves — which is
       always a lazy feature (Discover, Library, Creators, Collections, Watch) loading them
       with its own chunk — so resolving them here keeps ~48K of the query stack off the
       eager chain instead of parsing it on every first paint. */
    const engine = (): EngineModule => XR.resolve("core.query.engine");
    const rails = (): RailsModule => XR.resolve("core.ranking.rails");

    const state: CatalogState = {
      all: [], posts: [], byId: new Map(), mediaById: new Map(),
      creators: new Map(), months: [], savedMonths: [], hashtags: new Map(),
      /** postId → ids sharing the same media */
      dupOf: new Map(), dupGroups: [],
      source: { id: "none", label: "No data", count: 0, loadedAt: 0, fingerprint: "" },
      ready: false,
    };

    /* ------------------------------------------------------------- ctx -- */
    /** The context object core.query needs to evaluate user state. */
    const ctx: CatalogContext = {
      kindOf: (p: Post) => model.kindOf(p, prefs.get("shortMaxSeconds")),
      duration: (p: Post) => model.duration(p),
      isSeen: (id: string) => activity.isSeen(id),
      isStarred: (id: string) => activity.isStarred(id),
      isHidden: (id: string) => activity.isHidden(id) || (prefs.get("hideSensitive") && !!state.byId.get(id)?.flags.sensitive),
      inCollection: (cid: string, id: string) => activity.inCollection(cid, id),
      isUnavailable: (id: string) => activity.isUnavailable(id),
      /* Out of the feeds when a scan found the media unreachable AND the user asked to keep
         those out (app.unreachable owns both halves). Distinct from isUnavailable, which is
         the older poster-only health mark and only ever demotes. */
      isExcluded: (id: string) => unreachable.isExcluded(id),
      isDuplicate: (id: string) => state.dupOf.has(id),
      progressOf: (p: Post) => activity.progressOf(p),
      progressAt: (p: Post) => activity.progressAt(p),
      creatorAffinity: () => activity.creatorAffinity(),
      /* learned ranking signals for the smart shuffle (see core.query.engine smartShuffle) */
      signals: {
        /* "Learn from my history" off = neutral signals, i.e. the plain weighted shuffle */
        get mode() { return prefs.get("shuffleMode") || "balanced"; },
        attentionOf: (id: string) => (prefs.get("shuffleLearn") === false ? 0 : activity.attentionOf(id)),
        skipRateOf: (id: string) => (prefs.get("shuffleLearn") === false ? 0 : activity.dwellStats(id)?.skipRate || 0),
        /* signed, time-decayed creator score — see activity.creatorSignalOf */
        affinityOf: (user: string) => (prefs.get("shuffleLearn") === false ? 0 : activity.creatorSignalOf(user)),
        lastDeck: () => (prefs.get("shuffleLearn") === false ? null : activity.lastDeck()?.ids || null),
        sessionSeen: null as string[] | null,   // set by the Library (`withSessionSeen`), which owns this session's history
      },
      /* editorial signals for the Discover rail builder */
      collections: () => activity.collections(),
      hashtags: (n: number) => topHashtags(n),
      months: () => state.months,
      savedMonths: () => state.savedMonths,
      recentlyOpened: (n: number = 12) => activity.recentOpens(n).map((id) => state.byId.get(id)).filter((p): p is Post => !!p),
      related: (id: string, n?: number) => related(id, n),
    };

    /* ----------------------------------------------------------- index -- */
    let loadVersion = 0;
    const INDEX_CHUNK = 800;
    const yieldToMain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

    /** Build indexes off to the side, then publish them atomically. Very large libraries
        yield between chunks so the browser can paint the splash and process input; if a
        newer library load starts, the older build quietly abandons its partial maps. */
    /** Whether a post's site is switched on in Settings. Only an explicit `false` hides it.
        Reddit has one sub-switch: "Images only" keeps its photos and galleries and drops
        every Reddit post that carries a video. X is never affected by it. */
    const isShown = (p: Post): boolean => {
      if (p.platform !== "reddit") return prefs.get("showX") !== false;
      if (prefs.get("showReddit") === false) return false;
      return !(prefs.get("redditImagesOnly") === true && model.hasVideo(p));
    };

    async function load(input: Post[], source: DatasetSource): Promise<DatasetSource | null> {
      const version = ++loadVersion;
      const posts = input.filter(isShown);
      const shouldYield = posts.length >= 3000;
      const byId = new Map<string, Post>(), mediaById = new Map<string, Media>(), creators = new Map<string, Creator>(), hashtags = new Map<string, number>();
      const months = new Map<string, number>(), savedMonths = new Map<string, number>();
      for (let i = 0; i < posts.length; i++) {
        const p = posts[i];
        if (!p.haystack) p.haystack = model.haystack(p);
        byId.set(p.id, p);
        for (const m of p.media) mediaById.set(m.id, m);
        const u = p.author.username;
        let c = creators.get(u);
        if (!c) { c = { username: u, name: p.author.name, avatar: p.author.avatar, id: p.author.id, platform: p.platform || "x", count: 0, videos: 0, photos: 0, lastSavedAt: 0, likes: 0, ids: [] }; creators.set(u, c); }
        c.count++; c.ids.push(p.id); c.likes += p.metrics.likes;
        if (c.platform !== (p.platform || "x")) c.platform = "x";  // same handle on both sites: profile link falls back to X
        if (model.hasVideo(p)) c.videos++; else if (p.media.length) c.photos++;
        if (p.savedAt > c.lastSavedAt) { c.lastSavedAt = p.savedAt; c.avatar = p.author.avatar || c.avatar; c.name = p.author.name || c.name; }
        for (const t of p.hashtags) hashtags.set(t, (hashtags.get(t) || 0) + 1);
        const mk = util.monthKey(p.createdAt); if (mk) months.set(mk, (months.get(mk) || 0) + 1);
        const sk = util.monthKey(p.savedAt); if (sk) savedMonths.set(sk, (savedMonths.get(sk) || 0) + 1);
        if (shouldYield && (i + 1) % INDEX_CHUNK === 0 && i + 1 < posts.length) {
          await yieldToMain();
          if (version !== loadVersion) return null;
        }
      }
      const toList = (map: Map<string, number>): MonthCount[] => [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, count]) => ({ key, count, label: monthLabel(key) }));
      const duplicates = await indexDuplicates(posts, version, shouldYield);
      if (!duplicates || version !== loadVersion) return null;
      Object.assign(state, {
        all: input, posts, byId, mediaById, creators, hashtags,
        months: toList(months), savedMonths: toList(savedMonths),
        dupOf: duplicates.dupOf, dupGroups: duplicates.dupGroups,
        source: { ...source, count: posts.length, loadedAt: Date.now() }, ready: true,
      });
      railsGen++; railCache = null;
      events.bus.emit(EV.DATASET_CHANGED, { source: state.source, count: posts.length });
      return state.source;
    }
    /** Duplicate = different posts carrying the same media (reposts/quotes of the same clip). */
    async function indexDuplicates(posts: Post[], version: number, shouldYield: boolean): Promise<{ dupOf: Map<string, string[]>; dupGroups: string[][] } | null> {
      const byMedia = new Map<string, Set<string>>();
      const keyOf = (m: Media): string => (m.sources?.[0]?.url || m.thumb || m.poster || "").replace(/\?.*$/, "").replace(/\/\d+x\d+\//, "/");
      for (let i = 0; i < posts.length; i++) {
        const p = posts[i];
        for (const m of p.media) { const k = keyOf(m); if (!k) continue; if (!byMedia.has(k)) byMedia.set(k, new Set()); byMedia.get(k)!.add(p.id); }
        if (shouldYield && (i + 1) % INDEX_CHUNK === 0 && i + 1 < posts.length) {
          await yieldToMain();
          if (version !== loadVersion) return null;
        }
      }
      const dupOf = new Map(), dupGroups = [];
      let i = 0;
      for (const set of byMedia.values()) {
        if (set.size >= 2) {
          const ids = [...set];
          dupGroups.push(ids);
          for (const id of ids) dupOf.set(id, ids);
        }
        i++;
        if (shouldYield && i % INDEX_CHUNK === 0 && i < byMedia.size) {
          await yieldToMain();
          if (version !== loadVersion) return null;
        }
      }
      return { dupOf, dupGroups };
    }
    /** Smart shuffle over an arbitrary list (used by "shuffle play"). Honours opts.limit. */
    const shuffle = (posts: Post[], { seed = 1, limit = 0 }: { seed?: number; limit?: number } = {}): Post[] => {
      const deck = engine().smartShuffle(posts, seed, ctx);
      return limit > 0 ? deck.slice(0, limit) : deck;
    };
    /**
     * The seed a smart deck should use on mount. With "New deck on reload" off — or when
     * the deck dealt earlier today is still the freshest — reopening the app resumes the
     * same order instead of dealing a new one, so a mid-scroll reload does not lose a place.
     */
    function resumeSeed(seed: number): number {
      const deck = activity.lastDeck();
      if (!deck || !deck.seed) return seed;
      if (prefs.get("shuffleFreshDeck") !== false && !sameDay(deck.at, Date.now())) return seed;
      return deck.seed;
    }
    const sameDay = (a: number, b: number): boolean => {
      if (!a || !b) return false;
      const x = new Date(a), y = new Date(b);
      return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
    };
    /** A ctx view whose smart shuffle also knows which posts this session already showed.
        The Library owns that list (it survives in-page navigation but not a reload). */
    const withSessionSeen = (ids: string[] | null): CatalogContext => ({ ...ctx, signals: { ...ctx.signals, sessionSeen: ids || null } });
    const duplicatesOf = (id: string): string[] => (state.dupOf.get(id) || []).filter((x) => x !== id);
    function monthLabel(key: string): string {
      const [y, m] = key.split("-").map(Number);
      return `${util.MONTHS[m - 1]} ${y}`;
    }

    /* --------------------------------------------------------- queries -- */
    const query = (spec: QuerySpec, useCtx?: CatalogContext) => engine().run(state.posts, spec, useCtx || ctx);
    const facets = () => engine().facets(state.posts, ctx);
    const describe = (spec: QuerySpec): string => engine().describe(spec);
    const post = (id: string): Post | null => state.byId.get(String(id)) || null;
    const media = (id: string): Media | null => state.mediaById.get(id) || null;
    const postsByIds = (ids: string[]): Post[] => ids.map((id) => state.byId.get(id)).filter((p): p is Post => !!p);
    const creator = (username: string): Creator | null => state.creators.get(String(username || "").replace(/^@/, "")) || null;
    function creators(sort: "count" | "recent" | "name" = "count"): Creator[] {
      const list = [...state.creators.values()];
      if (sort === "recent") list.sort((a, b) => b.lastSavedAt - a.lastSavedAt);
      else if (sort === "name") list.sort((a, b) => a.username.localeCompare(b.username));
      else list.sort((a, b) => b.count - a.count || b.lastSavedAt - a.lastSavedAt);
      return list;
    }
    const topHashtags = (n: number = 30): Array<[string, number]> => [...state.hashtags.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    /* A page is 29 full-library queries: cache it on data generation, seed, shape and the
       seen/starred/progress tallies its queries filter on (rails rounds `now` itself). */
    let railsGen = 0;
    let railCache: { key: string; rails: Rail[] } | null = null;
    const buildRails = (opts: { now?: number; seed?: number; limit?: number; count?: number } = {}): Rail[] => {
      const key = [railsGen, opts.seed, opts.limit, opts.count, tallies()].join("|");
      if (railCache?.key === key) return railCache.rails;
      return (railCache = { key, rails: rails().build(state.posts, ctx, opts) }).rails;
    };
    const spotlight = (opts?: { seed?: number }): Post | null => rails().spotlight(state.posts, ctx, opts);

    /* Seen/starred/progress/collection counts: rails filter on them, so a change must
       drop the cached page. O(keys), unlike a per-post pass over the library. */
    const tallies = () => { const c = activity.counts(); return [c.seen, c.starred, c.progress, c.collections].join(":"); };

    /** Loaded posts per site, ignoring the Settings toggles (for Settings counts). */
    function countByPlatform() {
      let x = 0, reddit = 0;
      for (const p of state.all) { if (p.platform === "reddit") reddit++; else x++; }
      return { x, reddit };
    }

    /** Headline numbers for Discover footer and Insights. */
    function stats(): CatalogStats {
      let videos = 0, photos = 0, gifs = 0, carousels = 0, seconds = 0, textOnly = 0, likes = 0, shorts = 0, longs = 0;
      for (const p of state.posts) {
        if (!p.media.length) { textOnly++; continue; }
        if (p.media.length > 1) carousels++;
        const k = ctx.kindOf(p);
        if (k === "short") shorts++; if (k === "long") longs++;
        for (const m of p.media) {
          if (m.kind === "video") { videos++; seconds += m.duration; }
          else if (m.kind === "gif") gifs++;
          else photos++;
        }
        likes += p.metrics.likes;
      }
      const a = activity.counts();
      return { posts: state.posts.length, withMedia: state.posts.length - textOnly, textOnly, videos, photos, gifs, carousels, shorts, longs, seconds, likes, creators: state.creators.size, seen: a.seen, starred: a.starred, hidden: a.hidden, progress: a.progress, collections: a.collections };
    }

    /** Neighbouring posts of the same media kind for "more like this". */
    function related(postId: string, limit: number = 12): Post[] {
      const p = post(postId); if (!p) return [];
      const kind = ctx.kindOf(p);
      const same = state.posts.filter((x) => x.id !== p.id && x.media.length && !ctx.isHidden(x.id) && (x.author.username === p.author.username || x.hashtags.some((t) => p.hashtags.includes(t))));
      const sameKind = same.filter((x) => ctx.kindOf(x) === kind);
      return util.uniq([...sameKind, ...same]).slice(0, limit);
    }

    /* Re-filter when a site is switched on or off in Settings, or Reddit's "Images only"
       sub-switch changes. Only those three keys matter. */
    const visibilityKey = () => `${prefs.get("showX") !== false}|${prefs.get("showReddit") !== false}|${prefs.get("redditImagesOnly") === true}`;
    let shownKey = visibilityKey();
    events.bus.on(EV.PREFS_CHANGED, () => {
      const key = visibilityKey();
      if (key === shownKey) return;
      shownKey = key;
      if (state.ready) load(state.all, state.source).catch(() => {});
    });

    return {
      load, query, facets, describe, post, media, postsByIds, creator, creators, topHashtags, buildRails, spotlight, stats, related, ctx, withSessionSeen, duplicatesOf, shuffle, resumeSeed, countByPlatform,
      get dupGroups() { return state.dupGroups; },
      /** Shown posts (after the Settings toggles). */
      get posts() { return state.posts; },
      /** Every loaded post, including hidden sites. Used for imports, exports and deletes. */
      get all() { return state.all; },
      get months() { return state.months; },
      get savedMonths() { return state.savedMonths; },
      get source() { return state.source; },
      get ready() { return state.ready; },
      get size() { return state.posts.length; },
    };
  });
