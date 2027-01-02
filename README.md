# saves — Blood edition

A local-first, cinematic viewer for your own X (Twitter) and Reddit bookmarks,
implemented in [Blood](https://github.com/anomalyco/blood) and rendered in the
browser by Blood's zero-import Wasm host. No server, no login, no sync: the
library is a pair of JSON exports (`data/x-posts.json`, `data/r-posts.json`)
sitting next to the app.

This repository is now **Blood-only**. The previous JavaScript PWA was removed
deliberately; it remains recoverable from git history on `main` before the
removal commit.

## Layout

- `blood/` — the app sources: `core/` (model, query, ranking, adapters),
  `app/` (state, update), `ui/` (theme, widgets), `features/` (screens),
  `draw.blood` (chrome/routing), `frame.blood` (Wasm export surface + JSON
  data bridge). Design law: `blood/DESIGN.md` (Edition 09 "Floating Chrome").
- `blood/web/` — the web host shell: gate page, bootstrap (`main.js`), vendored
  `pkg/ui/web` JS, service worker, PWA manifest, icons, and `build.sh`.
  See `blood/web/README.md`.
- `data/` — the canonical library JSON. Both the static exports and any
  drag-and-drop import land here; treat it as user data, not fixtures.
- `vendor/hls.min.js` — hls.js for non-Safari MSE playback; `build.sh` copies
  it into `dist/` and the host lazy-loads it.
- `xextension/` — the browser extension that captures bookmarks into exports.
- `docs/` — assorted project notes.

## Build & run

The app compiles to WebAssembly with the Blood toolchain (a `blood` binary
plus Clang 16+ for the wasm32 link):

```sh
git clone https://github.com/anomalyco/blood        # once, for std + pkg/ui
BLOOD_SRC=/path/to/blood ./blood/web/build.sh        # -> blood/web/dist/
python3 -m http.server --directory blood/web/dist 8000
```

`surface.wasm` is a build artifact and is **not committed**. Until it is
built, serving the page shows the deployment gate and then a fatal error —
that is expected, not a bug. Serving from the repo root instead works too
(`python3 -m http.server 8000`, open `/blood/web/`): the host auto-detects
the library at `../data` relative to the page.

## Deployment (Vercel)

Vercel serves the repo root; `vercel.json` rewrites `/` (and `/index.html`)
to `/blood/web/index.html`, so relative resolution keeps working
(`../data`, `../../vendor/hls.min.js`, `./sw.js`). The site gate is
configured by `blood/web/site.config.js` (served `no-store`); the service
worker is `blood/web/sw.js`.

Known pending work: the first real `blood build` of these sources. Static
audits pass, but API drift will only surface at compile time.
