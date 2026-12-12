# What `nfcalendar` does that `reel` doesn't — extraction plan

> **Source studied:** `github.com/jawad1020bhn/nfcalendar` ("Steady", Next 16 + React 19 + Tailwind 4 + M3), cloned at `depth=1`, 97 files, 10,817 lines of `src/`.
> **Subject:** this repo at `09d6804`.

## The honest framing first

Steady feels native because of **what it doesn't have**, not because of a perf trick. It is:

- **4 views** (Today, Calendar, Stats, More) behind one bottom nav, plus 9 sheets.
- **No media pipeline at all.** No video, no `<video>`, no CDN, no seeking, no buffering, no codec fallback, no 900 MB media cache.
- **10,817 lines total.** `reel` has 13,380 lines of JS alone, plus 210 KB of CSS, 96 eager script files (729 KB) and a service worker with a media budget.

So the first thing to take is **calibration, not code**: a 4-screen app with no media is smooth by construction. `reel` cannot be that. But there are **eight things it does deliberately** that `reel` genuinely lacks, and several are cheap.

---

## Tier 1 — PWA packaging (where `reel` is objectively behind)

This is the part that makes Steady *feel installed* rather than *bookmarked*, and every item is small.

### 1.1 Manifest `shortcuts` — long-press the icon, jump straight in

Steady (`public/manifest.webmanifest`) ships three shortcuts: *Mark today*, *Calendar*, *Stats* — each a URL with an intent query, handled by `startup-intent.ts` (`getStartupIntent(search) → { view?, action? }`).

`reel`'s manifest (`manifest.webmanifest`) has **none**, and `start_url: "./"` always lands on the same page. On Android this is the difference between "an app" and "a website with an icon".

**Take:** shortcuts for `/watch`, `/?shuffle=1`, `/library`. Our router already parses hashes (`src/application/services/navigation.js`), so the intent handler is ~20 lines.

### 1.2 `display_override`, `id`, `categories`, `lang`, `dir`

Steady sets `display_override: ["standalone", "minimal-ui"]`, an explicit `id`, `orientation: "portrait"`, `categories`, `lang`, `dir`, `prefer_related_applications: false`.
`reel` sets only `display: "standalone"` and `orientation: "any"`.

**Take:** all of it, verbatim in shape. `id` especially — without it, a scope change orphans the user's install and their storage.

### 1.3 App Badging API — a number on the launcher icon

Steady's `use-home-screen-badge.ts` calls `navigator.setAppBadge(streak)` / `clearAppBadge()` and mirrors it into `document.title`.

`reel` never touches `setAppBadge`. It has an obvious number: **unseen posts in the current deck**. This is a five-line win that Android users notice immediately.

### 1.4 Install prompt with a remembered dismissal

`use-install-prompt.ts`: captures `beforeinstallprompt`, checks `display-mode: standalone` *and* `navigator.standalone`, persists dismissal under a key, shows a quiet M3 list row in More.

`reel` has no `beforeinstallprompt` handler at all (verified: `grep -r beforeinstallprompt src/` → nothing).

### 1.5 `controllerchange` → one reload

Steady's `service-worker-register.tsx` registers with `updateViaCache: "none"`, calls `reg.update()`, and reloads **once** on `controllerchange` behind a `refreshing` guard.

`reel` bumps `VERSION` (now v3) and relies on the next load. That is why we have had **three rounds of "the fix didn't arrive"** in this session. `sw.js` already calls `skipWaiting()` and `clients.claim()` — so a one-shot `controllerchange` reload would have made every one of those disappear.

**This is the single most valuable item in the document for us.**

### 1.6 `startup-intent.ts` — deep links that open the right screen

Small, generic, testable (`getStartupIntent`/`getStartupView` are pure). Pairs with 1.1.

---

## Tier 2 — M3 discipline where `reel` is ad-hoc

### 2.1 A complete M3 easing set, and per-surface choices

Steady (`globals.css:64-70`):

```css
--ease-emphasized: cubic-bezier(0.2, 0, 0, 1);
--ease-emphasized-decelerate: cubic-bezier(0.05, 0.7, 0.1, 1);
--ease-emphasized-accelerate: cubic-bezier(0.3, 0, 0.8, 0.15);
--ease-standard: cubic-bezier(0.2, 0, 0, 1);
--ease-standard-decelerate: cubic-bezier(0, 0, 0, 1);
--ease-standard-accelerate: cubic-bezier(0.3, 0, 1, 1);
```

`reel` has `--ease`, `--ease-soft` and (from last PR) `--ease-emph`. **Missing: the accelerate pair.** Anything that *leaves* (a dismissed sheet, a closing menu) currently reuses the decelerate curve and therefore feels slow on the way out. We already use `--dur-exit` with `--ease-soft`; the right pairing is `--ease-emphasized-accelerate`.

### 2.2 Named durations, not magic milliseconds

Steady: `--dur-medium-2`, `--dur-short-*`, used by name everywhere. `reel`: five durations, plus **hundreds of literal `160ms` / `200ms` / `250ms` in feature sheets** (e.g. `watch.css:33` `transition: opacity 250ms var(--ease)`).

**Take:** a `--dur-*` scale and a lint guard that fails on a literal `transition: … <number>ms` inside a feature sheet.

### 2.3 A tonal palette generated from one seed

`dynamic-color.ts` derives an M3 role set (primary/on-primary/primary-container/…) from a seed hex, with the tone map documented and WCAG AA pairs guaranteed by construction.

`reel` is dark-only with a **single** crimson accent (`tokens.css` says so explicitly). I am **not** recommending we adopt tonal colour — the app's whole visual argument is one accent on black. Take only the *idea*: **role-named tokens** (`--on-accent`, `--accent-soft`, `--accent-text` already exist) and the discipline that a control never invents a colour.

### 2.4 Ripple: theirs is heavier, ours is fine

Steady's `Ripple` is a React component with `useState` + `setTimeout(600)` per tap; `docs` even keeps a `useRipple` hook. `reel`'s `ui.press` (landed last PR) is one delegated listener and pure-CSS ink — **better than theirs** for this codebase, because it costs zero React renders.

**Take: nothing.** This is the one place our implementation is ahead. Worth saying so rather than "importing" a regression.

### 2.5 Haptic vocabulary

Steady defines a *progression*: `hapticNav(8)`, `hapticMark(15)`, `hapticSlip([10,30,10])`, `hapticAchievement([10,40,10,40,20])`, `hapticError([50,30,50])`.

`reel` calls `platform.vibrate(8)` from one delegated listener and `12` for a star. **Take the idea, not the implementation:** a saved post, a hide, a shatter/shuffle, and an error should not all feel identical. Three patterns is enough.

---

## Tier 3 — The runtime differences (calibration, mostly)

### 3.1 Scroll containment and `-webkit-overflow-scrolling`

Steady sets `overscroll-behavior-y: none` on the document, `touch-action: manipulation` on the root, and `-webkit-overflow-scrolling: touch` on scrollers (`globals.css:254,277,291`). It also has an `.overscroll-elastic` helper.

`reel` already does most of this (`base.css:10` `overscroll-behavior: none`; per-scroller contain). **Take:** the last two missing rails will surface as M-07; not a new mechanism.

### 3.2 Per-frame work: our idle timer is a `setInterval`

`src/features/watch/index.js:498` runs a **700 ms `setInterval` that never stops** while Watch is mounted, and each tick calls `classList.contains(...)` and `matches(":focus-visible")` — the latter can force style resolution.

Steady does none of this; it is event-driven. **Take:** replace the interval with an armed `setTimeout` on `lastAct` (reset on activity, fire once to enter idle, then stop). Same behaviour, zero wakeups while idle.

### 3.3 Container-query-free, layer-ordered CSS

Steady uses `@layer base/components` and Tailwind 4. `reel` has 210 KB of hand-written CSS loaded as 17 files, with **specificity solved by breakpoint-ordering**. That is why the last three bugs were all cascade-order surprises.

**Take (biggest structural item):** introduce `@layer reset, tokens, base, components, features, overrides` and wrap each sheet's existing content in a layer. No visual change, but a mobile feature sheet can no longer accidentally lose to a desktop rule. This is the one item that needs care and its own PR.

### 3.4 Sheet motion: drag-to-dismiss is a real gesture there

Steady's `sheet-manager.tsx` implements pointer-drag dismissal with a handle area and an opt-out list for interactive elements. `reel`'s `.sheet-drag` exists (`components.css:214`, `touch-action: none`) — so **check whether it is wired**; if not, that is a concrete gap.

### 3.5 Home-screen widget — not available to us

Steady's "home screen widget" comment is really the Badging API. There is no Android widget. **Take nothing here**; do not promise a widget.

---

## What NOT to take

| Their thing | Why not |
|---|---|
| Next.js / React / Tailwind | `reel` is deliberately build-free with a hand-written kernel (`XR.define`, `manifest.js`). A framework migration is not an optimization; it would be a rewrite with no measurable win for a local-first PWA. |
| React-state ripples | Ours is lighter (one delegated listener, no renders). |
| Tonal colour from a seed | The app's design argument is one crimson on black. |
| `output: standalone`, Vercel serverless | Deployment shape, not feel. |
| Google Fonts via `<link>` | We self-host and preload woff2; theirs costs a third-party round-trip. Ours is better here. |

---

## The plan, in priority order

Each item is independently shippable and testable in this repo's style (a failing `node:test` over the real source, plus a `lint-mobile` static contract).

### Tranche A — "it arrives, and it feels installed" (highest value, smallest risk)

- [x] **A1. One-shot `controllerchange` reload** in `src/infrastructure/media/offline-cache.js` (or the register site): `updateViaCache: "none"`, `reg.update()` on load, `refreshing` guard, `location.reload()` once. *Kills the entire class of "the fix didn't land" bugs.* Test: fake `navigator.serviceWorker` with a dispatching `controllerchange`; assert exactly one reload.
- [x] **A2. Manifest hardening**: `id`, `display_override`, `categories`, `lang`, `dir`, `prefer_related_applications`. Test: parse `manifest.webmanifest` and assert each key (the repo already has a manifest guard in `lint-mobile`).
- [x] **A3. `shortcuts` + `startup-intent`**: `/watch`, `/?shuffle=1`, `/library`. New `src/application/services/startup-intent.js` with pure `parse(search)`/`resolve(intent, saved)`; consumed by `shell.app` before the first route. Test: table-driven over query strings.
- [x] **A4. Badging**: `setAppBadge(unseenInDeck)` where the deck count already exists (`features/watch` knows `S.ids` and seen state); clear on leaving. Guard everything behind `'setAppBadge' in navigator`.
- [x] **A5. Install prompt**: capture `beforeinstallprompt`, `display-mode`/`navigator.standalone` check, persisted dismissal, a Settings row.

### Tranche B — "it moves like M3" (small CSS, ships fast)

- [x] **B1. The accelerate curves** (`--ease-emphasized-accelerate`, `--ease-standard-accelerate`) and use them for every exit: `.menu-sheet` dismissal, `.sheet-backdrop`, toast out, viewer close.
- [x] **B2. A named duration scale** and a guard against literal ms in feature sheets.
- [x] **B3. Haptic vocabulary**: `press.haptic(kind)` with `nav | mark | warn | error`, wired where those events exist.

### Tranche C — "it does not waste frames" (needs care, own PR each)

- [x] **C1. Event-driven idle** replaces the 700 ms `setInterval` in `features/watch/index.js:498`.
- [x] **C2. CSS `@layer` ordering** across the 17 sheets; no visual change, ends the cascade-order bug class.
- [x] **C3. Verify/finish sheet drag-to-dismiss** (`components.css:214`).

### Tranche D — investigate, don't promise

- [x] **D1. Boot budget**: 96 eager script files, 729 KB, 210 KB CSS, all before first paint. Measure with `performance.mark` around `manifest.js` → `shell.app` → first cell painted, and print it in `?diag=1`. You cannot optimize what you do not measure, and this repo has never measured it. *(Steady has 4 routes; we have 17 stylesheets for 9 screens. Splitting `styles/` per route the way `manifest.js` already splits feature JS is the likely first win.)*

### Outcome (2026-12-11) — three plan items were wrong, one was worse than described

Applied in full, with these corrections, each verified rather than assumed:

- **C2 (`@layer`) was abandoned deliberately.** `src/kernel/loader.js` appends the
  stylesheets as parallel `<link>` tags, so the order they apply is the network's, not
  the manifest's. Layers do not fix that — inside a layer the last sheet to land still
  wins — so the rewrite would only have made the wrong cascade dependable, at the cost
  of serialising 17 stylesheets (first paint). Instead three `!important`s were paid
  down for real and the remainder went on a shrink-only ratchet in `lint-mobile` block 21.
  If the loader ever loads stylesheets in order, that lint fails and this is worth reopening.
- **C3 was not a verification, it was a bug.** `close()` waited for `animationend` while
  `.is-closing` declared a *transition* — no animation existed, so every close was a hard
  cut via the fallback timer, and the fallback (260ms) was shorter than the transition it
  replaced. A drag also left the sheet twice. See `tests/sheet-exit.test.mjs`, which is
  4 failures of 6 against the pre-fix files.
- **D1's premise was right, its mechanism was missing.** `diag.timingSummary()` only
  understands `x:start`/`x:end` and every mark is `phase:event`, so it has always returned
  `[]`. Nothing has ever measured boot. `?diag=1` did not exist either.
- **A1/A2/A3/A4/A5, B1/B2/B3, C1** landed as written. B1's exit curve is what exposed C3.

Test count: 247 → 278.
