# Phase 0 baseline — Edition 06 (base: main @ 5a5e3f8, after PR #89)

## Browser route (proven)
- Sandbox ships no Chromium and `IMPECCABLE_BROWSER` is unset; `storage.googleapis.com`
  and Debian hosts are unreachable (curl http 000). Route that works here:
  `@sparticuz/chromium` (npm registry) extracted to /tmp + three missing NSS libs
  (`libnss3`, `libnssutil3`, `libnspr4`) built from Mozilla GitHub source
  (mozilla/nspr patched to x86_64, mozilla/nss via gyp+ninja) into /tmp/browser-libs.
  Nothing browser-related is committed (AGENTS.md law kept).
- Launch verified: `Chromium 158.0.8127.0`, app boots from the repo's own static
  shape; `tools/edition06-harness.mjs` drives it via IMPECCABLE_BROWSER +
  EDITION06_LD_LIBRARY_PATH. On a normal dev machine: `IMPECCABLE_BROWSER=/usr/bin/chromium`.

## Gates at baseline (expected green — this is a repair pass, not a rescue)
- `npm run check` → exit 0 (ts-build current; lint-deps 108 modules; lint-mobile pass; lint-edition05 pass)
- `npm run test:unit` → 378 pass / 0 fail
- Sizes: total CSS 213,979 bytes; eager styles ~68K (ceiling 70K); eager scripts ~415K (ceiling 420K)

## Fixture
- `tools/edition06-harness.mjs` `makeFixture(2000)`: seeded (mulberry32 20261230),
  64 creators, mixed aspects/kinds, 2% broken videos, starred flags. Served at
  `/data/posts.js`; posters/avatars generated per-seed at `/__fx/...`; videos use
  the repo's `tests/fixtures/clip.webm`. No private bytes anywhere.

## Screenshots (before/)
19 shots, all ok: `.design-edition06/shots/before-*.jpg` (360×740, 412×915,
1440×900; discover/library/watch/collections/creators/insights/history/settings/
unreachable/viewer/palette + scrolled discover). Runner: `tools/edition06-shots.mjs`.

## Runtime probe (traces/baseline-probe.json; headless rig, unthrottled =
## indicative only — Phase 2 re-measures under CDP CPU throttling)
- Library: `--bottom-nav-h = 0px` live; dock 68px; tile-info `display:none` live;
  `.tile-more` 30×30; `.masonry-item > *` animation `item-in` live; CLS 0 on this
  rig (local instant SVG posters understate real-network shift — code risk stands).
- Library fling (rig): 33.1% sampled frames >16.7ms, max 17ms — sampler shares the
  main thread with the scroll driver; treat as rig-relative baseline, not a device claim.
- Discover: `.rail-item` animation `item-in` live; rail tile-info visible on touch
  (flex), caption visible (flow-root) on rails; hero height 683px of 915px viewport.

## Fault verdicts (§1 numbers; evidence = grep / probe / screenshot)
| § | Verdict | Evidence |
|---|---------|----------|
| 1.1.1 | CONFIRMED | tokens.css `--bottom-nav-h: 0px`; probe live 0px; before-import screenshot (Edition 05 report session) + library shot show tiles under dock |
| 1.1.2 | CONFIRMED | layout.ts:232 getBoundingClientRect → --hdr-offset; railMode forces 0 |
| 1.1.3 | CONFIRMED | shell.css `.hdr-search.open { width: min(46vw,380px) }`, opacity-only transition |
| 1.1.4 | CONFIRMED | .btn-sm 34px, .btn-icon 40px, .input 38px, .seg 28px, .chip 34px, .menu-item 40px, .tile-more 30×30 (probe) |
| 1.1.5 | CONFIRMED (count differs) | `var(--signal)` ×128 in styles (brief said ~168 incl. tints); %-of-screenshot never measured |
| 1.1.6 | CONFIRMED | box-shadow 73 lines, drop-shadow 12, text-shadow 8 (grep) |
| 1.1.7 | CONFIRMED | --accent*×5/--amber/--teal/--glass×2/--bg-2,3,4 aliases in tokens.css; 44 warm-ink rgb() lines in 8 sheets; !important ×35; duplicate selectors (discover billboard/bento, tiles .tile-info etc.) |
| 1.1.8 | CONFIRMED | 213,979 bytes total CSS |
| 1.2.9 | CONFIRMED | tiles.css:267 + discover.css:113 item-in 320ms + stagger on mount; probe live |
| 1.2.10 | CONFIRMED (code) | tiles.css `.tile { content-visibility:auto; contain-intrinsic-size:auto var(--tile-min,180px) }` aspect-blind inside absolute masonry; CLS unproven on rig (see probe note) |
| 1.2.11 | CONFIRMED | media.ts consumes dataset.srcset; zero callers set it (grep) |
| 1.2.12 | CONFIRMED | no touch-action on .rail-track/.recent-track/chip rows (grep; only .sheet-drag) |
| 1.2.13 | CONFIRMED with nuance | Library ≤767px `.lib-grid .tile-info{display:none!important}` (library.css:100, probe live) + touch caption hidden (tiles.css:224); Discover rails DO show info on touch (probe flex) |
| 1.2.14 | CONFIRMED (code) | shell.css `.outlet > * { animation: page-in 240ms }` every mount; VT slide 30% (shell.css keyframes) |
| 1.2.15 | PARTIAL | reactions exist (hdr class at scroll thresholds, dock hide, sticky bar shadow); repaint cost to measure in Phase 2 traces |
| 1.2.16 | CONFIRMED with nuance | rail.ts updateArrows/updateTicks read scrollWidth/clientWidth; rAF-throttled (onScrollThrottled) but still layout reads per frame + tick DOM writes |
| 1.2.17 | CONFIRMED | feature-loading-card generic 3/4 grid; rail skel widths fixed buckets (rail.ts setSkeleton) |
| 1.2.18 | CONFIRMED | .watch + .cell + .cell-bg all `background: var(--ambient)` (watch.css:26-28); drop-shadows over video ×5 in watch.css |
| 1.2.19 | CONFIRMED | ui/preview.ts hover-intent 500ms only; no long-press path (grep) |
| 1.2.20 | CONFIRMED (unverified matrix) | outlet.ts scrollMemo exists (per route key); full matrix §3.7 untested |
| 1.3.21 | CONFIRMED | discover 22,908B / watch 25,627B / viewer 23,310B / components 25,409B / shell 24,026B; dup rules inside |
| 1.3.22 | CONFIRMED | font-size:12px ×115 declarations |
| 1.3.23 | CONFIRMED | Edition 05 shipped zero state screenshots (its final report admits it) |
| 1.3.24 | CONFIRMED | Edition 05 concepts were HTML+scores, no browser shots |

## Additional findings from baseline screenshots (not in §1, logged honestly)
- B-1: Discover hero "View" button renders as a broken white block (icon stacked
  over wrapped text) on mobile AND desktop (`before-discover-412x915.jpg`,
  `before-discover-1440x900.jpg`). Fix in Phase 1/3 chrome+discover work.
- B-2: Mobile hero is 683px/915px (75% of first viewport) — browsing starts late (§3.2).
- B-3: Library tiles at rest show poster SVG seam/text artifacts — fixture only, not app.

## Phase 0 gate
PASS: rendering route proven, fixture + harness committed, 19 baseline screenshots,
probe JSON, every §1 fault confirmed/rebutted with evidence above. No code changes
to the app in this phase.
