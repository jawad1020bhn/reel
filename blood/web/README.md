# saves — Blood / WebAssembly build

The `saves` app rebuilt in [Blood](https://github.com/anomalyco/blood): all UI is
declared in `ui.View` (`blood/features/`, `blood/ui/`) and rendered in the browser
by Blood's zero-import Wasm host (`pkg/ui/web`). The previous JS PWA was removed
from this repo (recoverable from git history); this is now the only implementation.

## Build & run

Needs a `blood` binary and Clang 16+ (Blood's Wasm backend drives Clang/wasm-ld):

```sh
git clone https://github.com/anomalyco/blood   # once, for the std/pkg/ui libraries
BLOOD_SRC=/path/to/blood ./blood/web/build.sh
python3 -m http.server --directory blood/web/dist 8000
# open http://localhost:8000 — serve from the repo root instead if you want
# ../../data auto-detection: python3 -m http.server 8000 (repo root)
```

`build.sh` stages a workspace (std + `pkg/{verify,abi,color,gpu,motion,ui}` from
`$BLOOD_SRC`, this package as `pkg/saves`), runs `blood load`, then
`blood build saves --cdylib --target wasm32-unknown-unknown -o surface.wasm`, and
copies the host JS + `ui.wgsl` next to it in `dist/`. This mirrors Blood's own
`tools/ui-preview/build.sh` recipe.

## Layout

- `../` — the Blood sources (`core/`, `app/`, `ui/`, `features/`, `draw.blood`,
  `frame.blood` = the Wasm export surface + JSON data bridge).
- `abi.js editor.js host.js render.js touch.js trap.js viewport.js window.js` —
  vendored verbatim from `pkg/ui/web/js/` in the Blood repo, **except one patch**:
  `host.js` calls `globalThis.__savesFrame?.(frame)` after each committed frame
  (search for `saves (local patch)`). Re-vendor deliberately and re-apply it.
- `main.js` — bootstrap: prefetches library JSON, mounts the host with an `open`
  hook that ingests exports + restores the localStorage snapshot before frame 1,
  places real `<img>`/`<video>` into `v.surface` portal slots, reports watch
  progress, and saves snapshots (4 s interval, `visibilitychange`, `pagehide`).
- `index.html` — page shell. The host root is `#app`, **not** `#surface`
  (importing `host.js` auto-starts a preview when `#surface` exists).
- `build.sh` — staging + Wasm build (above).
- `sw.js` / `manifest.webmanifest` / `assets/icons/` — offline PWA shell.
- `site.config.js` — deployment passcode configuration (template, inert by
  default).

## Data flow & deployment differences vs the JS PWA

- Library JSON (`x-posts*.json`, `r-posts.json`) is **fetched by the page and
  ingested into Wasm** (`load_library` / `load_continuation` / `load_reddit`).
  Search order: `?data=<url>`, `../../data/`, `../data/`, `./data/`.
- Local state (stars, seen, progress, collections, history, prefs) persists via
  `snapshot_state`/`restore_state` to `localStorage` key
  `saves-blood-snapshot-v1` — it does **not** share storage with the JS PWA.
- `file://` double-click no longer works: module scripts + `surface.wasm` must
  be fetched over http(s), and the page CSP allows `wasm-unsafe-eval`. This
  conflicts with README §1 ("no build step / file:// support") — the Blood build
  is a separate deployment artifact, not a drop-in replacement.
- Videos have no native controls; Blood's transport buttons drive play/pause/
  mute/loop through `app_flags`, and `timeupdate` feeds `set_progress`.
  HLS plays natively on Safari and via lazy-loaded hls.js (MSE) elsewhere;
  `build.sh` copies `hls.min.js` from the repo-root `vendor/` into `dist/`.
- Tiles show poster stills; only Watch/Viewer/Hero portals load playable media.
- **Drag-and-drop import:** dropping export `.json` files anywhere on the page
  ingests them (format sniffed from the payload: X bookmarks → `load_library`,
  Reddit → `load_reddit`, anything else → `load_generic`).
- **PWA:** `manifest.webmanifest` + `sw.js` (registered when served over
  http(s)). The service worker stale-while-revalidates the shell (host JS,
  `surface.wasm`, `ui.wgsl`, icons, library JSON) and caches twimg/reddit media
  cache-first (full 200s up to 24 MB; range requests always hit the network).
  Bump `VERSION` in `sw.js` when the shell changes.
- **Deployment gate:** `site.config.js` (`window.XREELS_SITE`, same contract as
  the JS PWA) is checked on every load, never cached, and skipped on `file://`.
  Set `closed: true` to refuse boot, or a passcode via `hash` (hex
  `sha256(salt + ":" + password)`, see the comments in that file) / `password`.
  The JS PWA's opening-hours windows are **not** ported yet. As there, a
  client-side gate only stops casual visitors — the static files (including
  library JSON) stay public URLs; gate the deployment server-side for real
  protection.

## Status

UI design system (Edition 08 “Prism”): see [`../DESIGN.md`](../DESIGN.md).

Sources are written against the Blood `dev` tree API and statically audited
against it, but **not yet compiled** in the sandbox this was authored in (no
`blood`/Clang available). First `blood check`/`build` on a developer machine
may surface API drift (especially `std.json` derives, `ui.View` mutators, and
the surface-slot ABI). Run:

```sh
BLOOD_SRC=/path/to/blood blood --db db check pkg/saves   # inside the staged workspace
```
