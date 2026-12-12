# XReels

A local-first, cinematic viewer for your own X (Twitter) bookmarks. Double-click
`index.html` and it runs — no server, no login, no build step, no sync. The
library is a JSON export sitting next to the files.

**Read this file first. It is the whole orientation.** Deeper detail lives in
`DESIGN.md` (visual rules), `PERFORMANCE.md` (the budget rules), `DEPLOY.md`
(hosting), `MOBILE.md` §7 + §9 (mobile decisions, current only).

---

## 1. Hard constraints — do not break these

These are the decisions the codebase is built around. A change that violates one
is wrong even if it works:

| Constraint | Why |
|---|---|
| **Vanilla JS + plain CSS, no build step** | `index.html` must work by double-click from `file://`. A bundler breaks that. |
| **`XR.define(name, deps, factory)` modules** | No `import`/`export`. Every new file must be added to `src/manifest.js`. |
| **`file://` support stays** | No absolute URLs, no server-only assumptions in the app path. |
| **The existing CSP stays** | Do not relax it to make something work. |
| **Eager budget: 604K scripts / 130K styles** | Enforced by `tests/manifest-split.test.mjs`. An addition is paid for by moving something to `lazyFeatures`, not by raising the ceiling. |
| **No `@layer`, no TypeScript, no framework** | Considered and rejected. |
| **Media is never cropped** | Landscape clips are letterboxed (`object-fit: contain` + a blurred backdrop), never `cover`. |
| **`[data-motion="reduce"]`** is honoured by every animation. |

## 2. Architecture

Seven layers, enforced by `tools/lint-deps.mjs` (`npm run check`). A module's
name prefix **is** its layer, and dependencies may only point downward:

```
core.        pure logic, no DOM, no storage          (21 modules)
app.ports    interfaces the app needs               (10 binds in src/boot.js)
app.         services: catalog, activity, prefs…     (18)
infra.       concrete implementations               (15)
ui.          reusable widgets                       (27)
shell.       boot, layout, routing                  (8)
features.    screens; may not import each other     (15)
```

- **Ports** are bound once in `src/boot.js` (`app.ports.storage` → `infra.storage.auto`).
  Swapping an implementation = changing one bind line.
- **Features** register a manifest (`{ id, title, icon, route, mount, unmount }`).
  A feature in `lazyFeatures` is fetched on first navigation; the outlet shows a
  skeleton meanwhile. Features talk only through `app.nav`, the event bus, and
  `app.*` services.
- **Boot order** (`src/shell/app.js`): storage → prefs → theme → activity →
  unreachable (media verdicts, before the first query) → lock → catalog data →
  features → layout → router → outlet.
- **Tests** load modules into a VM with a tiny `XR` shim (`tests/helpers/xr.mjs`).
  Pure logic lives in dependency-free modules precisely so it can be tested this way.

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
- Formats are detected in `src/core/adapters/registry.js`. A new export format =
  one new adapter file. (Some error messages point at `docs/DATA-FORMATS.md`,
  which no longer exists — this table is the current statement of the shapes.)
- `xextension/` is a **separate Chrome extension** that produces these exports. It
  is not part of the app and the app never loads it.

## 4. Commands

```bash
npm run check        # lint-deps (layers + manifest) + lint-mobile. The gate. Judge by exit code.
npm run test:unit    # ~347 unit tests, no browser needed. The other gate.
npm run test:ui      # needs IMPECCABLE_BROWSER=/path/to/chrome — synthetic media, real touch, a11y
npm run audit:ui     # rendered design scans (serve the app first); --static for CSS-only
npm run site:password -- "pw"   # set the deployment password (salted SHA-256 into site.config.js)
npm run site:hours              # configure the password's opening hours
```

`npm ci` installs **dev-only** browser test tools (puppeteer-core, axe-core) — they
are not app dependencies. Nothing is bundled; nothing ships from `node_modules`.

## 5. Design law (`DESIGN.md` has the detail)

- **"The Private Cinema."** Near-black surfaces (`#000` / `#18181b`) because the
  artwork is authored for black. Large artwork, thin chrome.
- Fonts: **Bebas Neue** (display, never faux-bolded), **Geist** (body), **Geist
  Mono** (labels/keys). Self-hosted in `styles/fonts/`.
- One motion curve: `cubic-bezier(.22,1,.36,1)`; fast out ~200ms, long settle ~550ms.
- Crimson `#e50914` (`--accent`) is for **fills, borders and marks only**. Crimson
  *text* must use `--accent-text` (`#ff6b74`) — `#e50914` only reaches 4.2:1 on
  near-black. (DESIGN.md §6 calls this token `crimson-tint`; that name does not
  exist in `styles/tokens.css`. Use `--accent-text`.)
- No light theme, no accent picker, no gradient text, no card-in-card, no modal
  when an inline surface exists. Functional text ≥ 11px; touch targets ≥ 44×44.

## 6. Deployment (short version — `DEPLOY.md` for the rest)

Static host serves the folder. `site.config.js` intentionally carries only a
salted SHA-256 digest, never the password. It can also close the library
entirely (`closed: true`) or restrict the password to derived opening hours.

Permanent "delete from library" needs the serverless function in `api/` plus
these environment variables:

| Variable | Meaning |
|---|---|
| `LIBRARY_GITHUB_TOKEN` | fine-grained token, **Contents: Read and write** on the library repo |
| `LIBRARY_GITHUB_REPOSITORY` | `owner/repo` holding the live dataset |
| `LIBRARY_GITHUB_BRANCH` | exact branch; no default |
| `LIBRARY_DELETE_PASSWORD` | separate deletion password, ≥16 chars |
| `LIBRARY_DATA_PATH` | optional: `data/x-posts.json` (default) or `data/posts.js` |

## 7. Known rough edges

- `sw.js` `VERSION` only bumps when the cache contract changes — bumping it alone
  does nothing useful.
- Nothing in this repo was verified on physical hardware; the mobile work is
  pinned by static guards and unit tests, not by a device.
- The media-availability scan probes live CDNs, so it cannot be covered by tests.
