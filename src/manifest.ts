/* ts-classic: assigned to window, not defined as an XR module (the loader reads it before XR).
   saves module manifest — the SINGLE list of stylesheets and scripts, in load order.
   Consumed by: index.html (via src/kernel/loader.js), tests/index.html, tests/run-node.mjs,
   tools/lint-deps.mjs. Add a new feature/adapter/module here (and only here).
   Rules: kernel first, boot.js last; everything in between is resolved lazily by the
   kernel, so the order inside a layer does not matter, but keep layers grouped. */
const manifest: XreelsManifest = {
  version: "1.1.0",
  styles: [
    "styles/tokens.css",
    "styles/base.css",
    "styles/components.css",
    "styles/shell.css",
    "styles/site-gate.css"
  ],
  vendor: [
    "vendor/hls.min.js"              // lazy-loaded only when HLS.js playback is needed
  ],
  /* Optional feature JS/CSS is loaded on first navigation (or palette use).
     Keeping paths here preserves the single-manifest and file:// guarantees. */
  lazyFeatures: [
    { id: "creators", title: "Creators", icon: "users", route: "/creators/:user?", nav: true, order: 40, key: "c", back: true, scripts: ["src/ui/masonry.js", "src/ui/tiles.js", "src/features/creators/index.js", "src/ui/tile.js", "src/ui/preview.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js"], styles: ["styles/features/tiles.css", "styles/features/creators.css"] },
    { id: "collections", title: "Collections", icon: "folder", route: "/collections/:id?", nav: true, order: 50, key: "o", back: true, scripts: ["src/ui/masonry.js", "src/ui/tiles.js", "src/features/collections/index.js", "src/ui/tile.js", "src/ui/preview.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js"], styles: ["styles/features/tiles.css", "styles/features/collections.css"] },
    { id: "insights", title: "Insights", icon: "chart", route: "/insights", nav: true, order: 60, key: "i", scripts: ["src/ui/charts.js", "src/features/insights/index.js"], styles: ["styles/features/insights.css"] },
    /* secondary (order ≥ 100): it joins the header's utility icons, the tablet chip
       rail and the phone "More" sheet instead of squeezing a seventh link into the
       desktop nav, which is already at its width at 1024px */
    { id: "history", title: "History", icon: "clock", route: "/history", nav: true, order: 105, key: "y", scripts: ["src/features/history/history-math.js", "src/features/history/index.js"], styles: ["styles/features/history.css"] },
    { id: "settings", title: "Settings", icon: "settings", route: "/settings", nav: true, order: 110, key: "s", scripts: ["src/features/settings/index.js", "src/ui/video-pool.js", "src/application/services/shuffle.js"], styles: ["styles/features/settings.css"] },
    /* next to History in the secondary group. Lazy like the rest: the page is opened on
       purpose, and the scan it drives is a service that is already eager because the feed
       asks it which posts to leave out. */
    { id: "unreachable", title: "Unreachable", icon: "alert", route: "/unreachable", nav: true, order: 108, key: "u", back: true, scripts: ["src/features/unreachable/index.js", "src/ui/post-menu.js"], styles: ["styles/features/unreachable.css"] },
    { id: "viewer", title: "Viewer", icon: "maximize", nav: false, order: 900, scripts: ["src/features/viewer/index.js", "src/ui/tiles.js", "src/ui/tile.js", "src/ui/preview.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js", "src/ui/transport.js", "src/ui/video-pool.js", "src/ui/zoom-gesture.js", "src/ui/zoom-math.js", "src/ui/media-feedback.js", "src/ui/image-wall.js", "src/ui/image-wall-math.js", "src/core/display/fit.js", "src/core/display/ambient.js", "src/infrastructure/media/player.js", "src/infrastructure/media/prefetch.js"], styles: ["styles/features/tiles.css", "styles/features/player.css", "styles/features/viewer.css"] },
    /* Reachable only by key (mod+k) or the header button, so it is pure payload until
       asked for: 9.0K of palette + 4.5K of its CSS off every first paint. app.lazyIntent
       loads it and then re-emits PALETTE_OPEN, so the keystroke still opens it first try. */
    /* The four screens that used to be parsed on every first paint whether or not
       anyone opened them: 78K of JS across three features plus 43K of CSS (editorial
       belongs to discover). /watch no longer pays for the library it will not show.
       The outlet renders a skeleton while a lazy route loads, and gives a cold deep
       link one immediately instead of an empty screen. */
    { id: "discover", title: "Discover", icon: "compass", route: "/discover", nav: true, order: 10, key: "d", scripts: ["src/ui/tiles.js", "src/ui/pull-to-shuffle.js", "src/ui/rail.js", "src/features/discover/index.js", "src/ui/tile.js", "src/ui/preview.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js", "src/core/ranking/rails.js", "src/core/display/ambient.js"], styles: ["styles/features/tiles.css", "styles/features/discover.css"] },
    { id: "library", title: "Library", icon: "grid", route: "/library", nav: true, order: 20, key: "l", scripts: ["src/ui/masonry.js", "src/ui/tiles.js", "src/ui/pull-to-shuffle.js", "src/features/library/index.js", "src/ui/tile.js", "src/ui/preview.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js"], styles: ["styles/features/tiles.css", "styles/features/library.css"] },
    /* Watch was the last feature still parsed on every first paint (79K of the 604K chain).
       It is a dock tab like Library, so it loads the same way: the dock link renders from
       this descriptor, the outlet shows its skeleton for the one chunk fetch, then the deck
       mounts. The player engine, its prefetcher and every watch-only UI module ride with it. */
    { id: "watch", title: "Watch", icon: "play", route: "/watch", nav: true, order: 30, key: "w", layout: "immersive", scripts: ["src/ui/transport.js", "src/ui/video-pool.js", "src/ui/zoom-gesture.js", "src/ui/zoom-math.js", "src/ui/media-feedback.js", "src/ui/image-wall.js", "src/ui/image-wall-math.js", "src/ui/idle.js", "src/core/media/actions.js", "src/core/display/fit.js", "src/core/display/ambient.js", "src/ui/post-menu.js", "src/ui/viewer-transition.js", "src/infrastructure/media/player.js", "src/infrastructure/media/prefetch.js", "src/features/watch/gesture.js", "src/features/watch/cell.js", "src/features/watch/index.js"], styles: ["styles/features/player.css", "styles/features/watch.css"] },
    { id: "import", title: "Import", icon: "upload", route: "/import", nav: true, order: 120, key: "m", scripts: ["src/core/adapters/twitter-web-exporter.js", "src/core/adapters/chrome-extension.js", "src/core/adapters/api-v2.js", "src/core/adapters/generic.js", "src/features/import/index.js"], styles: ["styles/features/import.css"] },
    { id: "palette", title: "Command palette", icon: "command", nav: false, order: 950, scripts: ["src/core/query/palette-rank.js", "src/features/palette/index.js", "src/application/services/shuffle.js"], styles: ["styles/features/palette.css"] },
  ],
  scripts: [
    "data/deleted-posts.js",
    "site.config.js",                 /* optional: the password of a deployed build */
    "src/kernel/kernel.js",
    "src/core/events.js",
    "src/core/domain/events.js",
    "src/core/util/index.js",

    "src/core/availability.js",

    "src/core/i18n/index.js",
    "src/core/domain/model.js",
    "src/core/adapters/registry.js",
    "src/core/adapters/common.js",
    "src/core/adapters/xdash.js",
    "src/core/adapters/reddit.js",
    "src/core/adapters/xreels.js",
    "src/core/query/search.js",
    "src/core/unreachable/policy.js",
    "src/core/unreachable/scan.js",
    "src/core/query/engine.js",
    "src/core/display/dock.js",

    "src/application/ports.js",
    "src/application/services/migrations.js",
    "src/application/services/diagnostics.js",
    "src/application/services/preferences.js",
    "src/application/services/activity.js",
    "src/application/services/unreachable.js",
    "src/application/services/catalog.js",
    "src/application/services/importer.js",

    "src/application/services/navigation.js",
    "src/application/services/startup-intent.js",
    "src/application/services/playback.js",
    "src/application/services/lock.js",
    "src/application/services/site.js",
    "src/application/services/media.js",
    "src/application/services/feed-context.js",
    "src/application/services/actions.js",
    "src/application/services/features.js",
    "src/application/services/lazy-intent.js",
    "src/infrastructure/storage/indexeddb.js",
    "src/infrastructure/storage/local.js",
    "src/infrastructure/storage/memory.js",
    "src/infrastructure/storage/auto.js",
    "src/infrastructure/datasources/index.js",
    "src/infrastructure/router/hash.js",
    "src/infrastructure/media/twimg.js",

    "src/infrastructure/media/offline.js",
    "src/infrastructure/media/sw-update.js",
    "src/infrastructure/platform/badge.js",
    "src/infrastructure/platform/install.js",
    "src/infrastructure/platform/index.js",
    "src/infrastructure/workers/index.js",
    "src/ui/dom.js",
    "src/ui/imageload.js",
    "src/ui/icons.js",
    "src/ui/toast.js",
    "src/ui/dialog.js",
    "src/ui/overlay-history.js",
    "src/ui/menu.js",

    "src/ui/widgets.js",

    "src/ui/keys.js",

    "src/shell/theme.js",
    "src/shell/layout.js",
    "src/shell/outlet.js",
    "src/shell/lock-gate.js",
    "src/shell/site-gate.js",
    "src/shell/availability.js",
    "src/shell/splash.js",
    "src/shell/app.js",

    "src/boot.js"
  ],
};

window.XREELS_MANIFEST = manifest;
