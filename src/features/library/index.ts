/* features.library — the full archive as a filterable, windowed masonry grid.
   State lives in the URL (#/library?kind=short&state=unseen&q=…) so views are
   shareable between sessions and the back button just works. */
XR.define("features.library", ["ui.dom", "ui.icons", "ui.widgets", "ui.masonry", "ui.tiles", "ui.menu", "ui.dialog", "ui.keys", "ui.pullToShuffle", "app.catalog", "app.activity", "app.actions", "app.prefs", "app.nav", "app.ports.platform", "core.query.engine", "core.events", "core.domain.events", "core.util"],
  function (dom: DomModule, icons: IconsModule, W: WidgetsModule, masonryUI: MasonryModule, tiles: TilesModule, menu: MenuModule, dialog: DialogModule, keys: KeysModule, pullToShuffle: PullToShuffleModule, catalog: CatalogModule, activity: ActivityModule, actions: ActionsModule, prefs: PrefsModule, nav: NavModule, platform: PlatformPort, engine: EngineModule, events: { bus: EventBus }, EV: EventsModule, util: UtilModule) {
    "use strict";
    const h = dom.h;
    /** The toolbar controls are built once and then only synced, so they are kept. */
    interface LibEls {
      page?: HTMLElement;
      toolbar?: HTMLElement;
      chips?: HTMLElement;
      gridHost?: HTMLElement;
      bulkBar?: HTMLElement;
      search?: HTMLInputElement;
      sort?: HTMLSelectElement;
      filterBtn?: HTMLButtonElement;
      filterCount?: HTMLElement;
      sortFlag?: HTMLElement;
    }
    interface LibState {
      host: HTMLElement | null;
      spec: NormalizedSpec;
      result: QueryResult;
      grid: MasonryHandle<Post, TileHandle> | null;
      els: LibEls;
      offs: (() => void)[];
      queryTimer: ReturnType<typeof setTimeout> | 0;
      empty: HTMLElement | null;
      sel: { on: boolean; set: Set<string>; last: number };
      ids: string[];
    }
    /* `ids` is filled by the first runQuery; the cast keeps the literal the same shape
       it always had (no ids key at mount time). */
    const S = { host: null, spec: engine.normalizeSpec({}), result: { items: [], total: 0 }, grid: null, els: {}, offs: [], queryTimer: 0, empty: null, sel: { on: false, set: new Set(), last: -1 } } as unknown as LibState;

    const KIND_CHIPS: [string, string, string][] = [["all", "All", "grid"], ["video", "Videos", "play"], ["short", "Shorts", "zap"], ["long", "Long", "film"], ["photo", "Photos", "image"], ["carousel", "Albums", "layers"], ["gif", "GIFs", "gif"]];
    const STATE_CHIPS: [string, string, string][] = [["unseen", "Unseen", "eye"], ["starred", "Starred", "star"], ["progress", "In progress", "clock"], ["seen", "Seen", "check"], ["hidden", "Hidden", "eyeOff"]];
    const SORT_OPTIONS: [string, string][] = [["smart", "Smart shuffle"], ["saved", "Recently saved"], ["newest", "Newest posted"], ["oldest", "Oldest posted"], ["likes", "Most liked"], ["views", "Most viewed"], ["longest", "Longest"], ["shortest", "Shortest"], ["creator", "By creator"], ["random", "Shuffled"]];
    /* Compact labels for the toolbar flag; the full name lives in the aria-label. */
    const SORT_SHORT: Record<string, string> = { saved: "Recent", newest: "Newest", oldest: "Oldest", likes: "Liked", views: "Viewed", longest: "Longest", shortest: "Shortest", creator: "Creator", random: "Random" };
    /* Everything the Filters sheet owns: the badge counts exactly these and nothing
       else — the search box shows its own state on the page, so q never inflates it. */
    const SHEET_FILTERS = ["kind", "state", "creator", "month", "savedMonth"];

    const setSpec = (patch: QuerySpec, { replace = true }: { replace?: boolean } = {}): void => nav.setQuery(engine.toParams({ ...S.spec, ...patch }), { replace });

    /* Default order: a smart shuffle. Every page load deals a fresh deck — including a
       refresh that lands on a URL still carrying an old ?seed= (from the Shuffle button,
       the sort menu or a saved view) — while moving around the app and coming back within
       the same load keeps the deck you left (scroll restore + back button still make
       sense). Non-shuffle sorts (?sort=newest etc.) always win, refresh included. */
    const newSeed = (): number => 1 + Math.floor(Math.random() * 2147483646);
    const LOAD_SEED = newSeed();
    let firstMount = true;
    // Keep only the last visited view: no private library copies in persistent storage.
    let resume: { key: string; spec: NormalizedSpec; ids: string[] } | null = null;
    const queryKey = (query: Record<string, string>): string => JSON.stringify(Object.entries(query || {}).sort(([a], [b]) => a.localeCompare(b)));
    let activeQueryKey = "";
    const specFrom = (query: Record<string, string>, { freshDeck = false }: { freshDeck?: boolean } = {}): NormalizedSpec => {
      const spec = engine.fromParams(query);
      /* preference: keep one deck across reloads (off) or deal a new one every load (on) */
      const mayDeal = freshDeck && prefs.get("shuffleFreshDeck") !== false;
      if (mayDeal && (spec.sort === "smart" || spec.sort === "random")) {
        spec.seed = newSeed();
      } else if (query.sort === undefined && !spec.q) {
        spec.sort = "smart";
        /* A reload mid-scroll should not lose the order: when "New deck on reload" is off,
           resume the deck dealt earlier today instead of inventing a seed */
        spec.seed = catalog.resumeSeed(spec.seed || LOAD_SEED);
      } else if (spec.sort === "smart" && !spec.seed) {
        spec.seed = catalog.resumeSeed(LOAD_SEED);
      }
      return spec;
    };

    /* ------------------------------------------------------------ render -- */
    function mount(outlet: HTMLElement, route: Route): void {
      S.host = outlet;
      activeQueryKey = queryKey(route.query);
      const back = resume && resume.key === activeQueryKey ? resume : null;
      const returning = !!back;
      S.spec = back ? { ...back.spec } : specFrom(route.query, { freshDeck: firstMount });
      firstMount = false;
      const page = h("div.library");
      const toolbar = h("div.lib-toolbar");
      const chips = h("div.lib-chips");
      const gridHost = h("div.lib-grid");
      const bulkBar = buildBulkBar();
      /* No visible page-head: the nav names the page. The h1 stays sr-only so
         screen readers still get a landmark heading, costing zero visual space. */
      page.append(h("h1.sr-only", "Library"), toolbar, chips, gridHost);
      outlet.appendChild(page);
      /* The bar is fixed to the viewport, so it cannot live under the page's
         entry animation: that transform would make it a page-height anchor. */
      document.body.appendChild(bulkBar);
      S.els = { page, toolbar, chips, gridHost, bulkBar };
      renderToolbar();
      S.grid = masonryUI.createMasonry(gridHost, {
        scroller: outlet, colMin: colMin(), gap: gapPx(), overscan: 900,
        minCols: innerWidth < 700 ? 2 : 1,
        aspectOf: (p: Post) => tiles.aspectOf(p), extraHeight: tileExtra,
        render: (post: Post, i: number, w: number) => tiles.make(post, { ids: S.ids, index: i, label: label(), width: w, ...selectOpts() }),
      });
      runQuery(true, back ? back.ids : null);
      S.offs = [
        pullToShuffle.attach(outlet, () => { shuffle(); actions.toast("Library reshuffled"); }),
        events.bus.on(EV.ACTIVITY_CHANGED, onActivity),
        events.bus.on(EV.DATASET_CHANGED, () => runQuery()),
        events.bus.on(EV.PREFS_CHANGED, ({ patch }) => { if (["tileShape", "tileInfo", "blur", "seenDim", "density", "hoverPreview"].some((k) => k in patch)) { (S.grid as MasonryHandle<Post, TileHandle>).setItems([]); S.grid = recreateGrid(); runQuery(false); } if ("shortMaxSeconds" in patch || "hideSensitive" in patch) runQuery(false); }),
      ];
      keys.bind("library", "r", () => shuffle(), { desc: "Reshuffle" });
      keys.bind("library", "v", () => toggleBulk(undefined), { desc: "Select mode" });
      keys.bind("library", "escape", () => { if (S.sel.on) toggleBulk(false); });
      keys.push("library");
    }
    function recreateGrid(): MasonryHandle<Post, TileHandle> {
      (S.grid as MasonryHandle<Post, MasonryItem>).destroy();
      return masonryUI.createMasonry(S.els.gridHost as HTMLElement, { scroller: S.host as HTMLElement, colMin: colMin(), gap: gapPx(), overscan: 900, minCols: innerWidth < 700 ? 2 : 1, aspectOf: (p: Post) => tiles.aspectOf(p), extraHeight: tileExtra, render: (post: Post, i: number, w: number) => tiles.make(post, { ids: S.ids, index: i, label: label(), width: w, ...selectOpts() }) });
    }
    const colMin = (): number => ({ compact: 140, cozy: 180, comfortable: 230 } as Record<string, number>)[prefs.get("density")] || 180;
    const gapPx = (): number => ({ compact: 6, cozy: 10, comfortable: 14 } as Record<string, number>)[prefs.get("density")] || 10;
    const label = (): string => engine.describe(S.spec);
    /* Phones (below the 768px breakpoint) drop the account strip under each media
       (see styles/features/library.css), so the grid reserves no height for it. */
    const tileExtra = (): number => (innerWidth < 768 ? 0 : tiles.infoHeight());

    function unmount(): void {
      clearTimeout(S.queryTimer);
      resume = { key: activeQueryKey, spec: { ...S.spec }, ids: [...S.ids] };
      for (const off of S.offs) off(); S.offs = [];
      keys.pop("library"); keys.unbindScope("library");
      S.els.bulkBar?.remove();
      S.sel = { on: false, set: new Set(), last: -1 };
      S.grid?.destroy(); S.grid = null; S.host = null; S.ids = [];
    }
    function update(route: Route): void {
      activeQueryKey = queryKey(route.query);
      const next = specFrom(route.query);
      const changed = JSON.stringify(next) !== JSON.stringify(S.spec);
      S.spec = next;
      if (changed) { syncToolbar(); runQuery(); }
    }

    /* The toolbar is built once; typing must never lose focus to a re-render.
       One control, one home, one hierarchy: search leads, ordering and filters
       narrow the deck, and the three grid actions sit behind a hairline. */
    function renderToolbar(): void {
      const toolbar = S.els.toolbar as HTMLElement;
      const narrow = innerWidth < 900;
      const q = h("input.input.lib-search", {
        type: "search", placeholder: narrow ? "Search…" : "Search… @user #tag is:short dur:>5m",
        value: S.spec.q, autocomplete: "off", spellcheck: false, "aria-label": "Search library",
        oninput: () => { clearTimeout(S.queryTimer); S.queryTimer = setTimeout(() => setSpec({ q: q.value.trim() }), 260); },
        onkeydown: (e: KeyboardEvent) => { if (e.key === "Escape") { q.value = ""; setSpec({ q: "" }); q.blur(); } if (e.key === "Enter") { clearTimeout(S.queryTimer); setSpec({ q: q.value.trim() }); } },
      });
      const sort = W.select(SORT_OPTIONS.map(([value, label]) => ({ value, label })), S.spec.sort, (v) => setSpec({ sort: v as SortName, seed: v === "random" || v === "smart" ? Math.floor(Math.random() * 2147483646) + 1 : 0 }), { cls: "lib-sort" });
      sort.setAttribute("aria-label", "Sort order");
      const filterCount = h("span.lib-filter-count", { hidden: true });
      const sortFlag = h("span.lib-sort-flag", { "aria-hidden": "true" });
      const filterBtn = h("button.btn.lib-filter", { "aria-haspopup": "dialog", onclick: () => openFilters() },
        icons.icon("sliders", 16), h("span.lib-act-label", "Filters"), filterCount, sortFlag);
      const selectBtn = W.btn("Select", { icon: "check", kind: "ghost", title: "Select posts (v)", cls: "lib-act", onClick: () => toggleBulk(undefined) });
      const shuffleBtn = W.btn("", { icon: "shuffle", kind: "ghost", title: "Shuffle (r)", cls: "lib-act", onClick: shuffle });
      const viewsBtn = W.btn("", { icon: "bookmark", kind: "ghost", title: "Saved views", cls: "lib-act", onClick: (e) => viewsMenu(e.currentTarget as Element) });
      const moreBtn = W.iconBtn("more", "More actions", (e) => moreMenu(e.currentTarget as Element), { cls: "lib-more" });
      viewsBtn.setAttribute("aria-haspopup", "menu");
      moreBtn.setAttribute("aria-haspopup", "menu");
      dom.replace(toolbar,
        h("div.lib-search-wrap", icons.icon("search", 16), q,
          h("button.btn.btn-icon.btn-ghost.lib-help", { title: "Search syntax", "aria-label": "Search syntax help", onclick: showSyntax }, icons.icon("info", 16))),
        h("div.lib-controls",
          h("div.lib-sort-wrap", icons.icon("sort", 15), sort),
          filterBtn,
          h("div.lib-act-group", selectBtn, shuffleBtn, viewsBtn),
          moreBtn));
      S.els.search = q; S.els.sort = sort as HTMLSelectElement; S.els.filterBtn = filterBtn; S.els.filterCount = filterCount; S.els.sortFlag = sortFlag;
      syncToolbar();
    }

    /** Badge = filters that are only visible inside the sheet. Kind, state and the
        query each show their own state on the page, so they never inflate it. */
    /** Both read the spec by key: the sheet owns a fixed list, the spec is typed. */
    const specHas = (k: string): boolean => { const v = (S.spec as unknown as Record<string, unknown>)[k]; return !!v && v !== "all"; };
    const filterCount = (): number => SHEET_FILTERS.filter(specHas).length;
    const hasFilters = (): boolean => ["q", "collection", ...SHEET_FILTERS].some(specHas);

    /** Clear what narrows the list, and keep how it is ordered. */
    function clearFilters(): void {
      setSpec({ q: "", kind: "all", state: "all", creator: "", collection: "", month: "", savedMonth: "" });
      S.els.filterBtn?.focus({ preventScroll: true });
    }

    /** Reflect spec changes without rebuilding inputs. */
    function syncToolbar(): void {
      const { sort, search, filterCount: badge, filterBtn, sortFlag } = S.els;
      if (sort && sort.value !== (S.spec.sort || "saved")) sort.value = S.spec.sort || "saved";
      if (search && document.activeElement !== search && search.value !== (S.spec.q || "")) search.value = S.spec.q || "";
      const n = filterCount();
      if (badge) {
        const was = badge.hidden ? 0 : Number(badge.textContent);
        badge.hidden = n === 0;
        badge.textContent = String(n);
        if (n && n !== was) { badge.classList.remove("is-bump"); void badge.offsetWidth; badge.classList.add("is-bump"); }
      }
      /* On phones the sort select lives inside the filter sheet; surface a
         non-default order on the button so it is not invisible after closing. */
      const sortValue = S.spec.sort || "smart";
      const sortLabel = (SORT_OPTIONS.find(([v]) => v === sortValue) || [])[1] || "";
      const customSort = !!S.spec.sort && S.spec.sort !== "smart";
      if (sortFlag) { sortFlag.textContent = customSort ? (SORT_SHORT[sortValue] || sortLabel) : ""; sortFlag.classList.toggle("on", customSort); }
      if (filterBtn) filterBtn.setAttribute("aria-label", `${n ? `Filters, ${n} applied` : "Filters"}${customSort ? `; sorted by ${sortLabel}` : ""}`);
    }

    function field(label: string, control: HTMLElement | null): HTMLElement {
      return h("label.filter-field", h("span.filter-label", label), control);
    }

    /** All the filters live in one sheet: type, state and the quiet facets.
        Ordering joins them on phones, where the toolbar keeps only search + filters. */
    function openFilters(): void {
      const narrow = innerWidth < 700;
      const sort = narrow ? W.select(SORT_OPTIONS.map(([value, label]) => ({ value, label })), S.spec.sort, (v) => setSpec({ sort: v as SortName, seed: v === "random" || v === "smart" ? Math.floor(Math.random() * 2147483646) + 1 : 0 }), { cls: "filter-control" }) : null;
      const type = W.select([{ value: "all", label: "Any type" }, ...KIND_CHIPS.slice(1).map(([value, label]) => ({ value, label }))], S.spec.kind, (v) => setSpec({ kind: v as PostKind }), { cls: "filter-control" });
      const state = W.select([{ value: "all", label: "Any state" }, ...STATE_CHIPS.map(([value, label]) => ({ value, label }))], S.spec.state, (v) => setSpec({ state: v as PostState }), { cls: "filter-control" });
      const creator = W.select([{ value: "", label: "Any creator" }, ...catalog.creators().map((c) => ({ value: c.username, label: `@${c.username} · ${c.count}` }))], S.spec.creator, (v) => setSpec({ creator: v }), { cls: "filter-control" });
      const month = W.select([{ value: "", label: "Any month posted" }, ...catalog.months.map((m) => ({ value: m.key, label: `${m.label} · ${m.count}` }))], S.spec.month, (v) => setSpec({ month: v }), { cls: "filter-control" });
      const saved = W.select([{ value: "", label: "Any month saved" }, ...catalog.savedMonths.map((m) => ({ value: m.key, label: `${m.label} · ${m.count}` }))], S.spec.savedMonth, (v) => setSpec({ savedMonth: v }), { cls: "filter-control" });
      const body = h("div.filter-sheet",
        sort ? field("Sort by", sort) : null,
        h("div.filter-pair", field("Type", type), field("State", state)),
        field("Creator", creator),
        h("div.filter-pair", field("Month posted", month), field("Month saved", saved)));
      dialog.open({
        title: narrow ? "Sort & filter" : "Filters", size: "sm", body,
        actions: ([
          hasFilters() ? { label: "Clear filters", kind: "ghost", run: () => clearFilters() } : null,
          { label: "Done", kind: "primary" },
        ] as (DialogAction | null)[]).filter((a): a is DialogAction => !!a),
      });
    }

    const chipFor = <T extends HTMLElement>(key: string, el: T): T => { el.dataset.chip = key; return el; };
    const chipGroup = (label: string, list: DomChild): HTMLElement => h("div.chip-row", { role: "group", "aria-label": label + " filters" },
      h("span.chip-row-label", { "aria-hidden": "true" }, label), h("div.chip-row-body", list));

    /** Applied filters read as one removable row: type and state (which live in
        the Filters sheet), the quiet facets, and the search query. */
    function renderChips(): void {
      const chips = S.els.chips as HTMLElement;
      const focusKey = chips.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.chip : null;
      const applied: HTMLElement[] = [];
      const kindOpt = KIND_CHIPS.find(([value]) => value === S.spec.kind);
      if (S.spec.kind !== "all" && kindOpt) applied.push(chipFor("kind", W.chip({ label: kindOpt[1], icon: kindOpt[2], active: true, onRemove: () => setSpec({ kind: "all" }) })));
      const stateOpt = STATE_CHIPS.find(([value]) => value === S.spec.state);
      if (stateOpt) applied.push(chipFor("state", W.chip({ label: stateOpt[1], icon: stateOpt[2], active: true, onRemove: () => setSpec({ state: "all" }) })));
      if (S.spec.creator) applied.push(chipFor("creator", W.chip({ label: "@" + S.spec.creator, icon: "users", active: true, onRemove: () => setSpec({ creator: "" }) })));
      if (S.spec.collection) { const c = activity.collection(S.spec.collection); applied.push(chipFor("collection", W.chip({ label: c ? c.name : "Collection", icon: "folder", active: true, onRemove: () => setSpec({ collection: "" }) }))); }
      if (S.spec.month) applied.push(chipFor("month", W.chip({ label: "Posted " + S.spec.month, icon: "calendar", active: true, onRemove: () => setSpec({ month: "" }) })));
      if (S.spec.savedMonth) applied.push(chipFor("savedMonth", W.chip({ label: "Saved " + S.spec.savedMonth, icon: "bookmark", active: true, onRemove: () => setSpec({ savedMonth: "" }) })));
      if (S.spec.q) applied.push(chipFor("q", W.chip({ label: `“${util.truncate(S.spec.q, 30)}”`, icon: "search", active: true, onRemove: () => setSpec({ q: "" }) })));
      if (applied.length) applied.push(W.chip({ label: "Clear filters", icon: "x", cls: "chip-ghost", onClick: clearFilters }));
      dom.replace(chips, applied.length ? chipGroup("Applied", applied) : null);
      /* Replacing the row would drop keyboard focus with it; put it back. */
      if (focusKey) (chips.querySelector(`[data-chip="${focusKey}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
    }

    /* Session deck memory: every smart-shuffle deck this session dealt, newest last.
       The next shuffle demotes what the deck already opened with, so pressing R twice
       does not feel like the same first five posts again. Memory only — never storage. */
    const SESSION_SEEN_MAX = 400;
    const sessionSeen: string[] = [];

    function runQuery(resetScroll = true, previousIds: string[] | null = null): void {
      if (!S.host) return;
      /* smart shuffle learns from this session: pass a ctx that knows what was already shown */
      const ctx = S.spec.sort === "smart" && sessionSeen.length ? catalog.withSessionSeen(sessionSeen) : catalog.ctx;
      S.result = catalog.query(S.spec, ctx);
      if (previousIds) {
        // Reapply current filters/deletions, but do not move surviving tiles merely
        // because watching a clip changed the smart-shuffle activity signals.
        const remaining = new Map(S.result.items.map((post): [string, Post] => [post.id, post]));
        const ordered: Post[] = [];
        for (const id of previousIds) {
          const kept = remaining.get(id);
          if (kept) { ordered.push(kept); remaining.delete(id); }
        }
        S.result.items = ordered.concat([...remaining.values()]);
      }
      if (S.spec.sort === "smart") {
        /* the deck the Library deals is a deck: remember its opening so the next shuffle
           (here or in the feed) does not open with the same posts */
        if (S.spec.sort === "smart" && (S.result.items.length >= 8 || sessionSeen.length)) activity.rememberDeck(S.spec.seed, S.ids);
        const known = new Set(sessionSeen);
        for (const p of S.result.items.slice(0, 30)) if (!known.has(p.id)) { sessionSeen.push(p.id); known.add(p.id); }
        if (sessionSeen.length > SESSION_SEEN_MAX) sessionSeen.splice(0, sessionSeen.length - SESSION_SEEN_MAX);
      }
      S.ids = S.result.items.map((p) => p.id);
      renderChips();
      if (resetScroll) S.host.scrollTop = 0;
      (S.grid as MasonryHandle<Post, TileHandle>).setItems(S.result.items);
      if (S.empty) { S.empty.remove(); S.empty = null; }
      if (!S.result.items.length) {
        const emptyLib = !catalog.posts.length;
        S.empty = W.empty({
          icon: emptyLib ? "inbox" : S.spec.state === "hidden" ? "eyeOff" : "search",
          title: emptyLib ? "Your library is empty" : "No posts match",
          text: emptyLib ? "Import an X bookmarks export to start your private cinema." : S.spec.q ? "Try fewer words, or open the search syntax guide." : "Try another filter — or clear them all to see everything.",
          action: { label: emptyLib ? "Import posts" : "Clear filters", icon: emptyLib ? "upload" : "refresh", run: () => (emptyLib ? nav.go("import") : clearFilters()) },
        });
        (S.els.gridHost as HTMLElement).appendChild(S.empty);
      }
      syncToolbar();
      syncBulkBar();
    }

    /* ---------------------------------------------------------- select -- */
    const toggleSelection = (id: string): void => { if (S.sel.set.has(id)) S.sel.set.delete(id); else S.sel.set.add(id); };
    const selectOpts = (): Pick<TilesMakeOptions, "selectActive" | "isSelected" | "onToggleSelect"> => ({
      selectActive: () => S.sel.on,
      isSelected: (p: Post) => S.sel.set.has(p.id),
      onToggleSelect: toggleSel,
    });

    function toggleSel(post: Post, e: MouseEvent): void {
      const idx = S.ids.indexOf(post.id);
      if (e?.shiftKey && S.sel.last >= 0 && idx >= 0) {
        const a = Math.min(S.sel.last, idx), b = Math.max(S.sel.last, idx);
        for (let i = a; i <= b; i++) S.sel.set.add(S.ids[i]);
      } else toggleSelection(post.id);
      S.sel.last = idx;
      (S.grid as MasonryHandle<Post, TileHandle>).each((t) => t.update());
      syncBulkBar();
    }

    function toggleBulk(force: boolean | undefined): void {
      const on = force === undefined ? !S.sel.on : !!force;
      if (on === S.sel.on) return;
      S.sel.on = on;
      if (!on) { S.sel.set.clear(); S.sel.last = -1; }
      (S.els.gridHost as HTMLElement).classList.toggle("is-selecting", on);
      (S.grid as MasonryHandle<Post, TileHandle>).each((t) => t.update());
      syncBulkBar();
    }

    function bulkApply(fn: (id: string) => void, { keep = false, msg = "", undo }: { keep?: boolean; msg?: string; undo?: (ids: string[]) => void } = {}): void {
      const ids = [...S.sel.set];
      if (!ids.length) return;
      activity.bulk(() => { for (const id of ids) fn(id); });
      if (msg) actions.toast(msg, "success", undo ? { timeout: 6000, action: { label: "Undo", run: () => undo(ids) } } : undefined);
      if (!keep) toggleBulk(false);
    }

    function buildBulkBar(): HTMLElement {
      return h("div.bulk-bar", { role: "toolbar", "aria-label": "Bulk actions" });
    }

    async function copyLinks(): Promise<void> {
      const ids = [...S.sel.set];
      const links = ids.map((id) => catalog.post(id)?.url).filter(Boolean).join("\n");
      const ok = links && await platform.copy(links);
      actions.toast(ok ? `${ids.length} link${ids.length === 1 ? "" : "s"} copied` : "Couldn't copy links", ok ? "success" : "error");
    }

    /** Phones keep the four actions that matter and fold the rest in here. */
    function bulkMenu(anchor: Element | MouseEvent | null): void {
      menu.open(anchor, [
        { label: "Hide from library", icon: "eyeOff", run: () => bulkApply((id) => activity.toggleHidden(id, true), { msg: "Hidden from library", undo: (ids) => activity.bulk(() => { for (const id of ids) activity.toggleHidden(id, false); }) }) },
        { label: "Add to collection", icon: "folder", run: () => actions.addToCollection([...S.sel.set]) },
        { label: "Copy links", icon: "copy", run: copyLinks },
      ], { title: `${S.sel.set.size} selected`, align: "end" });
    }

    function syncBulkBar(): void {
      if (!S.els.bulkBar) return;
      S.els.bulkBar.classList.toggle("is-on", S.sel.on);
      for (const id of [...S.sel.set]) if (!S.ids.includes(id)) S.sel.set.delete(id);
      const n = S.sel.set.size;
      const narrow = innerWidth < 700;
      const allStarred = n > 0 && [...S.sel.set].every((id) => activity.isStarred(id));
      const watch = W.btn("", { icon: "play", title: "Watch selection", onClick: () => { const ids = [...S.sel.set]; toggleBulk(false); actions.watch(ids, 0, { label: "Selection" }); } });
      const more = narrow ? W.iconBtn("more", "More selection actions", (e) => bulkMenu(e.currentTarget as Element)) : null;
      if (more) more.setAttribute("aria-haspopup", "menu");
      dom.replace(S.els.bulkBar,
        n
          ? [h("span.bulk-count", narrow ? null : icons.icon("check", 13), h("b", String(n)), ` selected`),
            narrow ? null : h("button.btn.btn-icon.btn-ghost.bulk-x", { "aria-label": "Clear selection", title: "Clear selection", onClick: () => { S.sel.set.clear(); S.sel.last = -1; (S.grid as MasonryHandle<Post, TileHandle>).each((t) => t.update()); syncBulkBar(); } }, icons.icon("x", 14)),
            W.btn("", { icon: "star", title: allStarred ? "Unstar all" : "Star all", onClick: () => bulkApply((id) => activity.toggleStar(id, !allStarred), { keep: true, msg: allStarred ? "Stars removed" : "Starred" }) }),
            narrow ? watch : W.btn("Hide", { icon: "eyeOff", title: "Hide from library", onClick: () => bulkApply((id) => activity.toggleHidden(id, true), { msg: "Hidden from library", undo: (ids) => activity.bulk(() => { for (const id of ids) activity.toggleHidden(id, false); }) }) }),
            narrow ? more : W.btn("", { icon: "folder", title: "Add to collection", onClick: () => actions.addToCollection([...S.sel.set]) }),
            narrow ? null : W.btn("", { icon: "copy", title: "Copy links", onClick: copyLinks }),
            narrow ? null : watch,
            W.btn("Done", { icon: "check", kind: "primary", onClick: () => toggleBulk(false) })]
          : [h("span.bulk-hint", narrow ? "Tap posts to select" : "Click posts to select · Shift-click for a range"),
            W.btn("All", { icon: "check", title: "Select all shown", onClick: () => { S.ids.forEach((id) => S.sel.set.add(id)); (S.grid as MasonryHandle<Post, TileHandle>).each((t) => t.update()); syncBulkBar(); } }),
            W.btn("Cancel", { icon: "x", onClick: () => toggleBulk(false) })]);
    }

    /* ------------------------------------------------------------ misc -- */
    function onActivity({ kind, ids }: { kind: string; ids: string[] }): void {
      if (kind === "bulk" || kind === "hide" || (kind === "star" && S.spec.state === "starred") || (kind === "seen" && (S.spec.state === "seen" || S.spec.state === "unseen")) || kind === "collection" && S.spec.collection) runQuery(false);
      else { (S.grid as MasonryHandle<Post, TileHandle>).each((t) => { if (!ids.length || ids.includes(t.post.id)) t.update(); }); renderChips(); }
    }
    function shuffle(): void { setSpec({ sort: "smart", seed: newSeed() }); }
    /** Phones have no room for the three grid actions; they share one sheet. */
    function moreMenu(anchor: Element | MouseEvent | null): void {
      menu.open(anchor, [
        { label: "Select posts", icon: "check", hint: "V", run: () => toggleBulk(true) },
        { label: "Shuffle", icon: "shuffle", hint: "R", run: shuffle },
        { label: "Saved views", icon: "bookmark", run: () => viewsMenu(anchor) },
        { sep: true },
        { label: "Search syntax", icon: "info", run: showSyntax },
      ], { title: "Library actions", align: "end" });
    }
    function viewsMenu(anchor: Element | MouseEvent | null): void {
      const views = activity.views();
      menu.open(anchor, [
        { label: "Save current view…", icon: "save", run: async () => { const name = await dialog.prompt("", { title: "Save this view", placeholder: "e.g. Unseen shorts", value: engine.describe(S.spec) }); if (name) { activity.saveView(name, engine.toParams(S.spec)); actions.toast("View saved", "success"); } } },
        views.length ? { sep: true } : null,
        ...views.map((v) => ({ label: v.name, icon: "view", run: () => nav.setQuery(v.spec as unknown as Record<string, unknown>, { replace: false }), hint: "" })),
        views.length ? { sep: true } : null,
        views.length ? { label: "Delete a view…", icon: "trash", danger: true, run: async () => { const id = await dialog.choose("Delete which view?", views.map((v) => ({ id: v.name, label: v.name, icon: "view" }))); if (id) activity.deleteView(id as string); } } : null,
      ], { title: "Saved views", align: "end" });
    }
    function showSyntax(): void {
      dialog.open({ title: "Search syntax", size: "md", body: h("div.syntax",
        h("p", "Words match the caption, creator name and handle. All words must match; use OR between groups."),
        h("table.syntax-table", [
          ["@user", "posts by a creator"], ["#tag", "hashtag"], ["\"exact phrase\"", "phrase match"], ["-word", "exclude"],
          ["is:short · is:long · is:video · is:photo · is:carousel · is:gif", "media kind"], ["is:unseen · is:seen · is:starred", "your state"],
          ["dur:>5m · dur:<30s · dur:1m-3m", "video duration"], ["likes:>10k · views:>1m", "metrics"], ["before:2025-01 · after:2024-06", "posted date"], ["saved:2025-10", "month bookmarked"],
          ["has:quote · has:link · has:text", "attributes"], ["sort:likes · sort:random · sort:oldest", "sort inside the query"],
        ].map(([k, v]) => h("tr", h("td", h("code", k)), h("td", v))))) });
    }

    return {
      id: "library", title: "Library", icon: "grid", route: "/library", nav: true, order: 20, key: "l",
      mount, unmount, update,
      pageTitle: () => "Library",
      commands: (): FeatureCommand[] => [
        { id: "library.unseen", title: "Library: unseen posts", icon: "eye", run: () => nav.go("library", {}, { state: "unseen" }) },
        { id: "library.starred", title: "Library: starred", icon: "star", run: () => nav.go("library", {}, { state: "starred" }) },
        { id: "library.shorts", title: "Library: shorts", icon: "zap", run: () => nav.go("library", {}, { kind: "short" }) },
        { id: "library.photos", title: "Library: photos", icon: "image", run: () => nav.go("library", {}, { kind: "photo" }) },
        { id: "library.shuffle", title: "Library: shuffle order", icon: "shuffle", run: () => nav.go("library", {}, { sort: "smart", seed: Date.now() % 2147483646 }) },
        { id: "library.explain", title: "Library: explain this order", icon: "info", run: () => nav.go("settings", {}, { explain: "1" }) },
        ...activity.views().map((v) => ({ id: "view:" + v.name, title: "View: " + v.name, icon: "view", run: () => nav.go("library", {}, v.spec as unknown as Record<string, unknown>) })),
      ],
    };
  });
