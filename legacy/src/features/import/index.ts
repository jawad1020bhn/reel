/* features.import — getting posts in: drop/pick a file, paste JSON, or put the
   file at data/posts.js. Shows a preview (format, counts) before committing. */
XR.define("features.import", ["ui.dom", "ui.icons", "ui.widgets", "ui.dialog", "app.importer", "app.catalog", "app.actions", "app.media", "app.nav", "app.ports.platform", "app.ports.dataSources", "core.events", "core.domain.events", "app.activity", "core.i18n"],
  function (dom: DomModule, icons: IconsModule, W: WidgetsModule, dialog: DialogModule, importer: ImporterModule, catalog: CatalogModule, actions: ActionsModule, media: MediaModule, nav: NavModule, platform: PlatformPort, sources: DataSourcesPort, events: { bus: EventBus }, EV: EventsModule, activity: ActivityModule, i18n: I18nModule) {
    "use strict";
    const h = dom.h;
    let host: HTMLElement | null = null;
    let offs: (() => void)[] = [];
    let preview: ImportAnalysis | null = null;
    let pendingFile: File | null = null;

    function render(): void {
      dom.clear(host as HTMLElement);
      const src = catalog.source;
      const page = h("div.import",
        (catalog.size ? W.pageBar : W.pageHead)(catalog.size ? "Import posts" : "Welcome to saves",
          catalog.size ? `Currently showing ${src.count} posts from ${src.label}` : "Your bookmarks, as a private video & photo feed.",
          catalog.size ? W.btn("Manage libraries", { icon: "database", onClick: () => nav.go("settings") }) : null),
        h("div.import-grid",
          card("upload", "Upload a file", "Drop it anywhere in the app, or pick it.", h("div.stack",
            h("label.dropzone", { for: "xr-file", ondragover: (e: DragEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).classList.add("over"); }, ondragleave: (e: DragEvent) => (e.currentTarget as HTMLElement).classList.remove("over"), ondrop: (e: DragEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).classList.remove("over"); const f = (e.dataTransfer as DataTransfer).files[0]; if (f) analyzeFile(f); } },
              h("span.dropzone-glyph", icons.icon("upload", 26)),
              h("span.dropzone-title", "Drop your export here"),
              h("span.dropzone-sub", ".json or .js — or click to choose a file"),
              h("input", { id: "xr-file", type: "file", accept: ".json,.js,.txt,application/json,text/javascript", style: { display: "none" }, onchange: (e: Event) => { const f = ((e.target as HTMLInputElement).files as FileList)[0]; if (f) analyzeFile(f); } })),
            h("p.muted.small", "Accepts xdash, twitter-web-exporter, bookmark extensions, X API v2, saves exports and Reddit saved posts. ",
              h("button.link.link-btn", { onclick: showFormats }, "See accepted formats")))),
          card("paste", "Paste JSON", "Copy the export's content and paste it here.", (() => {
            const ta = h("textarea.input.import-paste", { placeholder: '{"export_version":1,"bookmarks":[…]}  or  window.XREELS_DATA = {…};', rows: 6, spellcheck: false });
            return h("div.stack", ta, h("div.row-btns", W.btn("Analyse", { icon: "search", kind: "primary", onClick: () => { if (ta.value.trim()) analyzeText(ta.value, "Pasted JSON"); } }), W.btn("Paste from clipboard", { icon: "paste", onClick: async () => { try { ta.value = await navigator.clipboard.readText(); analyzeText(ta.value, "Clipboard"); } catch { actions.toast("Clipboard not available — paste manually (Ctrl+V)", "error"); } } })));
          })()),
          card("database", "Put the file in the project", "The zero-click way: saves reads data/posts.js every time it opens.", h("div.stack",
            h("ol.steps",
              h("li", "Open ", h("code", "data/posts.template.js"), " for the exact format."),
              h("li", "Save your export as ", h("code", "data/posts.js"), " starting with ", h("code", "window.XREELS_DATA = "), " and ending with ", h("code", ";")),
              h("li", "Reload. The file is cached until its content changes."),
              h("li", "Hosted over https? ", h("code", "data/x-posts.json"), " works without the wrapper, and more exports can follow as ", h("code", "data/x-posts2.json"), ", ", h("code", "data/x-posts3.json"), "… (any numbers, up to 24). They are merged into the same library, without duplicates."),
              h("li", "Reddit saves: save the Reddit export as ", h("code", "data/r-posts.json"), " and reload. It is shown beside your X library, and Settings → Sources turns each one on or off.")),
            h("div.row-btns",
              W.btn("Re-read data/posts.js", { icon: "refresh", onClick: async () => { splashless(async () => { await importer.reload(); }); } }),
              catalog.size ? W.btn("Download current as posts.js", { icon: "download", title: "Writes a ready-to-use data/posts.js from what is loaded now", onClick: () => platform.download(importer.exportPosts(catalog.posts, { asScript: true }), "posts.js") }) : null),
            sources.get("url")?.available() ? h("div.row-btns", (() => { const inp = h("input.input", { placeholder: "https://…/x-posts.json", style: { flex: 1 } }); return h("div.url-row", inp, W.btn("Fetch", { icon: "download", onClick: () => inp.value && analyze(() => importer.importUrl(inp.value.trim())) })); })()) : h("p.muted.small", "URL import is unavailable on file:// — use upload or paste."))),
        ),
        h("div.import-preview"));
      (host as HTMLElement).appendChild(page);
      if (pendingFile) { const f = pendingFile; pendingFile = null; analyzeFile(f); }
    }

    const card = (icon: string, title: string, text: string, body: DomChild): HTMLElement => h("section.import-card",
      h("div.import-card-head", icons.icon(icon, 18), h("h2", title)),
      h("p.import-lede", text),
      body);

    /** Supported export shapes, documented in-app instead of behind a dead link. */
    function showFormats(): void {
      const row = (name: string, what: string, how: string): HTMLElement => h("div.fmt-row", h("b", name), h("span", what), h("code", how));
      dialog.open({
        title: "Accepted formats", size: "md",
        body: h("div.fmt-sheet",
          h("p.muted", "saves detects the shape of the file for you. If detection fails, the first lines are usually enough to add an adapter."),
          row("xdash", "POSTS.json from the xdash exporter", "bookmarks[]"),
          row("twitter-web-exporter", "The bookmarks JSON this extension saves", "tweets[] · data[]"),
          row("Reddit saved (NSFW)", "data/r-posts.json from the Reddit capture extension", "posts[] · t3_ ids"),
          row("X bookmark extensions", "Chrome exports that dump tweet-like objects", "any array"),
          row("X API v2", "Raw /2/tweets payloads with includes", "data[] · includes"),
          row("saves", "A library exported from Settings → Export library", "posts[]"),
          h("p.muted.small", "Minimum needed per post: an id, a URL (or author + id) and media when there is any. Text-only posts are kept out of the feed unless you enable them in Settings.")),
        actions: [{ label: "Got it", kind: "primary" }],
      });
    }

    async function splashless(fn: () => Promise<unknown>): Promise<void> { try { await fn(); actions.toast(`Loaded ${catalog.size} posts`, "success"); render(); } catch (err) { actions.toast((err as Error).message, "error"); } }
    const analyzeFile = (file: File): Promise<void> => analyze(() => importer.importFile(file));
    const analyzeText = (text: string, label: string): Promise<void> => analyze(() => importer.importText(text, label));
    async function analyze(fn: () => Promise<ImportAnalysis>): Promise<void> {
      const box = (host as HTMLElement).querySelector(".import-preview") as HTMLElement;
      dom.replace(box, W.spinner("Reading…"));
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
      try { preview = await fn(); renderPreview(); }
      catch (err) { console.error(err); dom.replace(box, h("div.import-error", icons.icon("alert", 20), h("div", h("b", "Couldn't read that"), h("p.muted", (err as Error).message), h("p.small.muted", "Supported shapes are documented in README.md §3. If this is a new exporter, the file name + first lines would be enough to add an adapter.")))); }
    }
    function renderPreview(): void {
      const box = (host as HTMLElement).querySelector(".import-preview") as HTMLElement;
      const an = preview as ImportAnalysis, d = an.diff, t = i18n.t;
      const sample = an.posts.filter((p) => p.media.length).slice(0, 12);
      const hasLib = catalog.size > 0 && catalog.source.id !== "none";
      let mode: string = hasLib && !d.empty && d.same > 0 ? "replace" : (hasLib ? "new" : "replace");
      const keepGone = h("input", { type: "checkbox", checked: false });
      const nameInput = h("input.input", { value: an.label || "", placeholder: t("Name"), style: { maxWidth: "260px" } });
      const modeSeg: SegmentedElement | null = hasLib ? W.segmented([
        { value: "replace", label: "Replace", title: "Replace the active library with this file" },
        { value: "merge", label: "Merge", title: "Keep posts missing from the file, add the new ones" },
        { value: "new", label: "New library", title: "Store it as a separate library you can switch to" }], mode, (v: string) => { mode = v; nameInput.style.display = v === "new" ? "" : "none"; goneRow.style.display = v === "replace" && d.missing ? "" : "none"; }) : null;
      nameInput.style.display = mode === "new" ? "" : "none";
      const goneRow = h("label.check", keepGone, h("span", t("Keep the {n} posts that disappeared as a collection “Gone from bookmarks”", { n: d.missing || 0 })));
      goneRow.style.display = mode === "replace" && d.missing ? "" : "none";
      const diffCard = hasLib && !d.empty ? h("div.diff-card",
        h("div.diff-head", icons.icon("sliders", 16), h("b", t("What changed")), h("span.muted.small", ` · ${t("compared with")} ${catalog.source.label}`)),
        h("div.diff-row",
          h("span.diff-pill.add", `+${d.added} ${t("new")}`),
          h("span.diff-pill.gone", `−${d.missing} ${t("gone")}`),
          h("span.diff-pill.chg", `~${d.changed} ${t("changed")}`),
          h("span.diff-pill", `=${d.same} ${t("unchanged")}`))) : null;
      dom.replace(box, h("section.panel.import-result",
        h("h3.panel-title", icons.icon("check", 18), " ", t("Ready to import")),
        h("div.stat-grid.compact", W.stat(an.posts.length, "posts"), W.stat(an.withMedia, "with media"), W.stat(an.videos, "videos"), W.stat(an.creators, "creators"), W.stat(an.dropped || 0, "unreadable"), W.stat(an.adapter, "format")),
        sample.length ? h("div.import-sample", sample.map((p) => h("img", { src: media.thumb(p.media[0], 90), alt: "", loading: "lazy", decoding: "async" }))) : h("p.muted", t("No media posts found in this file.")),
        diffCard,
        modeSeg ? h("div.stack", h("div.row-btns", modeSeg, nameInput), goneRow) : null,
        h("div.row-btns",
          W.btn("Import", { icon: "upload", kind: "primary", onClick: async () => {
            try {
              const goneIds = (mode === "replace" && keepGone.checked && d.missingIds?.length) ? d.missingIds.slice() : null;
              const gonePosts = goneIds ? catalog.postsByIds(goneIds) : [];
              await importer.commit(an, { mode: mode as CommitOptions["mode"], name: mode === "new" ? nameInput.value.trim() || an.label : undefined });
              if (goneIds) {
                const c = activity.createCollection(t("Gone from bookmarks"));
                activity.addToCollection(c.id, goneIds);
                if (gonePosts.length) actions.toast(t("{n} posts kept in the collection", { n: gonePosts.length }), "success");
              }
              actions.toast(t("Imported {n} posts", { n: catalog.size }), "success"); nav.go("discover");
            } catch (err) { actions.toast((err as Error).message, "error"); }
          } }),
          W.btn("Cancel", { kind: "ghost", onClick: () => { preview = null; dom.clear(box); } }))));
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    return {
      id: "import", title: "Import", icon: "upload", route: "/import", nav: true, order: 120, key: "m",
      mount(outlet: HTMLElement): void {
        host = outlet; render();
        offs = [events.bus.on(EV.DATASET_PROGRESS, ({ phase, file }) => { if (phase === "dropped" && file) { if (host) analyzeFile(file); else pendingFile = file; } })];
      },
      unmount(): void { for (const off of offs) off(); offs = []; host = null; preview = null; },
      commands: (): FeatureCommand[] => [{ id: "import.open", title: "Import posts", icon: "upload", run: () => nav.go("import") }],
    };
  });
