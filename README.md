# XReels — `saves` v2

A private, local-first cinema for your own bookmarks. The library is a JSON export
sitting next to the app; there is no account, no server, no sync. Playback is
local, the artwork is the interface, and the chrome is **liquid glass**.

This is a from-scratch rebuild of the UI on **React 19 + Vite + Tailwind CSS v4**,
using [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (MIT) for the
glass controls. The previous vanilla, `file://`-first implementation is kept, frozen,
under [`legacy/`](legacy/README.md) for reference and rollback.

---

## 1. What changed, and what it costs

| | v1 (legacy) | v2 (this app) |
|---|---|---|
| Runtime | vanilla JS (`XR.define`), plain CSS, **no build** | React 19, TypeScript, **Vite build** |
| Opening it | double-click `index.html` (`file://`) | `npm run dev`, or serve `dist/` |
| Chrome | flat cinematic surfaces | **Liquid Glass UI** (WebGL2) + CSS glass |
| Screens | 12 vanilla features | 10 routed screens + viewer overlay + command palette |
| Tests | 359 unit tests over pure modules | TypeScript gate + data test + jsdom app test |

Honest trade-off: **`file://` is gone.** A React/Vite bundle needs an origin, and the
glass engine needs a canvas it is allowed to read. Data still never leaves the
browser, and the build output is a static folder that any host can serve.

## 2. Run it

```bash
npm install          # dev-only toolchain + React + UI SDK
npm run dev          # http://localhost:5173
npm run build        # tsc --noEmit && vite build → dist/
npm run preview      # serve dist/ (a deployment build: the passcode gate applies)
npm test             # typecheck + data test + jsdom app test
```

`npm run dev` reads the library from `data/` in the repository (see §3) and skips the
deployment passcode unless you ask for it with `?gate=1`.

## 3. Data

All files are optional; absent files are normal. Nothing is copied into Git twice:
a Vite plugin streams these paths in dev/preview and copies them into `dist/` on
build.

| File | Read when |
|---|---|
| `data/x-posts.json` | the main X bookmark export (`{ export_version, bookmarks: [...] }`) |
| `data/x-posts2.json` … `x-posts24.json` | **continuations** — every number in the window is probed in parallel; the numbers need not be consecutive |
| `data/r-posts.json` | Reddit saved posts (`{ export_version: 2, posts: [...] }`) |
| any dropped `.json` | Import screen: X, Reddit, the app's own `saves-…` export, or a plain array of posts |

Merging is by post id; the most recent capture wins, and an older capture fills in
media the newer one lost. Adapters live in `src/data/adapters.ts`; the loader and
merge in `src/data/catalog.ts`.

**Reading 13 MB without freezing the page.** Three things, in order:

1. `data/catalog.worker.ts` fetches and `JSON.parse`s the export **in a worker**, so
   the first frame after the passcode never waits for a parse. Browsers without
   workers (and the tests) fall back to the same code inline.
2. The main window is handed over on its own (`onPartial`) and painted, while the
   continuation files are probed in parallel and merged behind it.
3. The finished catalog is kept in **IndexedDB** under a hash of the files that Vite
   injects at build time (`__DATA_VERSION__`). A second visit reads nothing from the
   network — replace the export and the hash changes, so the copy is thrown away.

Dropped files are merged into the session only (not persisted). **Rescan** ignores
the cached copy and reads the files again.

## 4. Screens

| Route | What it is |
|---|---|
| `#/watch` | Reels: full-bleed media, tap to hush, swipe / J / K / arrows for the next, a progress hairline, the handle, and four actions (star, reel, mute, original). No caption, no counts, no chevrons |
| `#/discover` | Feature, **slide-to-shuffle**, keep-watching, fresh finds, creators, tags |
| `#/library` | Masonry of every saved post, kind/source filters, sort (glass select), search, infinite scroll |
| `#/collections` | Reels: create, rename, remove, play, **slide to delete** |
| `#/creators`, `#/creator/:handle` | Everyone you keep, and one creator's shelf |
| `#/insights` | Counts, captures per month, media mix, top creators, replays, tags |
| `#/history` | Watch log grouped by day, progress, filters, **slide to clear** |
| `#/import` | Drop zone, file list, rescan, skipped files |
| `#/settings` | Playback switches + volume lens, motion/ambience, density, opening screen, device data |
| `#/unreachable` | Posts whose media failed: filter switch, restore, re-probe the CDN |
| `⌘K` / `/` | Command palette: sections, posts, creators, actions |

## 5. The glass

`src/components/liquid-glass/` is the upstream kit, **vendored verbatim** (files +
`controls/`) from `bilalgursen/liquid-glass` at the commit recorded in
`src/components/liquid-glass/VENDORED.md`. Do not edit it: customise through props,
`className` and CSS variables. It draws its glass in WebGL2 and falls back to plain
frosted panels without it.

Used here: `GlassDialog` (the command palette, dialogs), `GlassSelect`,
`GlassSlideToConfirm` (deliberate destructive actions), `GlassCard`, `GlassTabs`,
`GlassButton`, `GlassActionButton`, `Switch`, `RangeSlider`, `GlassMenu`,
`GlassCounter`, `GlassLens`.

**Chrome is CSS, interactions are glass.** The dock, the header and its menu, the
toasts, the loading and error panels, the passcode card and every chip and tile
label wear `.glass` — the same material in CSS. The kit draws what you touch and
then dismiss. Two reasons:

- a grid of 54 tiles must not ask for 54 WebGL canvases;
- the dock and the menu used to be WebGL surfaces that re-read the page behind them
  on every scroll. That was the biggest cost on a phone, and the kit's light
  material read as a white slab over the dark page. They are plain DOM now.

Because of that split, **the glass engine is not in the boot chunk**: the app opens,
the passcode works and the cinema plays with no WebGL context at all; the engine
arrives with the first dialog, select or switch. Bundle: ~287 kB / 90 kB gzip for
the first screen, the rest in per-screen chunks.

**On a small device it goes flat.** `src/lib/perf.ts` reads `deviceMemory`,
`hardwareConcurrency`, Save-Data and the connection type before the first paint and
writes `<html data-perf="low">`. That removes `backdrop-filter`, the film grain, the
blurred backdrop copy behind the letterbox and the long entrances — same palette,
no per-frame blur. `prefers-reduced-transparency` does the same thing.

## 6. Design law

- **"The Private Cinema", now in glass.** Near-black (`#08080a`), crimson `#e50914`
  for fills and marks, `--accent-text` `#ff6b74` for crimson text.
- **Media is never cropped.** Every still and clip is letterboxed on a blurred copy
  of itself (`object-fit: contain`), in grids and in the player.
- Type: **Bebas Neue** (display), **Geist** (body), **Geist Mono** (labels), all
  self-hosted from `public/fonts/`.
- One motion curve, `cubic-bezier(.22,1,.36,1)`; the kit has its own springs.
- No `:active` scale on chrome; colour and opacity answer a press.
- `prefers-reduced-motion` and the **Reduce motion** switch (written to
  `<html data-motion>`) both quiet every animation, including the kit's.
- Functional text ≥ 11 px; icon-only controls carry `aria-label`; focus ring is one
  crimson ring.

## 7. Layout

```
index.html              shell, CSP, splash, fonts
src/main.tsx            React entry
src/App.tsx             gate → router → store → shell (header, dock, palette, toaster)
src/shell/              Header, TabBar, Palette, Gate, ErrorBoundary
src/screens/            one file per screen (+ shared dialogs)
src/components/         Media (poster/video/HLS), PostTile, Rail, ui primitives, Ambience
src/components/liquid-glass/   vendored kit (do not edit)
src/data/               types, adapters, catalog loader/merge
src/store.tsx           prefs, stars, reels, history, seen, unreachable + library
src/router.tsx          hash router with direction
src/lib/format.ts       compact numbers, durations, relative dates, media helpers
public/fonts/           Bebas Neue, Geist, Geist Mono
data/, vendor/, assets/ served as-is; copied into dist/ on build
tests/                  data test + jsdom app test (esbuild-wrapped, no test runner)
legacy/                 the v1 vanilla app, frozen
```

Routing is hash-based, so any static host serves the build without rewrites.
State lives in one reducer, persisted under `saves.v2.state` in `localStorage`.

## 8. The deployment passcode (optional)

`site.config.js` carries only a salted SHA-256 digest, never a password. The gate
hashes what you type with `crypto.subtle` and compares. Nothing about the unlock is
stored, and `closed: true` closes the library outright.

Set it with the legacy tool (it writes the same file):

```bash
node legacy/tools/set-site-password.mjs "your password"
```

**Not ported:** the opening-hours calendar (`legacy/src/core/availability.ts`). The
gate accepts the right passcode at any time. The honesty note still applies: a
client-side gate stops casual visitors, not anyone who fetches `data/x-posts.json`
directly.

## 9. Performance, and phones

What is done, so nobody re-does it:

| Cost | What it does now |
|---|---|
| 13 MB `JSON.parse` on the main thread | worker + IndexedDB cache (section 3) |
| 688 kB boot bundle | per-screen chunks + lazy palette; ~287 kB first screen |
| WebGL dock re-snapshotting the page on scroll | CSS dock, no canvas |
| Kit toaster/menu at boot | CSS toaster and menu; engine loads on first dialog |
| 4 MP images in 2-column grids | `smallImage()` asks X's CDN for `?name=small` |
| two images + three `backdrop-blur` chips per tile | one image, solid chips |
| `blur(40px)` backdrop on 54 tiles | backdrop is opt-in (`<Poster backdrop>`), Watch only |
| full-size blurred copy behind every video | the `<video>` paints its own poster |
| `backdrop-filter` everywhere on a cheap phone | `data-perf="low"` → flat material |
| page zoom-on-focus from small inputs | fields are ≥ 16 px, `touch-action: manipulation` |
| navigating mid-page keeps the scroll | a new screen starts at the top |

## 10. Testing

```bash
npm run typecheck   # strict TS across the app and the vendored kit
npm run test:data   # adapters + catalog merge against the real 13 MB export
npm run test:app    # jsdom: mounts every screen, opens the palette, flips a switch
```

Both tests bundle TypeScript with the esbuild that ships inside Vite — no test
runner, no extra dependency. The app test fails on any React error or warning other
than jsdom's own "no canvas/WebGL" notices.

## 11. Known edges

- **Not verified in a browser here.** The sandbox this was built in has no Chrome
  and no WebGL, so the glass is verified by type-checking, the production build and
  the jsdom test — not by eye. Feel the springs before shipping.
- The WebGL glass needs `prefers-reduced-motion` **off** to animate; it degrades to
  frosted panels where WebGL2 is unavailable.
- **Unreachable** is a client-side probe of the poster image, not the full CDN scan
  of v1. It flags, never deletes, and the filter can be switched off.
- **Deletion** (`api/library.js` GitHub commit flow) lives in `legacy/` and is not
  wired to v2.
- The service worker, the manifest, and Live Mode are not ported; the app is a
  static bundle.
- Dropped imports do not survive a reload.

## 12. Credits

- Liquid Glass UI — [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass), MIT.
- UI SDK (`@ui-sdk/core`, `@ui-sdk/react`) — Apache-2.0, pinned to one beta version.
- Bebas Neue, Geist and Geist Mono, self-hosted under their open licences.
