# Edition 04 — Phase 2: the eager stylesheet, 114.7 K → 69.4 K

**Gate:** eager styles ≤ 80 K. **Result: 69.4 K / 5 sheets — pass** (was 114.7 K / 6 sheets).
**Commit:** `UI v4 phase 2: eager styles 130K -> 80K (the tile wall, the rails, the player chrome and the viewer wall join the chunks that use them)`.
**Zero visual change intended:** the same declarations, in the same cascade order, in sheets that
load with the screen that needs them. One cascade order turned out to be load-bearing — see §3.

---

## 1. Why stylesheet volume was the next target

Phase 0 ranked "stylesheet volume" as suspect #4 and the type floor as the paint cost the CSS was
paying for; Phase 1 left styles alone on purpose (moving CSS would have meant moving the rules
with their modules). 114.7 K of CSS was parsed, matched and applied before the first paint of every
screen, including `watch.css` (24.4 K) on screens that never show a player, and the whole tile
wall — 8 K of rules used only by a tile grid — on the shell.

Comment stripping was measured first and is not the answer: **114.2 K → 108.7 K (−5.5 K, 4.8 %)**
across all six eager sheets. The budget is made of rules, not prose.

## 2. What moved, and where the rules went

Every rule moved because of what uses it, not because it is big:

| rules | bytes | from | to | who uses them |
| --- | --- | --- | --- | --- |
| tile wall, tile chrome, skeletons, preview card, pull-to-shuffle (69 rules) | 10.8 K | `styles/components.css` | **new** `styles/features/tiles.css` | only a tile grid: library, creators, collections, discover rails, viewer wall |
| transport bar + media feedback (27 rules) | 3.9 K | `styles/components.css` | **new** `styles/features/player.css` | only Watch and the Viewer |
| rails (42 rules) | 4.4 K | `styles/components.css` | `styles/features/discover.css` | Discover only |
| viewer image wall (20 rules) | 2.6 K | `styles/components.css` | `styles/features/viewer.css` | the Viewer only |
| `.hbar` + `.panel-title` (8 rules) | 0.9 K | `styles/components.css` | `styles/features/insights.css` (+ a copy of `.panel-title` in `import.css`, which shares the rule) | Insights, Import |
| `.shortcut-group h3` (1 rule) | 0.2 K | `styles/components.css` | `styles/features/palette.css` (+ a copy in `settings.css`) | Palette, Settings |
| the whole player sheet | 24.4 K | eager `styles/features/watch.css` | the `watch` chunk | Watch only |

`src/manifest.ts` carries the new sheets per feature. The loader appends stylesheets in manifest
order, so **each feature lists its base sheets before the sheet that overrides them** — the same
relative order `components.css` had:

```
watch      player.css → watch.css
viewer     tiles.css → player.css → viewer.css
discover   tiles.css → editorial.css → discover.css
library    tiles.css → library.css
creators   tiles.css → creators.css
collections tiles.css → collections.css
```

## 3. The cascade trap: `.tile` vs `.masonry-item`

The first build of this phase measured a **CLS of 0.10–0.39 during a library scroll** (page-load
CLS was fine at 0.0012). It reproduced on a deterministic deck (`#/library?sort=newest`), on three
separate builds, and disappeared when `.tile` was forced to `content-visibility: visible` — so it
was real, and it was in the tile CSS.

The cause was order, not content. `.tile { position: relative }` and `.masonry-item { position:
absolute }` have equal specificity. Inside `components.css` the host rule came **after** the tile
rule, so the grid was absolute. When the tile rules moved into `tiles.css` and the host rules
stayed behind in `components.css`, `tiles.css` arrived last and `.tile` won: **every tile became a
flow box again**, the masonry's `translate()` packing stopped describing the layout, and each
recycled tile shifted the page by a full tile height.

Fix: `.masonry`, `.masonry-item`, `.masonry-item > *` and `@keyframes item-in` moved into
`tiles.css`, **after** the tile rules — the order `components.css` used to have. The comment above
those rules now says why the order is part of the contract.

After the fix, scroll CLS is **0.0012 in all five runs** (was 0.10–0.39).

Also tried and reverted: handing the tile an exact `contain-intrinsic-size` from the masonry
(`--tile-h`, set in `place()`). It fixed nothing (the shift was the cascade, not the intrinsic
size) and it **cost scroll performance** — 5 scroll runs with it read 474–836 ms of long tasks
against 171–555 ms without — because `var()` inside `contain-intrinsic-size` stops the browser
reusing its remembered size. The tile keeps the flat `auto var(--tile-min, 180px)`.

## 4. Static numbers

| | before | after |
| --- | --- | --- |
| eager styles | 114.7 K / 6 sheets | **69.4 K / 5 sheets** |
| `tests/manifest-split.test.mjs` ceiling | 130 | **80** (ratcheted, 10.6 K of headroom) |
| eager bytes before `app:ready` (mobile profile) | 716 757 B | **685 756 B** (−30.3 K) |

Eager sheets now: `tokens.css` 7.0 K, `base.css` 6.4 K, `components.css` **25.6 K** (was 46.8 K),
`shell.css` 23.6 K, `site-gate.css` 6.6 K.

Lazy CSS per feature (K): viewer 36.8, discover 31.3, watch 28.2, library 19.0, creators 17.4,
collections 14.6, insights 9.0, import 7.5, settings 7.2, palette 4.6, unreachable 4.4, history 4.2.
A feature that opens still pays for its own sheet — that is the trade: the shell stops paying for
every screen.

## 5. Measured before / after (same harness, same fixture, same throttle)

Base is a worktree of `5b529ec` (Edition 03), p1 is `68c6fa8`, p2 is this commit. Same `.audit`
harness, same 4× CPU / Fast-4G profile, medians of the runs listed.

**Boot — mobile** (412×915 @ 2.625, CPU 4×, Fast-4G, `--settle 4000`; 3 / 4 / 4 runs):

| metric | base | p1 | p2 | vs base |
| --- | --- | --- | --- | --- |
| `xreels:app:ready` | 3 935 ms | 3 433 ms | **3 264 ms** | **−17.1 %** |
| route content | 5 314 ms | 4 269 ms | **4 133 ms** | **−22.2 %** |
| FCP | 608 ms | 592 ms | 592 ms | −2.6 % |
| `load` | 3 323 ms | 2 876 ms | 2 696 ms | −18.9 % |
| CLS | 0.0085 | 0.0091 | **0.0040** (max 0.0089) | better, gate < 0.05 |
| bytes before `app:ready` | 830 613 B | 716 757 B | **685 756 B** | **−144.9 K** |
| boot long tasks (count / total / worst) | 8 / 1 023 ms / 212 ms | 9 / 979 ms / 372 ms | 8 / 1 078 ms / 321 ms | within noise |

**Boot — desktop** (1440×900, no throttle; 3 runs each): `app:ready` 309 / 286 / 324 ms, route
content 386 / 364 / 397 ms, CLS 0.0057 / 0.0058 / 0.0058. All three are inside the noise of an
unthrottled boot; the desktop number is not what this phase moves.

**Interactions — mobile, 60-post library scroll, 3 flings, 2.6 s** (4 / 5 / 5 runs):

| metric | base | p1 | p2 | verdict |
| --- | --- | --- | --- | --- |
| worst long task | 102 ms | 107 ms | 195 ms (runs 64–195) | within the deck's noise |
| long-task total | 424 ms | 500 ms | 428 ms (runs 171–555) | unchanged |
| worst animation frame | 129 ms | 113 ms | 145 ms (runs 64–145) | within noise |
| frame p95 | 73.0 ms | 73.4 ms | 61.0 ms (runs 56–76) | same band |
| frames over 50 ms (of ~150) | 18 | 17 | 13 (runs 11–17) | same band |
| **CLS delta during the scroll** | 0 | 0 | **0.0012 in all 5 runs** | pass (was 0.10–0.39 mid-phase) |

The library deck is a smart shuffle with a random seed, so each run shows a different mix of
portrait and landscape tiles; the long-task columns are read as ranges, not as a single number.
The scroll gate (no long task > 50 ms) still fails — it failed at Phase 0 and Phase 1 — and the
numbers say this phase did not change it.

**Interactions — mobile, 4 Watch swipes** (4 runs each):

| metric | base | p1 | p2 |
| --- | --- | --- | --- |
| worst long task | 91 ms | 62 ms | **56 ms** (runs 50–56) |
| long-task total | 298 ms | 107 ms | **55 ms** (runs 50–165) |
| worst animation frame | 220 ms | 108 ms | **81 ms** (runs 77–81) |
| frame p95 | 40.4 ms | 32.7 ms | **28.9 ms** (runs 26.5–30.3) |
| frames over 50 ms | 6 | 3 | **2** (runs 1–4) |
| active cell after 4 swipes | `fx-12` | `fx-12` | `fx-12` |

**Decode — mobile Watch, 2 runs**: active cell `fx-14` presents 20 frames at `readyState 4`; the
two neighbours (`fx-06`, `fx-broken`) present **0 frames**. Only the active cell decodes — unchanged.

**Tap — mobile dock** (3 runs): Library **63–105 ms / 0 long tasks** (p1 66–77 ms, base 66 ms).
**Watch 779–825 ms / 1–2 long tasks** (p1 710–783 ms, base 351 ms). The watch chunk now carries
28.2 K of CSS on top of its 155.4 K of JS, so the cold tap is a little slower than Phase 1's. It
is the same Phase 3 debt, reported rather than hidden.

## 6. Tests

| suite | result |
| --- | --- |
| `npm run check` (ts-build check, lint-deps, lint-mobile) | **exit 0** |
| `npm run test:unit` | **367 / 367 pass** |
| `node --test tests/ui.test.mjs` | **24 / 31 pass** — the same 7 failures as before Phase 1 (6, 10, 15, 24, 26, 29, 30), none new |
| `sw-version` | `sw.js` bumped **v8 → v9** and the pin updated (`497c65aa2ef1`, body hash unchanged) |

Guards that moved with their rules (same assertions, different sheet):
`tools/lint-mobile.mjs` now reads `styles/features/tiles.css` for the tile hover gate, the tile
press gate, the no-scale-on-`:active` sweep and the `content-visibility` check; `tiles.css` and
`player.css` join `OWNER_SHEETS` because they own the rules they are forceful about
(`[hidden]` / reduced-motion). `tests/mobile-perf.test.mjs` and `tests/paint-budget.test.mjs` read
the tile rule from `tiles.css`; the intrinsic-size guard gained `tiles.css` to its file list.

The shared press rule (`.btn:active, .chip:active, …`) was split when the `.rail-act` and
`.transport-*` selectors went to sheets that do not load everywhere: the six shell selectors stay
in `components.css`, the two rail selectors go to `discover.css`, the three player selectors to
`player.css`.

## 7. Not verified

* **Not verified on physical hardware.** Chromium in a sandbox, CPU 4×, Fast-4G emulation. The
  numbers above are relative to the same sandbox baseline, not device measurements.
* `file://` boot not profiled (the harness serves over http). The manifest lists `styles/features/*.css`
  with relative paths, so the `file://` path is unchanged in kind, but it was not exercised.
* The cold Watch tap (779 ms) is a sandbox number; on a real device the chunk fetch is network-bound.
* Vercel: not checked for this commit yet.

## 8. Skills read

None were installed or invoked for this phase — the work is static analysis of the existing
sheets and the existing harness (see `.audit/perf.mjs`, `.audit/probe-cls.mjs`). The phase was
carried out with the standing rules: evidence over claims, no budget raised, no test weakened
(the `manifest-split` style ceiling went **down**, 130 → 80).