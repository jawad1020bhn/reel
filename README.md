# XReels

A local-first, cinematic viewer for your own X (Twitter) bookmarks. Double-click
`index.html` and it runs — no server, no login, no build step, no sync. The
library is a JSON export sitting next to the files.

**This file is the whole documentation.** It replaced six separate docs; there is
nothing else to read.

---

## 1. Hard constraints — do not break these

These are the decisions the codebase is built around. A change that violates one
is wrong even if it works:

| Constraint | Why |
|---|---|
| **Plain CSS, no bundler, no build step to ship** | `index.html` must work by double-click from `file://`. `src/**/*.ts` is compiled one-for-one to `src/**/*.js` by `tools/ts-build.mjs` and the `.js` files are what load — the checked-in `.js` is always current, so there is nothing to run before opening the page. A bundler would break `file://`. |
| **`XR.define(name, deps, factory)` modules** | No `import`/`export` — the compile target is one script per module, so `commonjs`/ESM output would change how every file loads. Every new file needs a `.ts`, a compiled `.js`, and a line in `src/manifest.ts`. |
| **`file://` support stays** | No absolute URLs, no server-only assumptions in the app path. |
| **The existing CSP stays** | Do not relax it to make something work. |
| **Eager budget: 420K scripts / 80K styles** | Edition 04 ratcheted both ceilings down (604K → 420K scripts in phase 1, 130K → 80K styles in phase 2). Enforced by `tests/manifest-split.test.mjs`. An addition is paid for by moving something to `lazyFeatures`, not by raising the ceiling. |
| **No `@layer`, no framework** | Considered and rejected. TypeScript is the source language; see above. |
| **Media is never cropped** | Landscape clips are letterboxed (`object-fit: contain` + a blurred backdrop), never `cover`. |
| **`[data-motion="reduce"]`** is honoured by every animation. |

## 2. Architecture

Seven layers, enforced by `tools/lint-deps.mjs` (`npm run check`). A module's
name prefix **is** its layer, and dependencies may only point downward:

```
core.        pure logic, no DOM, no storage          (22 modules)
app.ports    interfaces the app needs               (10 binds in src/boot.ts)
app.         services: catalog, activity, prefs…     (18)
infra.       concrete implementations               (15)
ui.          reusable widgets                       (26)
shell.       boot, layout, routing                  (8)
features.    screens; may not import each other     (15)
```

- **Ports** are bound once in `src/boot.ts` (`app.ports.storage` → `infra.storage.auto`).
  Swapping an implementation = changing one bind line.
- **Features** register a manifest (`{ id, title, icon, route, mount, unmount }`).
  A feature in `lazyFeatures` is fetched on first navigation; the outlet shows a
  skeleton meanwhile. Features talk only through `app.nav`, the event bus, and
  `app.*` services.
- **Boot order** (`src/shell/app.ts`): storage → prefs → theme → activity →
  unreachable (media verdicts, before the first query) → lock → catalog data →
  features → layout → router → outlet.
- **Tests** load modules in a VM with a tiny `XR` shim (`tests/helpers/xr.mjs`).
  Pure logic lives in dependency-free modules precisely so it can be tested this way.

### The performance rules

- **A screen pays only for itself.** Shell + Watch are eager; Discover, Library,
  Import, Collections, Creators, Insights, History, Settings, Viewer, Unreachable
  and the palette are in `lazyFeatures` and fetched on first navigation. A feature
  in that list may also carry shared modules it needs (`ui.rail` ships with
  Discover; `ui.masonry`/`ui.tiles`/`ui.pullToShuffle` with the four grid screens).
- **An addition to first paint is paid for by moving something out**, not by
  raising the ceiling in `tests/manifest-split.test.mjs`. Historic moves that
  bought the current headroom are recorded next to that constant.
- **Only what moves gets a layer.** `.cell` reserves `will-change: transform` on
  the active cell and during a drag — not on all three mounted cells all session.
- **Artwork decodes off the main thread** and at the right priority: `decoding="async"`
  everywhere, `loading="lazy"` for grids, `fetchpriority` low→high on the cell
  that becomes active. Never `lazy` for the next post's poster: that defers it to
  exactly the moment of the swipe.
- **A scan may only call a post dead after probing it.** Two rules, both learned from
  real hidden posts: a `.m3u8` is never handed to a `<video>` (Chromium errors on a
  format hls.js plays), and when `hlsFirst` says the player uses the playlist, the
  guessed mp4 ladder is not evidence — the poster decides, and no poster at all is
  "no answer", never "dead". A stored 404 is also never undone by a later timeout; the
  merge rule in `policy.summarise` applies across scans, not just within one.
- **Unreachable is a filter, never a deletion.** A post is out of the feeds while
  the switch is on and the last scan called its media dead; stars, collections and
  progress survive and the post is still openable. Posts never scanned are never
  excluded.
- Long lists use `content-visibility: auto` **with** an accurate
  `contain-intrinsic-size`, or the scrollbar jumps.

## 3. Data

One library, spread over files. All are optional; absent files are normal.

| File | Read when |
|---|---|
| `data/x-posts.json` | the main X bookmarks export — `{ export_version, bookmarks: [...] }` |
| `data/x-posts2.json` … `data/x-posts24.json` | **continuations**. Every number in the window is probed in parallel and every file that answers is merged by post id. **The numbers do not have to be consecutive** — drop in `x-posts13.json` and it is read. |
| `data/r-posts.json` | Reddit saved posts — `{ export_version, posts: [...] }` |
| `data/posts.js` | optional `window.XREELS_DATA = …` wrapper, the only path that works from `file://` |

- Over http(s) the app fetches the JSON directly; from `file://` it must be
  `data/posts.js` (fetch is unavailable).
- Merging is by post id; the most recent capture wins. A broken continuation file
  is skipped with a warning; a broken main file is an error.
- Formats are detected in `src/core/adapters/registry.ts`. A new export format =
  one new adapter file. XDash, Reddit and XReels readers stay eager for automatic startup; the
  less-common Twitter, Chrome, API v2 and generic readers load with the lazy Import
  route (or on startup only if the first adapters cannot identify `data/posts.js`).
  If an error message names `docs/DATA-FORMATS.md`, it means this table — that file
  does not exist.
- `xextension/` is a **separate Chrome extension** that produces these exports. It
  is not part of the app and the app never loads it.

## 4. Commands

```bash
npm run check        # tsc typecheck + lint-deps (layers + manifest) + lint-mobile. The gate. Judge by exit code.
npm run test:unit    # 359 unit tests, no browser needed. The other gate.
npm run ts:build     # tsc → src/**/*.js (one .js per .ts, same paths). Run after editing a .ts.
npm run test:ui      # needs IMPECCABLE_BROWSER=/path/to/chrome — synthetic media, real touch, a11y
npm run audit:ui     # rendered design scans (serve the app first); --static for CSS-only
npm run site:password -- "pw"   # set the deployment password (salted SHA-256 into site.config.js)
npm run site:hours              # configure the password's opening hours
```

`npm ci` installs **dev-only** browser test tools (puppeteer-core, axe-core) and
`typescript` — they are not app dependencies. Nothing is bundled; nothing ships
from `node_modules`. The compiler is a dev tool: `src/` holds the `.ts` source and
its build output, so the page runs with no toolchain at all.

## 5. Design law

- **"Obsidian Pulse" (Edition 05).** A dark media OS: cool obsidian surfaces
  (`--void #05070a → --bg #090c11 → --panel #12161f`), white-blue text
  (`--fg #f4f7fb`), and one chartreuse signal (`--signal #c8f542`) used sparingly —
  target at most ~3% of any screenshot. `--pulse #7c5cff` is a rare secondary
  (rank numerals, chart series), never a second brand colour. Status colours:
  `--danger #ff5468`, `--warning #ffb547`, `--success #3ddc97`, `--info #4cc3ff`.
- Fonts: **Geist** everywhere (display 700/800 at −0.03em tracking, body, and
  every label), **Geist Mono for data only** (timestamps, counts, keys). No other
  face ships. Functional text ≥ 12px (16px in fields), sentence case, touch
  targets ≥ 44×44. Palette lives in `styles/tokens.css`; feature CSS uses the
  tokens, never raw hex (`color-mix()` tints of a token are allowed; raw
  `rgb(200 245 66 / …)` outside tokens.css is not — the paint lint enforces it).
- Motion: one curve `cubic-bezier(.22,1,.36,1)`; durations are tokens —
  `--dur-1` 120ms (state), `--dur-enter`/`--dur-exit` 220ms (container),
  `--dur-3` 340ms (page/sheet). Never animate `width/height/top/left`,
  `letter-spacing` or `background`; never `transition: all`. The only infinite
  animations are the spinner and the splash bar. No raw `will-change` outside
  the active/dragging/zooming surface. Enforced by `tools/lint-edition05.mjs`,
  which runs in `npm run check`.
- Paint: no `backdrop-filter` anywhere except the single kill-switch
  `backdrop-filter: none`; no `blur()` except the thumbnail privacy blur. The
- Scroll law (Edition 06): one vertical scroller (`.outlet`); scroll handlers are
  passive + rAF and read only `scrollLeft`/`scrollTop` — geometry is cached off the
  scroll path. Recycled tiles never animate on mount; masonry windows the DOM
  (off-screen tiles do not exist), so `.tile` carries no `content-visibility`.
  Skeleton cards are pixel-matched to real cards per rail class. Evidence:
  `tools/edition06-scrolltrace.mjs`, `.design-edition06/`.
- Tiles (Edition 06): one system everywhere — 18px radius, aspect box reserved,
  creator/caption strip in flow under the artwork on touch (44px creator row),
  hover overlay on desktop. Touch long-press peeks (muted preview); in Library it
  selects. Stills ship real `srcset` tiers (`app.media.still()`); do not fake
  candidates for local files.
  ambient colour behind Watch and the Discover hero (`core.display.ambient`) is
  computed once from first-paint artwork, cached, and applied as a **flat**
  `--ambient` tint — no live blur over video, ever. Media is never cropped in
  Watch/Viewer (`contain` + ambient field; `cover` is for artwork only).
- **One press state, and it is quiet.** A tap answers with a colour lift
  (`background-color`), never a ripple, never a squeeze. No `:active` scale
  anywhere — `tools/lint-mobile.mjs` fails a build that reintroduces one. On
  top of artwork (the player rail, the viewer rail) the answer is colour or
  opacity only, because a 5% shrink over playing video is visible as a wobble
  in the clip. Hover lift is pointer-only: `[data-hover="on"]` gates every
  `translateY`, or a tapped card stays lifted until something else is pressed.
  A tile answers with a 10% dim of its artwork, which costs no layout.
- **Navigation has a direction.** `data-nav-dir` (`forward`/`back`) and `data-nav-kind`
  (`push`/`tab`) are set on `<html>` before `startViewTransition`. A push slides the new
  page in over the old one (which only dims); Back is the mirror image; a move between
  two dock tabs fades through with no overlap. Never a cross-fade — two semi-transparent
  pages is a double-exposure dip and the single clearest "this is a website" tell. The
  router owns the direction (`hashchange` cannot tell a Back from a tap; `popstate` can).
- **A page enters already painted.** `page-in` and `page-vt-in` never start at
  `opacity: 0`: a blank frame is what a page *refresh* looks like, and that is the
  difference between an app switch and a website. The entrance is an 8px settle.
  Guarded by `lint-mobile` (13b). The outgoing snapshot may fade; it must not scale.
- **Nothing replaces a mounted page until a chunk has plainly been slow.** The old
  page holds for 400ms before a skeleton appears, because a skeleton is a third
  visual state and a warm chunk used to flash one. The three dock destinations are
  also prefetched on idle so the first tap on them has no fetch at all.
- **Mobile navigation is a floating command dock** (`styles/shell.css`,
  `core.display.dock`): a detached pill — Discover, Watch (centre, raised,
  signal), Library, Collections, More — that hides on fast scroll-down and
  returns on scroll-up (24px top zone, 140px minimum travel, 6px direction
  delta). Watch is the centre action, not a fourth equal tab.
- **Desktop (≥1024px) is a sidebar + command bar**: a collapsible 240px ↔ 72px
  left rail with the same five destinations plus Insights/Settings, and a top
  command bar whose search opens the palette (Cmd+K or `/`).
  `core.query.paletteRank` scores palette results (title matches first, then
  recency, then saves/watches) and the top result runs on Enter.
- **Discover leads with a pulse header and a bento hero** (greeting, library
  stats, the top unseen pick as the hero card — already-seen items are demoted),
  then ranked shelves.
- `sw.js` is at `v10` so installed devices drop the Edition 03 shell at
  activate.
- Accessibility is not optional: `prefers-reduced-motion`, keyboard operation,
  WCAG AA on text over media (scrims are part of the system), `aria-label` on
  every icon-only control, visible focus ring (one focus language).
- **Anti-references** (failure modes): generic SaaS dashboard, bookmark-manager
  link tables, cheap hacker terminal, gradient text, glassmorphism by default,
  identical icon-card grids, modal-first thinking, and — specifically retired
  in Edition 05 — warm-ink/paper/crimson palettes, Bebas Neue, mono-uppercase
  microtype everywhere, hairline ledgers, numbered mastheads and console docks.
- **The media is the interface.** If a screenshot's brightest zone is not the
  artwork, the chrome is wrong.

## 6. Deployment

Static host serves the folder. Nothing is built.

**`site.config.js`** carries only a salted SHA-256 digest, never a password. Set it
with `npm run site:password -- "pw"`. The same file can:

- **close the library entirely** (`closed: true`) — nothing boots, no passcode is
  asked, no dataset is fetched, anywhere including local `file://`. Only
  `npm run site:password -- "new pw" --reopen` opens it again.
- **restrict the password to opening hours** (`availability`, derived
  deterministically from the digest — `npm run site:hours` shows the calendar).

**The password gate is not access control.** It lives in the browser: anyone who
knows the path can fetch `data/x-posts.json` directly and the prompt never runs for
them. To actually protect the data, either keep the export out of the deployment
(import it by drag-and-drop instead), or put a real server-side gate in front
(hosting-level auth / WAF). Pushing a password does not un-publish an export that
is already in git history.

Permanent "delete from library" needs the serverless function in `api/` and these
environment variables:

| Variable | Meaning |
|---|---|
| `LIBRARY_GITHUB_TOKEN` | fine-grained token, **Contents: Read and write** on the library repo |
| `LIBRARY_GITHUB_REPOSITORY` | `owner/repo` holding the live dataset |
| `LIBRARY_GITHUB_BRANCH` | exact branch; no default |
| `LIBRARY_DELETE_PASSWORD` | separate deletion password, ≥16 chars |
| `LIBRARY_DATA_PATH` | optional: `data/x-posts.json` (default) or `data/posts.js` |

Deletion edits every continuation file that holds the post and commits a ledger, so
the post cannot return when files are merged.

**When something looks wrong:**

| Symptom | Cause |
|---|---|
| Page only says "Closed." | `closed: true` — reopen with `--reopen`, restore the dataset |
| Opens without asking | empty `hash`, or the change was never redeployed |
| Right password refused ("closed right now") | opening hours are on — check `npm run site:hours` |
| Asks again after every reload | expected; nothing about the unlock is stored |
| Blank page / red error | a file failed to load — the error names file and line |

The shipped `site.config.js` has an empty hash on purpose: double-clicking
`index.html` keeps working with no prompt and no network.

## 7. Known rough edges

- **Nothing was verified on physical hardware.** The mobile work is pinned by
  static guards (`tools/lint-mobile.mjs`) and unit tests, not by a device. Treat
  touch behaviour as unproven until it is felt.
- **The live-media scan cannot be unit tested** — it probes real CDNs. Its
  decision logic is tested; its network behaviour is not.
- `sw.js` `VERSION` (`v10`) only changes when the shell changes; bumping it alone
  is what moves an installed device off the previous shell, because the worker
  serves the old cache while it revalidates in the background.
- A few error messages still name paths for a format doc that this README
  replaced; the shapes are in §3.
- `src/core/availability.ts` (the passcode's opening hours) is deliberately
  involved and has its own tests — read them before touching it.
