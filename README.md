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

Dropped files are merged into the session only (not persisted). The shipped library
is re-read on every load and on **Rescan**.

## 4. Screens

| Route | What it is |
|---|---|
| `#/watch` | The cinema: one post at a time, swipe / J / K / arrows, glass rail (star, reel, mute, original, full screen), progress, media pager |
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

Used here: `GlassTabBar` (the dock), `GlassTabs` (filters/sorts), `GlassCard`
(panels, the passcode), `GlassButton`, `GlassActionButton`, `GlassSlideToConfirm`
(deliberate destructive actions), `GlassDialog`, `GlassToaster`, `GlassMenu`,
`GlassSelect`, `Switch`, `RangeSlider`.

Chrome that is pressed all session (header, chips, tiles' labels) wears `.glass` —
the same material in CSS. That keeps a grid of 54 tiles from asking for 54 WebGL
canvases, and keeps the artwork the brightest thing on screen.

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

## 9. Testing

```bash
npm run typecheck   # strict TS across the app and the vendored kit
npm run test:data   # adapters + catalog merge against the real 13 MB export
npm run test:app    # jsdom: mounts every screen, opens the palette, flips a switch
```

Both tests bundle TypeScript with the esbuild that ships inside Vite — no test
runner, no extra dependency. The app test fails on any React error or warning other
than jsdom's own "no canvas/WebGL" notices.

## 10. Known edges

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

## 11. Credits

- Liquid Glass UI — [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass), MIT.
- UI SDK (`@ui-sdk/core`, `@ui-sdk/react`) — Apache-2.0, pinned to one beta version.
- Bebas Neue, Geist and Geist Mono, self-hosted under their open licences.
