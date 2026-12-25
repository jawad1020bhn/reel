/* features.unreachable — the page for posts whose media no longer loads.

   The error this exists for is "couldn't load this video. the source may be unreachable":
   the post is still in the library, still starred, still in a collection, and the feed
   deals it anyway — you tap it, it fails, you swipe on. Nothing tells you how many there
   are or what they are.

   So this page does three things and nothing else:
     · scans every source (both media kinds, see core.unreachable.scan),
     · lets the user keep those posts out of the main content with one switch — as a
       filter, never a deletion, so stars and collections survive,
     · shows them anyway, and opens them: a post you cannot play is still a post you may
       want to read, star, or copy the link to.

   The row layout copies History on purpose: this is the same kind of page (a list of
   posts with one fact each), and a second visual language for it would be noise. */
XR.define("features.unreachable", ["core.unreachable.policy", "ui.dom", "ui.icons", "ui.widgets", "ui.dialog", "ui.postMenu", "ui.keys", "app.catalog", "app.unreachable", "app.activity", "app.actions", "app.media", "app.prefs", "app.nav", "core.events", "core.domain.events", "core.util"],
  function (policy: UnreachablePolicyModule, dom: DomModule, icons: IconsModule, W: WidgetsModule, dialog: DialogModule, postMenu: PostMenuModule, keys: KeysModule, catalog: CatalogModule, unreachable: UnreachableModule, activity: ActivityModule, actions: ActionsModule, media: MediaModule, prefs: PrefsModule, nav: NavModule, events: { bus: EventBus }, EV: EventsModule, util: UtilModule) {
    "use strict";
    const h = dom.h;
    const S = {
      host: null as HTMLElement | null,
      offs: [] as (() => void)[],
      filter: "unreachable" as string,
      scanning: false,
      progress: null as { phase?: string; message?: string; progress?: number } | null,
    };

    const FILTERS: SegmentOption[] = [
      { value: "unreachable", label: "Unreachable" },
      { value: "checked", label: "All scanned" },
    ];

    /** Posts this page lists, by the chosen lens. Never throws on a stale id. */
    function rows(): Post[] {
      const ids = S.filter === "unreachable"
        ? unreachable.unreachableIds()
        : Object.keys(unreachable.state().reachable || {});
      return ids.map((id) => catalog.post(id)).filter((p): p is Post => !!p);
    }

    function mount(outlet: HTMLElement): void {
      S.host = outlet;
      render();
      keys.bind("unreachable", "shift+u", () => startScan(), { desc: "Scan media availability" });
      keys.push("unreachable");
      S.offs = [
        events.bus.on(EV.UNREACHABLE_CHANGED, render),
        events.bus.on(EV.DATASET_CHANGED, render),
        events.bus.on(EV.DATASET_PROGRESS, (p) => {
          if (p?.phase !== "unreachable") return;
          S.progress = p;
          const bar = S.host?.querySelector(".unreach-bar");
          if (bar) {
            bar.classList.add("on");
            const fill = bar.querySelector("span");
            if (fill) fill.style.transform = `scaleX(${Math.max(0, Math.min(1, p.progress || 0)).toFixed(4)})`;
          }
          const status = S.host?.querySelector(".unreach-status");
          if (status) status.textContent = p.message || "";
        }),
      ];
    }

    function unmount(): void {
      for (const off of S.offs) off();
      S.offs = [];
      keys.pop("unreachable"); keys.unbindScope("unreachable");
      S.host = null;
    }

    function update(): void { render(); }

    async function startScan(): Promise<void> {
      if (unreachable.isRunning()) { unreachable.cancel(); return; }
      S.scanning = true;
      render();
      const res = await unreachable.run({ posts: catalog.posts });
      S.scanning = false;
      S.progress = null;
      render();
      if (res.cancelled) actions.toast(`Scan stopped · ${res.unreachable} found so far`, "info");
      else if (res.unreachable) actions.toast(`${res.unreachable} post${res.unreachable === 1 ? "" : "s"} no longer load`, "info");
      else actions.toast("Every source answered", "success");
    }

    async function hideAll(): Promise<void> {
      const list = rows();
      if (!list.length) { actions.toast("Nothing to hide"); return; }
      const ok = await dialog.confirm(
        `Keep ${list.length} post${list.length === 1 ? "" : "s"} out of the main content?\n\nNothing is deleted: stars, collections and watched positions stay, and the posts open from this page.`,
        { ok: "Keep them out" },
      );
      if (!ok) return;
      unreachable.setFilter(true);
      actions.toast(`${list.length} kept out of the feed`, "success");
    }

    /* One row: the post, why it failed, and the things worth doing about it. The thumbnail
       is asked for exactly as the feed asks — if it 404s, the row shows a placeholder rather
       than a broken image, which is the state the user already sees. */
    function row(p: Post): HTMLElement {
      const m = p.media[0];
      const reason = "media no longer loads";
      const star = activity.isStarred(p.id);
      return h("div.unreach-row",
        h("button.unreach-open", {
          title: "Open anyway",
          onclick: () => actions.watch([p.id], 0, { label: "Unreachable" }),
          "aria-label": `Open ${p.author.username}'s post`,
        },
          h("span.unreach-thumb", m
            ? media.lazy(h("img", { alt: "", loading: "lazy", decoding: "async" }), media.thumb(m, 120))
            : icons.icon("alert", 18)),
          h("span.unreach-body",
            h("span.unreach-line", h("b", "@" + p.author.username), h("span.unreach-kind", kindWord(p))),
            h("span.unreach-text", (p.text || "").replace(/\s+/g, " ").trim() || p.author.name || "—"),
            h("span.unreach-why", reason))),
        h("span.unreach-actions",
          W.iconBtn(star ? "heart" : "bookmark", star ? "Starred (s)" : "Star (s)", () => {
            actions.star(p); render();
          }, { size: 17, cls: star ? "is-on" : "" }),
          W.iconBtn("external", "Open the original post (o)", () => actions.openOnX(p), { size: 17 }),
          /* "It works again": the honest local action. The post was never disabled — this
             drops the verdict so it returns to the feeds, without waiting for a full scan
             of the library to notice. Permanent deletion needs the server and a password,
             so it stays where it already lives, in the post menu. */
          W.iconBtn("refresh", "It loads again — put it back in the feed", () => {
            unreachable.forget(p.id);
            actions.toast("Back in the feed", "success");
            render();
          }, { size: 17 }),
          W.iconBtn("more", "More actions", (e) => {
            e.stopPropagation();
            postMenu.open(p, e.currentTarget as Element, { title: `@${p.author.username}` });
          }, { size: 17 })));
    }

    function kindWord(p: Post): string {
      const kind = catalog.ctx.kindOf(p);
      return ({ photo: "Photo", carousel: "Album", short: "Short", long: "Video", gif: "GIF", text: "Post" } as Record<string, string>)[kind] || "Post";
    }

    function summary(c: UnreachableCounts): HTMLElement {
      return h("div.unreach-summary",
        W.stat(dom.compact(c.total), c.total === 1 ? "post checked" : "posts", "database"),
        W.stat(dom.compact(c.unreachable), c.unreachable === 1 ? "unreachable" : "unreachable", "alert"),
        W.stat(c.timeouts ? dom.compact(c.timeouts) : "—", "no answer", "clock"),
        W.stat(c.lastScan ? new Date(c.lastScan).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "never", "last scan", "refresh"));
    }

    function render(): void {
      if (!S.host) return;
      dom.clear(S.host);
      const c = unreachable.counts(catalog.posts);
      const list = rows();
      const running = S.scanning || unreachable.isRunning();

      const scanBtn = W.btn(running ? "Stop" : c.lastScan ? "Scan again" : "Scan now", {
        icon: running ? "x" : "zap",
        kind: c.lastScan ? "" : "primary",
        onClick: startScan,
      });

      const page = h("div.unreach", W.pageHead("Unreachable", policy.headline(c), scanBtn));

      /* The switch is the feature the page exists for, so it sits above the list, worded as
         what it does — "keep them out", not "hide unreachable" (nothing is hidden, and every
         one of them is openable right below). */
      const filterOn = prefs.get("hideUnreachable") === true;
      page.appendChild(h("div.unreach-controls",
        h("div.unreach-switch",
          h("div.unreach-switch-text",
            h("b", filterOn ? "Unreachable posts are kept out of the feed" : "Unreachable posts are in the feed"),
            h("p.muted.small", filterOn
              ? "Nothing is deleted. Stars, collections and progress are intact, and the posts below still open."
              : "They still appear in Discover, Library and Watch, and may fail when you open them.")),
          W.toggle(filterOn, (v: boolean) => { unreachable.setFilter(v); })),
        h("div.unreach-bar", h("span"))));

      page.appendChild(summary(c));

      if (c.lastScan) {
        page.appendChild(h("div.row-btns.unreach-bulk",
          W.btn("Keep them all out", { icon: "eyeOff", size: "sm", onClick: hideAll, disabled: !c.unreachable || filterOn }),
          W.btn("Put them all back", { icon: "eye", size: "sm", onClick: () => { unreachable.setFilter(false); actions.toast("Unreachable posts are back in the feed", "info"); }, disabled: !filterOn }),
          W.btn("Forget this scan", { icon: "trash", size: "sm", kind: "ghost", onClick: async () => {
            if (!(await dialog.confirm("Forget the last scan? Every post goes back into the feeds; nothing else changes.", { ok: "Forget" }))) return;
            unreachable.clear(); render();
          } })));
      }

      if (!list.length) {
        page.appendChild(c.lastScan
          ? W.empty({ icon: "check", title: "Nothing unreachable", text: "Every post with media answered on the last scan. Sources can lapse quietly, so scan again whenever a clip fails to load.", action: { label: "Scan again", icon: "refresh", run: startScan } })
          : W.empty({ icon: "alert", title: "Not scanned yet", text: "This checks every post's media against its source: images by loading their file, videos by opening the clip itself. It only reads — nothing is changed by scanning.", action: { label: "Scan now", icon: "zap", run: startScan } }));
        S.host.appendChild(page);
        return;
      }

      page.appendChild(W.segmented(FILTERS, S.filter, (v: string) => { S.filter = v; render(); }, { cls: "unreach-range" }));
      page.appendChild(h("div.unreach-rows", list.map(row)));
      S.host.appendChild(page);
    }

    return {
      id: "unreachable", title: "Unreachable", icon: "alert", route: "/unreachable", nav: true, order: 108, key: "u", back: true,
      mount, unmount, update,
      pageTitle: (): string => "Unreachable",
      commands: (): FeatureCommand[] => [
        { id: "unreachable.open", title: "Open Unreachable", icon: "alert", run: () => nav.go("unreachable") },
        { id: "unreachable.scan", title: "Unreachable: scan every source now", icon: "zap", run: () => { nav.go("unreachable"); setTimeout(startScan, 80); } },
        { id: "unreachable.filter", title: "Unreachable: keep them out of the feed", icon: "eyeOff", run: () => { unreachable.setFilter(true); actions.toast("Unreachable posts kept out of the feed", "success"); } },
      ],
    };
  });
