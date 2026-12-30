# Edition 06 final report — "Fix everything, scroll like X/Instagram"

Repair edition on the Edition 05 Obsidian Pulse identity (no redesign): fault
repair + scroll/feed re-engineering. Evidence: `.design-edition06/shots/`
(before-*, p1–p7, state-*), `traces/` (baseline-probe, p2-before/after,
p4-after, p7-after, phase6-matrix, css-alive-classes), `decisions.md` (D1–D32),
`baseline.md`, `redteam.md`. Gates: `npm run check` 0 · unit 383/383 · paint
lint seeded-proven (10 violations caught, clean tree passes).

## §1 fault dispositions

| # | fault | verdict | proof |
|---|---|---|---|
| 1 | dock overlays content (`--bottom-nav-h:0px`) | FIXED | token `calc(68px + var(--edge-b))`; probe padding-bottom 90px; D7 |
| 2 | JS-measured `--hdr-offset` | FIXED | token arithmetic; JS measure deleted; D6 |
| 3 | search/pill width snaps | FIXED | transform-only morphs, fixed-width search; D8 |
| 4 | touch targets <44px | FIXED | tile-more 44×44 probe; Watch measured 44×44; D9 |
| 5 | `var(--signal)` ≤3% unmeasured | FIXED (measured ≤2.56%) | pixel-count method; sites 128→82; D10 |
| 6 | 63 box / 12 drop / 8 text shadows | FIXED | two-elevation system; drop/text = 0; lint-banned; D11 |
| 7 | aliases, warm-ink rgb, dup selectors, `!important`×35 | FIXED (aliases/rgb/dupes); `!important` 35→34 (remaining are token override points) | D12/D14; lint §3 duplicate/alias/raw-rgb rules |
| 8 | CSS 213,979B / eager ~68K / scripts ~415K → targets 190K/60K/400K | **NOT MET** — total 214,349B, eager styles 64.7K, eager scripts 416.3K. Runtime-evidence prune found only 1,253B dead CSS (495 runtime classes collected); the rest is live. Eager chain is boot-critical (importer.boot() at startup). Ceilings ratcheted to actuals (66K / 418K) | traces/css-alive-classes.json; D16/D23 era decisions + Phase 7 |
| 9 | recycled tiles animate on mount | FIXED | item-in deleted; lint-banned; computed animationName=none |
| 10 | content-visibility wrong intrinsic size | FIXED | removed from `.tile` (180px placeholder vs 119px real); CLS 0.239→0.000; D16 |
| 11 | no srcset anywhere | FIXED | `app.media.still()` tiered srcset (340/660/1024w honest), lazy-loader promotion; unit-tested with stub resolvers (fixture tiers collapse by design); D23 |
| 12 | rails lack touch-action | FIXED | `pan-x pan-y` explicit on tracks; D20 |
| 13 | hover-only info / hidden captions on touch | FIXED | unified touch strip (library `display:none` + duplicate components.css implementation deleted); measured strip == reserved |
| 14 | page-in 240ms + snapshot double cost | FIXED | 180ms + VT group 220ms; D17 |
| 15 | header/dock scroll repaints, dock-hide jumps | FIXED | passive+rAF already; transform-only dock; geometry cached (below) |
| 16 | rail layout reads on scroll | FIXED | cached geoMax/geoPages/geoW; scroll reads scrollLeft only; D15 |
| 17 | skeleton geometry mismatch | FIXED | measured per rail class × viewport; D18 |
| 18 | Watch chrome cost (triple ambient) | FIXED | one ambient layer (.cell-bg); opaque .cell-bar; settle 220ms 10/10; D27/D28 |
| 19 | preview desktop-only | FIXED | touch long-press peek (video), verified open/close; Library = selection; D25 |
| 20 | scroll restoration unverified | FIXED | matrix: 1400→1400 restore; re-tap→top; 20/20 cells; D31 |
| 21 | five sheets need clean rewrites | PARTIAL | discover.css deduped + dead rules out; watch/viewer ambient+chrome fixed; runtime harvest proved remaining CSS live, so full rewrites were descoped as risk > benefit. Honest debt — see redteam.md |
| 22 | type hierarchy collapses at 12px | PARTIAL | tile system raised (handle 13px/600, caption 13px); 12px remains for meta/badges by design |
| 23 | states never screenshot-verified | FIXED | per-phase shot sets + state-* (locked, empty, lean, library) |
| 24 | concepts had no visual proof | FIXED | before/p1–p7 sets at 412×915, 360×740, 1440×900 |

Bonus criticals found by evidence: **B-1** hero View button CSS swallowed by an
unclosed comment since Edition 05 (D13); **Settings cold-load failure**
(`app.ports.playerEngine` undefined on deep-link; D32).

## Budgets (§4/§8) vs measured (412×915 rig unless noted)

| budget | target | Edition 06 measured | verdict |
|---|---|---|---|
| Discover fling CLS | <0.05 | 0.239 → **0.000** (p7-after) | PASS |
| Long tasks >50ms | 0 | 0 in all traces | PASS (rig) |
| Watch swipe settle | ≤280ms | max 220ms, 10/10 | PASS |
| Palette first results | <50ms | 18ms | PASS |
| Warm route | <200ms | 4–110ms | PASS |
| Library search/filter | — | 7ms / 34ms (2,000 posts) | PASS |
| Viewer open | — | 48ms to visible | PASS |
| Boot ≥20% faster than Ed05 | −20% | 503ms vs 506ms median (same rig/protocol) | **NOT MET** — fixed costs (fixture parse, splash) dominate on rig; evidence-why recorded (D30) |
| Eager styles | ≤60K | 64.7K (ceiling 66K) | NOT MET |
| Eager scripts | ≤400K | 416.3K (ceiling 418K) | NOT MET |
| Total CSS | ≤190K | 214.3K | NOT MET |
| Signal share | ≤3% | ≤2.56% all screens | PASS |

Frame-%>16.7ms was rig-bound under swiftshader (100% even idle) and is not
cited as evidence either way; long-task/CLS/timing measures above are the
honest signals available.

## Not verified (explicit)

- Real mid/low Android hardware (all evidence: headless Chromium 158, swiftshader).
- Real CDN image behaviour (srcset tiers unit-tested with stubs; fixture collapses tiers).
- iOS Safari (long-press contextmenu path, DVH units) — no WebKit evidence.
- Boot-time delta on real devices; GPU frame times.
- Watch/Viewer media pixels (fixture clip renders near-black headless; DOM-verified only).
- Full-sheet rewrites (§1.21) and the remaining `!important` override points.

## Gates

`npm run check` 0 · `npm run test:unit` 383/383 · lint seeded battery 10/10 ·
lint-deps clean · matrix 20/20 · shots 19/19 (p7).
