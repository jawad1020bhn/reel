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

- **"The Private Cinema."** Near-black surfaces (`#000` / `#18181b`) because the
  artwork is authored for black. Large artwork, thin chrome.
- Fonts: **Bebas Neue** (display, never faux-bolded), **Geist** (body), **Geist
  Mono** (labels/keys). Self-hosted in `styles/fonts/`.
- One motion curve: `cubic-bezier(.22,1,.36,1)`; fast out ~200ms, long settle ~550ms.
- Crimson `#e50914` (`--accent`) is for **fills, borders and marks only**. Crimson
  *text* must use `--accent-text` (`#ff6b74`) — `#e50914` only reaches 4.2:1 on
  near-black. Some older notes call this token `crimson-tint`; that custom
  property does not exist. Use `--accent-text`.
- No light theme, no accent picker, no gradient text, no card-in-card, no modal
  when an inline surface exists. Functional text ≥ 11px; touch targets ≥ 44×44.
- Palette lives in `styles/tokens.css`; text/keys **use the tokens, never hex**.
  The ones that matter (edition 03): `--accent` `#e01b33`, `--accent-text` `#ff7a84`,
  `--bg` `#0b0a0c` (warm ink), `--panel` `#121116`, `--fg` `#f2ede4` (paper),
  `--fg-2` `#a29ca6`, `--line` `#211f25`, `--warning` `#ffb547`, `--teal` `#57bcc6`.
  There is no `--ink`, `--ink-muted`, `--warn` or `--crimson-tint` token; the names
  above are the ones that exist.
- **Anti-references** (these are the failure modes): generic SaaS dashboard,
  clutter of a bookmark manager (link tables, checkbox toolbars), cheap hacker
  terminal (neon green, scanlines), gradient text, glassmorphism by default,
  identical icon-card grids, modal-first thinking.
- **The media is the interface.** If a screenshot's brightest zone is not the
  artwork, the chrome is wrong.
- **One press state, and it is quiet.** A tap answers with a colour lift
  (`background-color`), never a ripple, never a squeeze. No `:active` scale
  anywhere — `tools/lint-mobile.mjs` fails a build that reintroduces one. On top
  of artwork (the player rail, the viewer rail) the answer is colour or opacity
  only, because a 5% shrink over playing video is visible as a wobble in the
  clip. Hover lift is pointer-only: `[data-hover="on"]` gates every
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
- **MediaSession is the lock screen, not a bonus.** `core/media/actions.js` owns the
  action list and `mount()` returns what it bound so teardown can null exactly
  that — never a second hand-written list. `seekto` is required for Android to make
  the scrubber draggable, and `setPositionState` is pushed on load and on progress
  so the bar is never empty. Tests: `tests/media-actions.test.mjs`.
- **Haptics are punctuation, not punctuation-per-tap.** Only a committed,
  deliberate action buzzes: a saved post (15ms), a landed swipe (8ms), the pill
  arming (8ms). Never the *release* of a gesture that already buzzed on arming.
- **Chrome v3 — "The Screening Room" (this pass).** The whole system was rebuilt
  around a screening ledger rather than a streaming chrome:
  - **Warm ink, paper type.** `--void #050506 → --bg #0b0a0c → --panel #121116 →
    --screen #07070a`, with `--fg #f2ede4` (paper ivory) for text and one crimson
    `#e01b33` for fills/marks only (`--accent-text #ff7a84` for crimson text).
  - **Mono microtype for every label.** Buttons, chips, segmented controls, nav
    links, section titles, tile captions, stats labels and the dock labels are
    Geist Mono 10–11.5px, uppercase, letterspaced. Bebas Neue carries the big
    statements only (page titles, section headings, numerals).
  - **Hairlines instead of glass.** Panels, cards, dialogs, menus, sheets and the
    dock are `--panel`/`--bg-1` surfaces with a 1px `--line`/`--line-2` edge and
    radii that tightened (3 → 18px; pill only for chips and markers).
  - **The masthead is numbered.** Desktop nav is `01 DISCOVER … 06 INSIGHTS` in
    mono with a sliding crimson underline; the data-source chip reads as a mono
    badge; search is a ruled field with a `/` key. The phone app bar still swaps
    the wordmark for the page name on scroll.
  - **The dock is a console.** Opaque `#0b0a0c`, 22px, hairline border, mono
    uppercase labels, one moving surface with a crimson tick on the active tab.
  - **Panels are ledgers.** Section heads carry a crimson tick before the title;
    rows are hairline-separated, not card-in-card; stat cards have a top rule and
    a Bebas numeral; dialogs are bottom sheets on phones.
  - **Discover is a ruled shelf.** The filter bar is a sticky band under the
    masthead (it used to float over the hero); shelves keep one mono caption under
    every frame; the phone hero is edge-to-edge artwork
    (`clamp(300px, 58svh, 540px)`) with the slate chip on the picture.
  - **The player is a console too.** Side rail buttons are glass discs with mono
    labels; the top bar, up-next chip, info card and end card use the same paper
    / ink / hairline vocabulary.
  - **Inner pages state their own name.** `pageBar` pages (Collections, Creators,
    Insights, Settings) now show their Bebas page title above the mono subline.
  Eager CSS is 114K of the 130K budget; `sw.js` is at `v7` so installed devices
  drop the old shell at activate.
- Accessibility is not optional: `prefers-reduced-motion`, keyboard operation,
  WCAG AA on text over media (scrims are part of the system), `aria-label` on
  every icon-only control, visible focus ring (one focus language).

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
- `sw.js` `VERSION` (`v9`) only changes when the shell changes; bumping it alone
  is what moves an installed device off the previous shell, because the worker
  serves the old cache while it revalidates in the background.
- A few error messages still name paths for a format doc that this README
  replaced; the shapes are in §3.
- `src/core/availability.ts` (the passcode's opening hours) is deliberately
  involved and has its own tests — read them before touching it.
