/* features.settings — preferences, privacy (PIN, blur), data management, about. */
XR.define("features.settings", ["ui.dom", "ui.icons", "ui.widgets", "ui.dialog", "ui.keys", "app.ports.installApp", "app.prefs", "app.lock", "app.site", "app.activity", "app.catalog", "app.importer", "app.actions", "app.nav", "app.ports.storage", "app.ports.platform", "app.ports.offlineCache", "core.domain.model", "ui.videoPool"],
  function (dom: DomModule, icons: IconsModule, W: WidgetsModule, dialog: DialogModule, keys: KeysModule, install: InstallModule, prefs: PrefsModule, lock: LockModule, site: SiteModule, activity: ActivityModule, catalog: CatalogModule, importer: ImporterModule, actions: ActionsModule, nav: NavModule, storage: StoragePort, platform: PlatformPort, offline: OfflineCachePort, model: ModelModule, videoPool: VideoPoolModule) {
    "use strict";
    const h = dom.h;
    let host: HTMLElement | null = null;
    const P = <K extends keyof Prefs>(key: K): Prefs[K] => prefs.get(key);
    /** One setter for every control: toggles pass a boolean, segments a string. */
    const set = <K extends keyof Prefs>(key: K) => (v: string | boolean | number): void => { prefs.set({ [key]: v } as unknown as Partial<Prefs>); };

    const SECTIONS: [string, string, string][] = [
      ["appearance", "Appearance", "grid"],
      ["shuffle", "Shuffle", "shuffle"],
      ["sources", "Sources", "layers"],
      ["playback", "Playback", "play"],
      ["privacy", "Privacy", "shield"],
      ["data", "Data", "database"],
      ["about", "About & shortcuts", "keyboard"],
    ];

    function render(): void {
      dom.clear(host as HTMLElement);
      const page = h("div.settings", W.pageBar("Settings", `Local-first · ${storage.kind} · ${catalog.size} posts in this browser`));
      const nav = h("nav.settings-nav", { "aria-label": "Settings sections" },
        h("p.settings-nav-title", "On this page"),
        SECTIONS.map(([id, label, icon]) => h("a.settings-nav-link", { href: "#set-" + id, dataset: { section: id }, onclick: (e: MouseEvent) => { e.preventDefault(); scrollToSection(id); } }, icons.icon(icon, 14), h("span", label))),
        h("div.settings-nav-foot",
          W.btn("Reset preferences", { size: "sm", onClick: async () => { if (await dialog.confirm("Reset all preferences to defaults?")) { prefs.reset(); render(); } } }),
          h("p.muted.small", "Changes save instantly in this browser.")));
      const body = h("div.settings-body", mark(appearance(), "appearance"), mark(shuffle(), "shuffle"), mark(sources(), "sources"), mark(playback(), "playback"), mark(privacy(), "privacy"), mark(data(), "data"), mark(about(), "about"));
      page.append(h("div.settings-cols", nav, body));
      (host as HTMLElement).appendChild(page);
      observeSections(body, nav);
    }
    function mark(section: HTMLElement, id: string): HTMLElement {
      section.id = "set-" + id;
      section.dataset.section = id;
      section.classList.add("settings-section");
      return section;
    }
    function scrollToSection(id: string): void {
      const el = host as HTMLElement;
      const target = el.querySelector("#set-" + id) as HTMLElement | null;
      if (!target) return;
      const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 96;
      el.scrollTo({ top, behavior: "smooth" });
      setNavActive(id);
    }
    function setNavActive(id: string): void {
      for (const a of (host as HTMLElement).querySelectorAll(".settings-nav-link")) a.classList.toggle("is-active", (a as HTMLElement).dataset.section === id);
    }
    let spy: { disconnect(): void } | null = null;
    function observeSections(body: HTMLElement, nav: HTMLElement): void {
      spy?.disconnect();
      const el = host as HTMLElement;
      const links = nav.querySelectorAll(".settings-nav-link");
      const tops = (): Array<{ id: string | undefined; top: number }> => [...body.querySelectorAll(".settings-section")].map((s) => ({ id: (s as HTMLElement).dataset.section, top: s.getBoundingClientRect().top }));
      const onScroll = () => {
        const list = tops();
        const hit = list.filter((x) => x.top <= el.getBoundingClientRect().top + 160).pop() || list[0];
        if (hit) for (const a of links) a.classList.toggle("is-active", (a as HTMLElement).dataset.section === hit.id);
      };
      el.addEventListener("scroll", onScroll, { passive: true });
      spy = { disconnect: () => el.removeEventListener("scroll", onScroll) };
      onScroll();
    }
    function appearance(): HTMLElement {
      return W.section("Appearance", "Cinematic dark — tuned so the artwork does the talking",
        W.row("Density", "Tile size in grids", W.segmented([{ value: "compact", label: "Compact" }, { value: "cozy", label: "Cozy" }, { value: "comfortable", label: "Comfortable" }], P("density"), set("density"))),
        W.row("Tile shape", "", W.segmented([{ value: "natural", label: "Natural" }, { value: "portrait", label: "Portrait" }, { value: "square", label: "Square" }], P("tileShape"), set("tileShape"))),
        W.row("Tile details", "Creator and caption on tiles", W.segmented([{ value: "hover", label: "On hover" }, { value: "always", label: "Always" }, { value: "never", label: "Never" }], P("tileInfo"), set("tileInfo"))),
        W.row("Dim seen posts", "", W.toggle(P("seenDim"), set("seenDim"))),
        W.row("Hover preview", "Play a muted preview when the mouse rests on a video tile", W.toggle(P("hoverPreview"), set("hoverPreview"))),
        W.row("Reduce motion", "", W.segmented([{ value: "system", label: "System" }, { value: "on", label: "On" }, { value: "off", label: "Off" }], P("reduceMotion"), set("reduceMotion"))), W.row("Lean visual effects", "Reduce blur and heavy shadows for slower phones", W.toggle(P("leanEffects"), set("leanEffects"))),
        W.row("Start on", "", W.segmented([{ value: "discover", label: "Discover" }, { value: "library", label: "Library" }, { value: "watch", label: "Watch" }], P("landing"), set("landing"))));
    }
    /* Which sites appear in the app. Turning one off hides its posts everywhere
       (rails, search, library, creators, counts); the posts stay loaded, so turning it
       back on is instant and needs no re-import. */
    function sources(): HTMLElement {
      const counts = catalog.countByPlatform();
      const rd = importer.redditStatus();
      const xFrom = catalog.source?.library?.label || catalog.source?.label;
      const xText = counts.x
        ? `${dom.compact(counts.x)} saved posts${xFrom && catalog.source?.id !== "reddit" && catalog.source?.id !== "none" ? " from " + xFrom : ""}`
        : "No X library loaded. Import one on the Import page.";
      const redditText = {
        ready: `${dom.compact(counts.reddit)} saved posts from ${rd.label}`,
        missing: `No ${rd.label} found. Save your Reddit export there as ${rd.label.split("/").pop()} and reload.`,
        error: `Could not read ${rd.label}: ${rd.error || "unknown error"}`,
        unavailable: `Reddit posts are read from ${rd.label} over http(s). Not available when the app is opened from a file.`,
      }[rd.state] || "";
      /* Updated in place when a toggle changes, so the explanation appears at once. */
      const note = h("p.muted.small", "Both sources are off, so nothing is shown. Turn one back on to see your saves.");
      note.hidden = !(!P("showX") && !P("showReddit"));
      /* Reddit's sub-option: keep its photos and galleries, drop its videos. It only means
         something while Reddit posts are shown, so it follows the parent switch. */
      const redditVideos = catalog.all.reduce((n, p) => n + (p.platform === "reddit" && model.hasVideo(p) ? 1 : 0), 0);
      const imagesText = counts.reddit
        ? (redditVideos
          ? `Photos and galleries only — hides ${redditVideos === 1 ? "the 1 Reddit video" : dom.compact(redditVideos) + " Reddit videos"} in your library`
          : "Photos and galleries only — your Reddit library has no videos right now")
        : "Photos and galleries only — Reddit videos are kept out once a Reddit library is loaded";
      const imagesToggle = W.toggle(P("redditImagesOnly"), set("redditImagesOnly"), { disabled: !P("showReddit") });
      const imagesRow = W.row("Images only", imagesText, imagesToggle, { cls: "row-sub" });
      imagesRow.setAttribute("aria-disabled", P("showReddit") ? "false" : "true");
      const onSource = (key: "showX" | "showReddit") => (on: boolean): void => {
        set(key)(on);
        note.hidden = !(!P("showX") && !P("showReddit"));
        if (key === "showReddit") { imagesToggle.setDisabled(!on); imagesRow.setAttribute("aria-disabled", on ? "false" : "true"); }
      };
      return W.section("Sources", "Choose which saved posts appear in the app",
        W.row("Show X posts", xText, W.toggle(P("showX"), onSource("showX"))),
        W.row("Show Reddit posts", redditText, W.toggle(P("showReddit"), onSource("showReddit"))),
        imagesRow,
        note);
    }
    /* Shuffle: what the smart order optimises for. The three modes run the same
       algorithm with different weights (see core.query.engine smartShuffle). */
    function shuffle(): HTMLElement {
      /* dwell rows, not log rows: this row is about what the *shuffle* can learn from */
      const learned = activity.learnedCount();
      return W.section("Shuffle", "How the smart order picks what comes next",
        W.row("Style", "Fresh favours just-saved posts · Balanced mixes everything · Discovery widens the range beyond creators you already open",
          W.segmented([{ value: "fresh", label: "Fresh" }, { value: "balanced", label: "Balanced" }, { value: "discovery", label: "Discovery" }], P("shuffleMode"), set("shuffleMode"))),
        W.row("Learn from my history", "Watched time, quick skips and each creator's record shape the weights (opens fade over 90 days). Off = a plain unseen-first shuffle",
          W.toggle(P("shuffleLearn") !== false, set("shuffleLearn"))),
        W.row("New deck on reload", "On = every page load deals a fresh order. Off = the deck from earlier today is resumed, so a mid-scroll reload keeps its place", W.toggle(P("shuffleFreshDeck") !== false, set("shuffleFreshDeck"))),
        W.row("Explain the order", "Open the deck with a note under every tile saying what moved it — attention, skips, affinity, or a spread rule it had to break",
          W.btn("Explain my deck", { icon: "info", size: "sm", onClick: explainDeck })),
        W.row("What it has learned", learned ? `${learned} post${learned === 1 ? "" : "s"} with watched time (photos in the Viewer included), ${activity.counts().opened} opened` : "Nothing yet — watch a few posts in the feed or open a photo, and the order starts adapting",
          h("div.row-btns", W.btn("Forget this", { icon: "trash", kind: "danger", onClick: async () => { if (await dialog.confirm("Clear watched time, skips and the last deck? Stars, seen marks and collections stay.", { ok: "Forget", danger: true })) { activity.clearDeck(); activity.clearSignals(); actions.toast("Shuffle history cleared", "success"); render(); } } }))));
    }
    /** Deal the same deck the Library would, then show the engine's reason table. */
    function explainDeck(): void {
      const deck = (XR.resolve("app.shuffle") as ShuffleModule).explain({ limit: 12 });
      const head = h("p.muted.small", `${deck.total} posts in the deck · showing the first ${deck.rows.length} · seed ${deck.seed}`);
      const rows = deck.rows.map((r) => {
        const reasons: DomChild[] = [];
        if (r.lead) reasons.push(h("span.exp-tag.exp-lead", "lead slot"));
        for (const n of r.notes) reasons.push(h("span.exp-tag", n));
        for (const b of r.broke) reasons.push(h("span.exp-tag.exp-broke", "broke: " + b));
        return h("div.exp-row",
          h("span.exp-rank", String(r.rank)),
          h("span.exp-who", "@" + r.creator),
          h("span.exp-kind", r.kind),
          h("span.exp-why", reasons.length ? reasons : h("span.exp-tag", "neutral weight")),
          h("span.exp-weight", r.weight.toFixed(2)));
      });
      dialog.open({ title: "Smart shuffle", size: "lg", body: h("div.stack", head, h("div.exp-table", rows)),
        actions: [{ label: "Shuffle again", kind: "primary", run: () => { dialog.closeAll(); explainDeck(); } }, { label: "Done", kind: "ghost" }] });
    }
    function playback(): HTMLElement {
      return W.section("Playback", "How the feed behaves while you watch",
        W.row("Tiles open in", "Auto sends videos to the Watch feed, photos & albums to the Viewer", W.segmented([{ value: "auto", label: "Auto" }, { value: "viewer", label: "Viewer" }, { value: "watch", label: "Watch feed" }], P("tileOpens"), set("tileOpens"))),
        W.row("Start muted", "Browsers block autoplay with sound until you interact", W.toggle(P("startMuted"), set("startMuted"))),
        W.row("Loop short clips", "Clips up to 60 s repeat instead of advancing", W.toggle(P("loopShorts"), set("loopShorts"))),
        W.row("Auto-advance", "Move to the next post when a video ends", W.toggle(P("autoAdvance"), set("autoAdvance"))),
        W.row("Images auto-advance", "Seconds before the feed moves past a photo (0 = never)", W.numberInput(P("imageSeconds"), set("imageSeconds"), { min: 0, max: 60, suffix: "s" })),
        W.row("Fit", "Auto = fill the screen for vertical clips on phones, letterbox elsewhere", W.segmented([{ value: "auto", label: "Auto" }, { value: "contain", label: "Fit" }, { value: "cover", label: "Fill" }], P("fit"), set("fit"))),
        W.row("Remember position", "Resume long videos where you left them", W.toggle(P("rememberProgress"), set("rememberProgress"))),
        W.row("Preload neighbours", "Warm up the next clip while you watch", W.toggle(P("preload"), set("preload"))),
        W.row("Preload depth", "How far ahead to warm: Near = 2 clips, Deep = 3 (more mobile data)", W.segmented([{ value: "near", label: "Near" }, { value: "deep", label: "Deep" }], P("preloadDepth"), set("preloadDepth"))),
        W.row("One post per wheel notch", "Off = free scrolling with a mouse wheel", W.toggle(P("wheelStep"), set("wheelStep"))),
        W.row("“Short” means up to", "Threshold between Shorts and Long videos", W.numberInput(P("shortMaxSeconds"), (v) => prefs.set({ shortMaxSeconds: Math.max(10, v || model.SHORT_MAX_SECONDS) }), { min: 10, max: 3600, suffix: "s" })),
        /* Edition 06: playerEngine is resolved optionally — a hard dep broke cold
           deep-links to Settings (infra.media.player only ships with Watch/Viewer). */
        W.row("HLS engine", playerCanHls() ? "hls.js loaded — streams fall back to HLS when MP4 fails" : "hls.js loads on demand for HLS streams; MP4 plays without it", null));
    }
    function playerCanHls(): boolean {
      try { return !!(XR.resolve("app.ports.playerEngine") as PlayerEnginePort | undefined)?.canHls(); } catch { return false; }
    }
    function privacy(): HTMLElement {
      const pinRow = W.row("PIN lock", lock.isEnabled() ? "A PIN is required when the app opens" : "Ask for a PIN when the app opens", h("div.row-btns",
        lock.isEnabled() ? W.btn("Change", { icon: "edit", onClick: changePin }) : null,
        lock.isEnabled() ? W.btn("Remove", { icon: "unlock", kind: "danger", onClick: removePin }) : W.btn("Set PIN", { icon: "lock", kind: "primary", onClick: setPin })));
      /* The site password belongs to the deployment (site.config.js), not to this
         browser — it is never stored, so it can only be explained here. */
      const siteRow = site.isEnabled()
        ? W.row("Site password", site.applies()
          ? "This deployment asks for a password every time the app opens. It is set in site.config.js and never remembered by the browser."
          : "A site password is configured in site.config.js, but it does not apply to a copy opened straight from a file.", null)
        : null;
      return W.section("Privacy", "Everything stays in this browser. Nothing is sent anywhere.",
        siteRow,
        pinRow,
        W.row("Auto-lock", "Lock again after the tab has been hidden for this long (0 = only on launch)", W.numberInput(P("lockMinutes"), set("lockMinutes"), { min: 0, max: 600, suffix: "min" })),
        W.row("Blur thumbnails", "Grids and rails are blurred until you hover or tap (shift+B)", W.toggle(P("blur"), set("blur"))),
        W.row("Discreet tab", "Neutral title and icon in the browser tab", W.toggle(P("discreet"), set("discreet"))),
        W.row("Hide sensitive posts", "Posts X marked as sensitive, and NSFW Reddit posts, are kept out of every list", W.toggle(P("hideSensitive"), set("hideSensitive"))));
    }
    async function setPin(): Promise<void> {
      const pin = await dialog.prompt("Choose a PIN (4–8 digits). There is no recovery: forgetting it means erasing local data.", { title: "Set a PIN", type: "password", placeholder: "••••", ok: "Next" });
      if (!pin) return;
      if (!/^\d{4,8}$/.test(pin)) return actions.toast("PIN must be 4–8 digits", "error");
      const again = await dialog.prompt("Type it again.", { title: "Confirm PIN", type: "password", ok: "Set PIN" });
      if (again !== pin) return actions.toast("PINs didn't match", "error");
      const hint = await dialog.prompt("Optional hint shown on the lock screen.", { title: "Hint", placeholder: "e.g. the usual", ok: "Save" });
      await lock.enable(pin, hint || "");
      actions.toast("PIN enabled", "success"); render();
    }
    async function changePin(): Promise<void> { const old = await dialog.prompt("Current PIN", { title: "Change PIN", type: "password" }); if (old == null) return; if (!(await lock.verify(old))) return actions.toast("Wrong PIN", "error"); await setPin(); }
    async function removePin(): Promise<void> { const old = await dialog.prompt("Enter your PIN to remove the lock.", { title: "Remove PIN", type: "password", ok: "Remove" }); if (old == null) return; if (await lock.disable(old)) { actions.toast("PIN removed", "success"); render(); } else actions.toast("Wrong PIN", "error"); }

    function data(): HTMLElement {
      const c = activity.counts();
      const src = catalog.source;
      const est = h("span.muted.small", "…");
      storage.estimate().then((e) => { est.textContent = e ? `${dom.bytes(e.used)} used of ${dom.bytes(e.quota)}` : ""; });
      const libs = h("div.lib-list", W.spinner());
      importer.libraries().then((items) => dom.replace(libs, items.map((d) => libraryRow(d, d.id === (src?.id === "auto" ? "auto" : src?.library?.id || src?.id)))));
      return W.section("Data", "Libraries, backups and the storage this browser gives us",
        W.row("Libraries", "Switch, rename or remove the libraries stored in this browser", h("div.stack", libs, h("div.row-btns",
          W.btn("Import / replace", { icon: "upload", kind: "primary", size: "sm", onClick: () => nav.go("import") }),
          W.btn("Re-read file", { icon: "refresh", size: "sm", title: "Clear the cache of data/posts.js and read it again", onClick: async () => { await importer.reload(); actions.toast("Posts reloaded", "success"); render(); } })))),
        src?.error ? W.row("Last error", src.error, null, { cls: "row-error" }) : null,
        W.row("Keep text-only X posts", "Show X bookmarks without media (hidden by default). Reddit saves without media are never shown", W.toggle(P("keepTextOnly"), async (v) => { prefs.set({ keepTextOnly: v }); await importer.boot(); })),
        W.row("Local media folder", "Optional: a folder next to index.html holding <postId>_<n>.mp4/.jpg and <postId>_<n>-audio.mp4 (Reddit video sound); played before the CDN", h("input.input", { value: P("localMediaDir"), placeholder: "media", onchange: (e: Event) => prefs.set({ localMediaDir: (e.target as HTMLInputElement).value.trim() }) })),
        /* This used to be a second, poster-only checker with its own "hide them all" button,
           which is exactly how a post could be hidden because its THUMBNAIL 404'd while the
           clip was fine. There is one checker now, on its own page, and it probes the media
           the player actually needs. What stays here is the switch and a way in. */
        W.row("Unreachable posts", "Posts whose media a scan found missing. Keep them out of the feeds without deleting anything — they stay openable on this page.",
          h("div.row-btns",
            W.toggle(P("hideUnreachable") === true, (v) => { XR.resolve("app.unreachable").setFilter(v); render(); }),
            W.btn("Open Unreachable", { icon: "alert", size: "sm", onClick: () => nav.go("unreachable") }))),
        /* Offered only when the browser has a real prompt and the user has not
           already installed or dismissed it. Never a banner, never a nag. */
        install.shouldOffer
          ? W.row("Install as an app", "Puts saves on your home screen with its own icon, no browser bars, and the launcher shortcuts (Watch, Shuffle, Library)",
              h("div.row-btns", W.btn("Install", { icon: "download", onClick: async () => {
                const outcome = await install.prompt();
                if (outcome === "accepted") actions.toast("Installed", "success");
                else install.dismiss();
                render();
              } })))
          : null,
        W.row("Watch history", c.watched ? `${c.watched} visits logged · the shuffle reads it, and so does History` : "Nothing logged yet — visits are recorded as you watch", h("div.row-btns",
          W.btn("Open History", { icon: "clock", onClick: () => nav.go("history") }))),
        W.row("Your activity", `${c.seen} seen · ${c.starred} starred · ${c.hidden} hidden · ${c.collections} collections · ${c.progress} in progress`, h("div.row-btns",
          W.btn("Export", { icon: "download", title: "Save stars, collections, history as JSON", onClick: () => platform.download(JSON.stringify(activity.exportState(), null, 1), `saves-activity-${new Date().toISOString().slice(0, 10)}.json`) }),
          W.btn("Restore", { icon: "upload", onClick: restoreActivity }))),
        W.row("Export library", "The X library as JSON (re-importable) or as a ready data/posts.js. Reddit posts are read from data/r-posts.json and are not exported here.", h("div.row-btns",
          W.btn("JSON", { icon: "download", onClick: () => platform.download(importer.exportPosts(importer.libraryPosts()), "posts.saves.json") }),
          W.btn("posts.js", { icon: "download", onClick: () => platform.download(importer.exportPosts(importer.libraryPosts(), { asScript: true }), "posts.js") }))),
        /* row() runs its description through t(), which hands a node back untouched,
           so the placeholder span is patched in place once the estimate arrives. */
        W.row("Storage", est as unknown as string, h("div.row-btns",
          W.btn("Reset preferences", { onClick: async () => { if (await dialog.confirm("Reset all preferences to defaults?")) { prefs.reset(); render(); } } }),
          W.btn("Erase everything", { icon: "trash", kind: "danger", onClick: async () => { if (await dialog.confirm("Erase stars, collections, history, PIN, imported posts and preferences from this browser? data/posts.js is not affected.", { ok: "Erase", danger: true })) { await lock.forceReset(); await activity.resetAll(); await storage.clear(); location.reload(); } } }))),
        W.row("Offline cache", offlineNote() as unknown as string, h("div.row-btns",
          W.toggle(P("offlineCache"), async (v) => { prefs.set({ offlineCache: v }); if (v) { await offline.start({ enabled: true }); await offline.warmShell(); } render(); }),
          W.btn("Clear media", { icon: "trash", title: "Forget cached video and audio; the app itself still opens instantly", onClick: async () => { const ok = await offline.clearMedia(); actions.toast(ok ? "Cached media cleared" : "Nothing cached yet", ok ? "success" : "info"); render(); } }))),
        W.row("Debug panel", "Environment, boot timings and the last events — handy when reporting a problem", W.btn("Open", { icon: "info", onClick: debugPanel })));
    }
    /** Human size of what the service worker is holding for this device. The number
        arrives asynchronously, so the row is patched in place instead of re-rendering. */
    function offlineNote(): string | HTMLElement {
      if (!offline.supported) return "Not available when opened from a file — the browser only allows this on a hosted copy";
      if (prefs.get("offlineCache") === false) return "Off — every visit downloads the app and its clips again";
      const note = h("span", "On — keeping the app and watched clips on this device");
      offline.usage().then((u) => {
        if (u && u.bytes) note.textContent = `On — ${dom.bytes(u.bytes)} cached (${u.entries} files)`;
      }, () => {});
      return note;
    }

    function libraryRow(d: LibraryEntry, active: boolean): HTMLElement {
      const when = d.at ? new Date(d.at).toLocaleDateString() : "";
      return h("div.lib-row", { class: active ? "active" : "" },
        h("button.lib-main", { onclick: async () => { if (!active) { try { await importer.switchTo(d.id); render(); } catch (e) { actions.toast((e as Error).message, "error"); } } } },
          icons.icon(d.builtin ? "database" : "layers", 16),
          h("div.lib-text", h("div.lib-name", d.label), h("div.lib-meta", `${dom.compact(d.count || 0)} posts${d.adapter ? " · " + d.adapter : ""}${when ? " · " + when : ""}`),
            // One library spread over data/x-posts.json, data/x-posts2.json …: show what each file contributed.
            d.parts && (d.parts.length > 1 || d.parts.some((p) => p.error))
              ? h("div.lib-files", d.parts.map((p, i) => h("span", { class: p.error ? "skipped" : "" }, `${i ? " + " : ""}${p.label} ${p.error ? `(skipped: ${p.error})` : `(${dom.compact(p.count)})`}`)))
              : null),
          active ? h("span.badge.badge-accent", "Active") : null),
        d.builtin ? null : h("div.row-btns",
          W.iconBtn("edit", "Rename…", async () => { const name = await dialog.prompt("", { title: "Rename library", value: d.label, ok: "Save" }); if (name) { await importer.renameLibrary(d.id, name); render(); } }, { size: 16 }),
          W.iconBtn("trash", "Remove", async () => { if (await dialog.confirm(`Remove “${d.label}” from this browser?`, { ok: "Remove", danger: true })) { await importer.removeLibrary(d.id); actions.toast("Library removed", "success"); render(); } }, { size: 16, cls: "btn-danger-ghost" })));
    }

    /* Whether the decoder pool is actually working. A pooled swipe should show hits
       climbing; hits stuck at zero means every swipe is still cold, which is the exact
       regression this whole mechanism exists to prevent. */
    function poolTable(): HTMLElement {
      const s = videoPool.stats();
      const total = s.hits + s.misses;
      return h("div.boot-budget",
        h("p.boot-verdict", { class: total && s.hits / total > 0.5 ? "ok" : "warn" },
          `${s.size}/${s.capacity} decoders warm · ${s.hits + s.misses} lookups`),
        total ? h("p.muted.small", `${s.hits} warm hits, ${s.misses} cold — ${Math.round((s.hits / total) * 100)}% of swipes reused a decoder`) : h("p.muted.small", "No swipes yet on this page load."));
    }
    /* The boot budget, on screen: what each phase of boot cost, which one is the worst, and
       whether the whole thing fits. Numbers, not a JSON dump — "it feels slow" is a dispute
       between two people about one sentence, and a table ends it. */
    function budgetTable(budget: BootBudget): HTMLElement {
      if (!budget.steps.length) return h("p.muted.small", "No boot marks recorded on this page load.");
      const verdict = budget.complete
        ? (budget.withinBudget ? `within budget (${budget.budgetMs}ms)` : `${budget.overByMs}ms over budget (${budget.budgetMs}ms)`)
        : "incomplete — boot did not reach app:ready";
      return h("div.boot-budget",
        h("p.boot-verdict", { class: budget.complete && budget.withinBudget ? "ok" : "warn" },
          `${budget.totalMs}ms of app work · ${verdict}`),
        h("table.boot-phases", h("tbody", budget.phases.map((p) => h("tr", { class: p === budget.slowest ? "slowest" : "" },
          h("td", p.from.replace(/:.*/, "") + " → " + p.to.replace(/:.*/, "")),
          h("td.num", p.ms + "ms"),
          h("td.bar", h("i", { style: { width: Math.max(2, Math.round((p.ms / Math.max(1, budget.slowest?.ms || 1)) * 100)) + "%" } })))))),
        budget.networkMs !== null ? h("p.muted.small", `plus ${budget.networkMs}ms fetching the scripts — ${budget.toFirstScreenMs}ms total to first screen`) : null);
    }
    async function debugPanel(): Promise<void> {
      const diag = XR.resolve("app.diagnostics") as DiagnosticsModule;
      const snap = await diag.snapshot();
      /* marks are replayed from the browser's own perf timeline, so the table works even
         when the panel is opened long after boot */
      try {
        for (const m of performance.getEntriesByType?.("mark") || []) {
          if (!m.name.startsWith("xreels:") || m.name.startsWith("xreels:diag:")) continue;
          diag.markAt(m.startTime, m.name.slice("xreels:".length));
        }
      } catch { /* no perf timeline */ }
      const budget = diag.bootReport();
      const pre = h("pre.debug-pre", JSON.stringify(snap, null, 1));
      dialog.open({ title: "Debug panel", size: "lg",
        body: h("div.stack",
          h("p.muted.small", `${snap.env.version} · ${snap.env.protocol} · storage: ${snap.env.storage} · ${snap.env.viewport}`),
          h("h3", "Boot budget"),
          budgetTable(budget.budget),
          h("h3", "Video pool"),
          poolTable(),
          budget.navigation?.firstContentfulPaintMs ? h("p.muted.small", `first contentful paint: ${budget.navigation.firstContentfulPaintMs}ms`) : null,
          h("h3", "Everything else"),
          pre),
        actions: [{ label: "Copy report", kind: "primary", close: false, run: () => { platform.copy(JSON.stringify({ ...snap, boot: budget }, null, 1)); actions.toast("Copied", "success"); } }, { label: "Done", kind: "ghost" }] });
    }
    function restoreActivity(): void {
      const input = h("input", { type: "file", accept: ".json,application/json", style: { display: "none" }, onchange: async () => {
        const f = (input.files as FileList)[0]; if (!f) return;
        try { const obj = JSON.parse(await f.text()); const merge = await dialog.confirm("Merge with the current activity? (Cancel = replace it entirely)", { ok: "Merge", cancel: "Replace" }); activity.importState(obj, { merge }); actions.toast("Activity restored", "success"); render(); }
        catch (err) { actions.toast("Not a valid backup: " + (err as Error).message, "error"); }
      } });
      document.body.appendChild(input); input.click(); setTimeout(() => input.remove(), 60000);
    }
    function about(): HTMLElement {
      const list = keys.list().filter((k) => k.desc);
      const groups: Record<string, KeyHelpEntry[]> = {};
      for (const k of list) (groups[k.scope] ||= []).push(k);
      return W.section("About & shortcuts", "saves — a local-first viewer for your bookmarks. Open-source, no server, no tracking.",
        h("div.shortcut-cols", Object.entries(groups).map(([scope, items]) => h("div.shortcut-group", h("h3", scope === "global" ? "Everywhere" : scope[0].toUpperCase() + scope.slice(1)), items.map((k) => h("div.shortcut", W.kbd(k.combo.replace("mod", platform.isTouch() ? "ctrl" : navigator.platform?.includes("Mac") ? "⌘" : "ctrl").replace("arrow", "")), h("span", k.desc)))))),
        h("p.muted.small", "Watch gestures: swipe or wheel to move · tap to pause · double-tap to star · hold for 2× · drag sideways to seek."));
    }
    return {
      id: "settings", title: "Settings", icon: "settings", route: "/settings", nav: true, order: 110, key: "s",
      mount(outlet: HTMLElement, route: Route): void {
        host = outlet; render();
        if (route?.query?.explain) setTimeout(explainDeck, 60);
        /* ?diag=1 opens the boot budget directly. The plan asked for the number to be
           surfaced in ?diag=1 and it never was — Settings → About → Debug panel was the
           only way in, which is not a thing you do while complaining that boot is slow. */
        if (route?.query?.diag) setTimeout(debugPanel, 80);
      },
      unmount(): void { host = null; },
      commands: (): FeatureCommand[] => [
        { id: "settings.open", title: "Open Settings", icon: "settings", run: () => nav.go("settings") },
        { id: "settings.blur", title: "Toggle privacy blur", icon: "eyeOff", run: () => prefs.set({ blur: !prefs.get("blur") }) },
        { id: "settings.discreet", title: "Toggle discreet tab title", icon: "shield", run: () => prefs.set({ discreet: !prefs.get("discreet") }) },
        { id: "shuffle.explain", title: "Shuffle: why is my deck in this order?", icon: "info", run: () => { nav.go("settings"); setTimeout(explainDeck, 60); } },
        { id: "shuffle.reshuffle", title: "Shuffle: deal a new deck", icon: "shuffle", run: () => nav.go("library", {}, { sort: "smart", seed: 1 + Math.floor(Math.random() * 2147483646) }) },
        { id: "settings.lock", title: lock.isEnabled() ? "Lock now" : "Set a PIN", icon: "lock", run: () => (lock.isEnabled() ? lock.lock() : nav.go("settings")) },
      ],
    };
  });
