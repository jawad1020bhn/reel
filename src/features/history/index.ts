/* features.history — "what did I actually watch?", answered by the ledger's own log.

   Not a feed and not a player: a calm, chronological record of visits (one row per
   visit, newest first), grouped by day, with the numbers that make it interesting —
   how long the post held the screen, how much of the clip played, whether it was a
   skip. The app already records this (app.activity.noteDwell); until now only the
   shuffle could see it.

   Two things this page must never do:
     · invent history it does not have — a post that held the screen for 80 ms is
       noise, not a visit (the feed already refuses to bank those);
     · clear without a way back — the wipe hands the whole log to the toast's Undo. */
XR.define("features.history", ["features.history.math", "ui.dom", "ui.icons", "ui.widgets", "ui.dialog", "ui.keys", "app.catalog", "app.activity", "app.actions", "app.media", "app.nav", "core.events", "core.domain.events", "core.util"],
  function (MATH: HistoryMathModule, dom: DomModule, icons: IconsModule, W: WidgetsModule, dialog: DialogModule, keys: KeysModule, catalog: CatalogModule, activity: ActivityModule, actions: ActionsModule, media: MediaModule, nav: NavModule, events: { bus: EventBus }, EV: EventsModule, util: UtilModule) {
    "use strict";
    const h = dom.h;
    const S = { host: null as HTMLElement | null, offs: [] as (() => void)[], range: "all" as HistoryRange };

    /* Ranges are a lens on the same log, not four queries; the arithmetic lives in
       features.history.math so it can be tested without a DOM. */
    const RANGES: SegmentOption[] = [
      { value: "all", label: "All time" },
      { value: "today", label: "Today" },
      { value: "week", label: "7 days" },
      { value: "month", label: "30 days" },
    ];
    const { since, dayKey, dayLabel, clock, held, summarise, byDay } = MATH;

    /** Rows for the current range, each with the post it points at (missing posts dropped). */
    function rows(range: HistoryRange = S.range): HistoryRow[] {
      const from = since(range);
      return activity.history()
        .filter((e) => (e.at || 0) >= from)
        .map((e) => ({ ...e, post: catalog.post(e.id) }))
        .filter((e): e is HistoryRow => !!e.post);
    }

    function mount(outlet: HTMLElement): void {
      S.host = outlet;
      render();
      keys.bind("history", "shift+h", () => { if (rows().length) wipe(); }, { desc: "Clear history" });
      keys.push("history");
      S.offs = [
        /* anything the ledger announces can change a row: a new visit (quiet writes do
           not announce, so this fires for the explicit ones), a star, a hide, or the
           clear itself. Repaint rather than guess which kinds matter. */
        events.bus.on(EV.ACTIVITY_CHANGED, render),
        events.bus.on(EV.DATASET_CHANGED, render),
      ];
    }
    function unmount(): void {
      for (const off of S.offs) off();
      S.offs = []; keys.pop("history"); keys.unbindScope("history"); S.host = null;
    }
    function update(): void { render(); }

    async function wipe(): Promise<void> {
      const all = activity.history();
      if (!all.length) { actions.toast("Nothing to clear"); return; }
      const ok = await dialog.confirm(`Forget ${all.length} visit${all.length === 1 ? "" : "s"}? Stars, collections and watched positions stay — only the log of what you watched goes.`, { ok: "Clear history", danger: true });
      if (!ok) return;
      const removed = activity.clearHistory();
      if (!removed) return;
      render();
      actions.toast("History cleared", "info", { action: { label: "Undo", run: () => { activity.restoreHistory(removed); actions.toast("History restored", "success", { timeout: 1600 }); } } });
    }

    /* The summary is the page's headline: four numbers that answer "how did I watch
       this?" without a single new recording — all read off the same log. */
    function summary(list: HistoryRow[]): HTMLElement {
      const s = summarise(list);
      return h("div.hist-summary",
        W.stat(dom.compact(s.visits), s.visits === 1 ? "visit" : "visits", "clock"),
        W.stat(dom.compact(s.posts), s.posts === 1 ? "post" : "posts", "bookmark"),
        W.stat(s.seconds >= 60 ? dom.hours(s.seconds) : `${s.seconds}s`, "watched", "play"),
        W.stat(Math.round(s.skipShare * 100) + "%", "swiped past", "skipForward"));
    }

    function row(e: HistoryRow): HTMLElement {
      const p = e.post;
      const m = p.media[0];
      const kind = catalog.ctx.kindOf(p);
      const word = ({ photo: "Photo", carousel: "Album", short: "Short", long: "Video", gif: "GIF", text: "Post" } as Record<string, string>)[kind] || "Post";
      const skip = MATH.isSkip(e);
      const pct = Math.round((e.ratio || 0) * 100);
      /* a still has no playhead: it says how long it held the screen */
      const detail = kind === "photo" || kind === "carousel" || kind === "text"
        ? held(e.ms || 0)
        : pct > 0 ? `${pct}% of the clip` : held(e.ms || 0);
      return h("button.hist-row", {
        onclick: () => actions.watch([p.id], 0, { label: "History" }),
        oncontextmenu: (ev: MouseEvent) => { ev.preventDefault(); actions.goCreator(p.author.username); },
        "aria-label": `${word} by ${p.author.username}, ${detail}, ${clock(e.at)}`,
      },
        h("span.hist-thumb", m ? media.lazy(h("img", { alt: "", loading: "lazy", decoding: "async" }), media.thumb(m, 120)) : icons.icon(kind === "photo" ? "image" : "play", 18)),
        h("span.hist-body",
          h("span.hist-line",
            h("b", "@" + p.author.username),
            h("span.hist-kind", word),
            skip ? h("span.hist-skip", "skipped") : null),
          h("span.hist-text", (p.text || "").replace(/\s+/g, " ").trim() || p.author.name || "—")),
        h("span.hist-meta",
          h("span.hist-time", clock(e.at)),
          h("span.hist-detail", detail)));
    }

    function render(): void {
      if (!S.host) return;
      dom.clear(S.host);
      const list = rows();
      const total = activity.history().length;
      const page = h("div.hist", W.pageHead("History", total ? `${total} visit${total === 1 ? "" : "s"} in this browser` : "Every post the feed and the viewer actually played",
        W.btn("Clear history", { icon: "trash", kind: "ghost", onClick: wipe, disabled: !total })));

      if (!total) {
        page.appendChild(W.empty({ icon: "clock", title: "Nothing watched yet", text: "Open a clip in Watch or a photo in the Viewer and it lands here — with how long it held you.", action: { label: "Start watching", icon: "play", run: () => nav.go("watch") } }));
        S.host.appendChild(page);
        return;
      }

      page.appendChild(W.segmented(RANGES, S.range, (v: string) => { S.range = v as HistoryRange; render(); }, { cls: "hist-range" }));
      page.appendChild(summary(list));

      if (!list.length) {
        page.appendChild(h("p.hist-none.muted", S.range === "today" ? "Nothing watched today." : "Nothing in this window."));
        S.host.appendChild(page);
        return;
      }

      /* day by day, newest first — the log arrives newest-first, so one pass is enough */
      const groups = byDay(list);
      page.appendChild(h("div.hist-days", groups.map((g) => h("section.hist-day",
        h("h2.hist-day-title", dayLabel(g.key), h("span.hist-day-n", String(g.items.length))),
        h("div.hist-rows", g.items.map(row))))));
      S.host.appendChild(page);
    }

    return {
      id: "history", title: "History", icon: "clock", route: "/history", nav: true, order: 105, key: "y",
      mount, unmount, update,
      pageTitle: () => "History",
      commands: (): FeatureCommand[] => [
        { id: "history.open", title: "Open History", icon: "clock", run: () => nav.go("history") },
        { id: "history.today", title: "History: what I watched today", icon: "clock", hint: "Today's visits", run: () => { S.range = "today"; nav.go("history"); } },
        { id: "history.clear", title: "History: clear the log", icon: "trash", run: () => { nav.go("history"); setTimeout(wipe, 80); } },
      ],
    };
  });
