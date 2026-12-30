# Edition 04 — Phase 0 baseline: what the Screening Room actually costs

**Status:** measurement only. No visual, CSS, token, layout, script or manifest change was made in this phase.
**Branch:** `arena/a8b633f0-reel` (from `5b529ec`, the merged Edition 03 state).
**Commit:** `UI v4 phase 0: measurement baseline (no visual change)`.

---

## 1. How these numbers were taken (and what they are not)

The app is a local-first PWA with no server, so "first interactive" has to be measured against a
fixture that is *the same app* with a synthetic library. The harness is dev-only, gitignored
(`.audit/`), and never reads `data/x-posts*.json`, `data/r-posts.json`, `data/posts.js` or `api/library`.

| file | role |
| --- | --- |
| `.audit/harness.mjs` | static server for the real app + 14 synthetic posts (`fx-01…fx-14`, one album, one broken clip); SVG posters generated per post, video = `tests/fixtures/clip.webm` (160×90 VP8, 10 fps, 32 s) |
| `.audit/shots.mjs` | screenshots at 360×740 / 412×915 / 1440×900 for `discover, library, watch, settings, insights, creators` |
| `.audit/perf.mjs` | profiles `boot`, `scroll`, `swipe`, `tap`, `decode`, `trace`; `--arm` A/B switches one suspect off with injected CSS |

Profiles (`perf.mjs`):

* **mobile** — 412×915, DPR 2.625, touch, **CPU throttle 4×**, network **150 ms / 1.6 Mbps down / 750 kbps up**
  (the Chrome-class mid-range proxy the Edition 04 guide asks for). Service-worker registration is
  stubbed out so every run is a cold network boot.
* **desktop** — 1440×900, DPR 1, no throttle.

Instrumentation is `PerformanceObserver` for `layout-shift`, `longtask` and `long-animation-frame`
plus a rAF frame-delta sampler around every interaction, injected with `evaluateOnNewDocument`.
Boot marks come from the app's own `xreels:*` marks (`xreels:app:ready`), and "route content" is the
first non-skeleton node inside `.outlet[data-feature]`.

> **Not verified on physical hardware.** These are headless Chromium + emulated CPU/network numbers in
> a Linux sandbox. They are comparable *to themselves* across phases (same harness, same fixture, same
> throttle) and they are good enough to rank costs and to prove a regression, but they are not a
> claim about a Pixel or a Galaxy. Raster/GPU cost of `filter`, `backdrop-filter` and blur is only
> partly visible here (software raster runs off the main thread).

Reproduction:

```sh
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs boot   --runs 5 --profile mobile --tag baseline
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs scroll --runs 3 --profile mobile --posts 60 --tag baseline
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs swipe  --runs 4 --profile mobile --tag baseline
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs tap    --runs 2 --profile mobile --tag baseline
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs decode --runs 2 --profile mobile --tag baseline
LD_LIBRARY_PATH=/tmp/al2023/lib node .audit/perf.mjs trace  --runs 2 --profile mobile --route watch --tag baseline
```

Raw JSON for every run is in `.audit/perf/baseline/*.json` (untracked).

---

## 2. Static budgets — before any Edition 04 work

Measured from `src/manifest.js` + file sizes, exactly the way `tests/manifest-split.test.mjs` measures them.

| budget | actual | ceiling | headroom |
| --- | --- | --- | --- |
| eager **scripts** (88 files) | **604.0 K** | 604 K | **0 K — at the ceiling** |
| eager **styles** (6 sheets) | **114.7 K** | 130 K | 15.3 K |
| lazy scripts (11 features) | 251.9 K | — | fetched on demand |
| lazy styles (12 sheets) | 93.8 K | — | fetched on demand |

Eager scripts, largest first: `watch/index.js` 52.1 K, `core/query/engine.js` 26.9 K,
`watch/cell.js` 25.4 K, `application/services/importer.js` 24.3 K, `core/ranking/rails.js` 21.8 K,
`application/services/activity.js` 21.6 K, `core/availability.js` 17.8 K, `shell/layout.js` 16.3 K,
`application/services/catalog.js` 14.3 K, `application/services/playback.js` 13.8 K,
`infrastructure/datasources/index.js` 11.9 K, `core/adapters/xdash.js` 11.8 K.

Eager styles: `components.css` 46.8 K, `features/watch.css` 24.4 K, `shell.css` 23.6 K, `tokens.css` 7.0 K,
`site-gate.css` 6.6 K, `base.css` 6.4 K.

Edition 04 targets to ratchet: **eager scripts ≤ 420 K, eager styles ≤ 80 K.**

---

## 3. Boot — the first-interactive numbers

Mobile profile, 5 runs, median (range in brackets):

| metric | mobile (throttled) | desktop (no throttle, 3 runs) |
| --- | --- | --- |
| TTFB | 151 ms | 5 ms |
| first-paint / FCP | 596 ms | 104 ms |
| DOMContentLoaded | 563 ms | 71 ms |
| load | 3 277 ms | 264 ms |
| **`xreels:app:ready`** (splash hidden, shell live) | **3 811 ms** | 309 ms |
| **route content mounted** (first real screen) | **4 994 ms** | 386 ms |
| CLS (median / worst) | 0.0085 / 0.0102 | 0.0057 / 0.0057 |
| boot long tasks (count / max / total) | 5 / 140 ms / 527 ms | 0 (LoAF max 440 ms) |
| worst boot animation frame (LoAF) | 442 ms | 440 ms |
| resources started before `app:ready` | 830.6 K (91 scripts + 12 styles) | same bytes, no throttle |

What the trace says about that 3.8 s: it is almost entirely **script arrival + parse/compile/eval**, not
paint. `watch/index.js` (52 K) is 2 435 ms of its own resource time on the wire under 4× CPU, `watch/cell.js`
(26 K) 2 429 ms, `shell/layout.js` (16.7 K) 2 156 ms, `core/query/engine.js` (27.6 K) 762 ms, `rails.js` 769 ms,
`importer.js` 920 ms. The biggest boot LoAF is `boot.js` 126 ms, then an `IDBTransaction.oncomplete` handler
95 ms, then `LINK.onload` (stylesheets arriving) 7 ms + 6 ms, then a 55–99 ms rendering frame.

**The gap between `app:ready` (3 811 ms) and route content (4 994 ms) is 1 183 ms of lazy Discover chunk**
(`ui/tiles.js`, `ui/pull-to-shuffle.js`, `ui/rail.js`, `features/discover/index.js`, `editorial.css`,
`features/discover.css`) fetched *after* the splash is already gone. The user sees a skeleton for that whole
second.

---

## 4. Interactions — where the frames go

### 4.1 Library scroll (60 posts, 3 flings, 2.6 s, mobile)

| metric | value |
| --- | --- |
| long tasks | 0–6 per window, **worst 86 ms** |
| long animation frames | **worst 81 ms** |
| frame delta p50 / p95 / worst | 17.4 / 56.8 / 81.5 ms |
| frames over 33 ms / over 50 ms | 39 / **11** of ~150 |
| scroll distance | 1 437 px |
| CLS during scroll | 0.0000 |

The long frames are **rAF scripts** — `FrameRequestCallback` 15 ms + 10 ms in one 81 ms frame,
9 ms + 7 ms in a 64 ms frame. That is the masonry/layout pass (`ui/masonry.js`), the shared image
observer (`app.media`), and the rail ticks, all running per frame while `content-visibility: auto`
tiles come in and out of the viewport.

### 4.2 Watch swipe (4 swipes, mobile)

| metric | value |
| --- | --- |
| long tasks | 0–1 per window, **worst 57 ms** |
| long animation frames | **worst 62 ms** (95 ms in one run) |
| frame delta p50 / p95 / worst | 16.6 / 26.6 / 84.1 ms |
| frames over 33 ms / over 50 ms | 6 / **1** |
| active cell after 4 swipes | `fx-12`, 5 cells in the deck |
| CLS during swipe | 0.0000 |

Every long frame on the deck is **`DIV.onpointerup`** — the gesture handler itself, 44 ms and 38 ms of
script in two of the frames. The swipe path is main-thread JS, not paint.

### 4.3 Tap (mobile, bottom dock)

| tap | latency to route content | long tasks in the tap window |
| --- | --- | --- |
| Library | 66 ms | 0 |
| Watch | **351 ms** | **3** |

Watch's route entry is the expensive one: the deck builds its cells on mount.

### 4.4 Decode (the "only the active cell decodes" gate)

Watch screen, 2 s window, frames counted with `requestVideoFrameCallback`:

| cell | active | paused | frames in 2 s |
| --- | --- | --- | --- |
| `fx-14` | yes | no | **20** (10 fps clip) |
| `fx-06` | no | yes | 0 |
| `fx-broken` | no | yes | 0 (readyState 0) |

**Cleared.** Only the active cell presents frames; neighbours are paused. (3 `<video>` elements in the DOM
at that moment — the deck builds incrementally, so this is a snapshot, not a proof for a 50-post scroll.)

### 4.5 Main-thread paint cost on Watch (CDP trace, 2.5 s, mobile)

`UpdateLayoutTree` 35 ms, `Layerize` 13 ms, `Layout` 11 ms, `PrePaint` 5 ms, `Paint` 4 ms,
`ProxyImpl::ReadyToCommit` 3 ms, `HitTest` 3 ms over the whole 2.5 s. Main-thread paint is cheap; the
expensive part is elsewhere.

---

## 5. §2 suspects: confirmed / cleared / not measurable in the sandbox

Each suspect was tested by disabling *that* effect with injected CSS after `app:ready` and re-running the
same profile (`--arm`). Four runs per arm on the swipe profile; baseline is in the same table.

| # | suspect (where) | evidence | verdict |
| --- | --- | --- | --- |
| 1 | `.cell-bg` letterbox backdrop: `filter: blur(40px) brightness(.45) saturate(1.3); transform: scale(1.1)` on a full-viewport layer (`styles/features/watch.css:23`, `src/features/watch/cell.ts:241`) | swipe baseline vs `--arm no-letterbox-blur`: long-task max 57 → 57 ms, LoAF max 95 → 82 ms, frame p95 26.6 → 23.3 ms, worst frame 84.1 → 63.4 ms | **Not a main-thread cost.** Raster-only suspect (blur over a viewport-sized layer, re-rasterised on every cell change). Needs a physical device to price. Kept on the watch list for Phase 5. |
| 2 | `backdrop-filter` on `.btn-glass` (`components.css:21`) and `.watch-upnext` (`watch.css:128`) | `--arm no-backdrop` (2 runs): long-task max 66 ms, LoAF 102 ms — no better than baseline | **Not confirmed** in sandbox. |
| 3 | live privacy blur `[data-blur]` / `.blurred` (`base.css:55,99`, `components.css:344`) | only active when the user turns privacy blur on; not on the default path | **Cleared for the default path.** |
| 4 | 15 `drop-shadow` filters (watch 8, viewer 6, components 1) | `--arm no-shadow` (4 runs): long-task max 54 ms, LoAF max 72 ms, frame p95 27.7 ms, worst 57.7 ms — within noise of baseline | **Not confirmed** in sandbox. |
| 5 | splash exit `scale(12)` + `blur(6px)` + `word-breathe` letter-spacing (`shell.css:352,372-374`) | `--arm no-anim` (2 runs) on swipe: no change; the splash exit is a one-off 240 ms | **Not confirmed**; but it is a letter-spacing animation, which the motion budget forbids regardless. |
| 6 | hero `art-drift 26s infinite alternate` + `media-sheen` (`editorial.css:22,29`) and 5 more infinite sweeps (collections 25, creators 25, insights 11, import 67) | `--arm no-anim`: LoAF max 98 ms vs 95 ms baseline — no measurable difference in the sandbox | **Not confirmed** in sandbox. Still banned by the motion budget (infinite, not a spinner). |
| 7 | 15 `drop-shadow`s + `filter` chains on tiles during scroll | scroll A/B not separable from the rAF cost above | **Not confirmed**; scroll cost is JS (see §4.1). |
| 8 | eager script chain 604 K, dominated by `watch/*` (79 K), `core/query/engine.js` (27 K), `importer.js` (24 K) | boot trace: 2 435 ms resource time on `watch/index.js`, 2 429 ms on `watch/cell.js`, 3 277 ms `load`, 3 811 ms `app:ready` | **CONFIRMED — the single largest cost in the app.** |
| 9 | lazy Discover chunk after the splash (1 183 ms of skeleton) | `app:ready` 3 811 ms vs route content 4 994 ms | **CONFIRMED — second largest.** |
| 10 | rAF work on scroll (masonry + image observer + rail ticks) | scroll LoAF: `FrameRequestCallback` 15+10 ms in an 81 ms frame, 9+7 ms in a 64 ms frame | **CONFIRMED.** |
| 11 | watch gesture handler (`DIV.onpointerup`) | swipe LoAF: 44 ms and 38 ms of script in the gesture frames | **CONFIRMED.** |
| 12 | type floor (dock 9 px, `.side-label` 9.5 px, `.upnext-text i` 9.5 px, `nextup-text i` 9.5 px, `.hdr-link::before` 9 px, ~50 rules at 10/10.5 px) | static grep | **CONFIRMED as a design-law breach**, not a perf cost. Belongs to the type/rhythm phase. |

A/B note: with 4 runs per arm every CSS-paint arm lands inside the noise band (frame p95 21–28 ms, LoAF
max 72–102 ms). That is itself the finding: **on this hardware the paint-heavy CSS is not what makes the
app feel slow — script volume and per-frame JS are.** The raster side stays unverified until a device is
available (§11 decision 4).

---

## 6. Top five costs, ranked

1. **Eager script volume, `watch/*` first.** 604 K / 604 K, of which `watch/index.js` + `watch/cell.js` are
   77.5 K. Boot cost 3 811 ms to `app:ready` on the mobile profile; `load` 3 277 ms.
2. **The lazy Discover chunk after the splash.** 1 183 ms of skeleton between `app:ready` (3 811 ms) and
   first route content (4 994 ms).
3. **Per-frame JS on scroll.** worst long task 86 ms, worst LoAF 81 ms, 11 of ~150 frames over 50 ms in a
   2.6 s fling; the scripts are `FrameRequestCallback` (masonry / image observer / rail ticks).
4. **The watch gesture handler.** 44 ms of `DIV.onpointerup` script per swipe; worst long task 57 ms;
   Watch route entry 351 ms and 3 long tasks on tap.
5. **Style sheet volume.** 114.7 K eager (components 46.8 K, watch 24.4 K, shell 23.6 K); stylesheet
   `LINK.onload` events show up inside boot LoAFs (7 ms + 6 ms). Budget is 80 K.

---

## 7. What the baseline says about the gates

| Edition 04 gate | baseline | verdict |
| --- | --- | --- |
| eager scripts ≤ 420 K | 604 K | **fails, by 184 K** |
| eager styles ≤ 80 K | 114.7 K | **fails, by 34.7 K** |
| first-interactive ≥ 30 % faster | 4 994 ms route content / 3 811 ms `app:ready` | baseline; target ≤ 3 496 ms route content |
| CLS < 0.05 | 0.0085 mobile, 0.0057 desktop | **passes** — hold it |
| no long tasks > 50 ms on tap / scroll / swipe | scroll 86 ms, swipe 57 ms, tap 351 ms / 3 tasks | **fails on all three paths** |
| only the active Watch cell decodes | active 20 frames, neighbours 0 | **passes** — hold it |
| motion budget (120/200/300 ms, `transform`/`opacity` only) | `viewer.css:153` transitions `width`/`height`; `watch.css:71` `transition: all`; `viewer.css:39` `background-image`; `components.css:601,613` `height`; 15 infinite animations; 3 `scale(12)`/`letter-spacing` keyframes | **fails** — Phase 6/7 |
| three durations only | `--dur-*` tokens exist; 600 ms on `editorial.css:12`, 350/240/160 ms hard-coded, `90ms`, `160ms`, `120ms` literals | **fails** — Phase 6/7 |

---

## 8. Phase plan (as fixed by the Edition 04 guide)

| phase | scope | gate |
| --- | --- | --- |
| 0 | measurement, this report | baseline numbers recorded, no visual change |
| 1 | eager budget: move `watch/*` and the heavy core files off the first paint | eager scripts ≤ 420 K |
| 2 | eager CSS to ≤ 80 K (strip/defer, no sheet moved to lazy to cheat) | eager styles ≤ 80 K |
| 3 | boot chain: first interactive ≥ 30 % faster | route content ≤ 3 496 ms |
| 4 | scroll + gesture JS: rAF work, deck handler, content-visibility | no long task > 50 ms on scroll/swipe |
| 5 | watch paint path: letterbox backdrop, decode budget, effects | same gate, verified with traces |
| 6 | motion budget: 120/200/300 ms, transform/opacity only, no infinite except spinner | lint rule + audit |
| 7 | interaction + state polish, lean effects as the automatic floor | no regressions, CLS held |
| 8 | type floor / rhythm, accent variants removed (default), desktop hero settle | design law + tests |
| 9 | evidence, screenshots, README, Arabic difference list, PR | Vercel green |

Owner decisions from §11 with defaults applied while silent: accent variants **removed** (Phase 8),
desktop hero motion **single settle then rest** (Phase 6), letterbox backdrop **dominant-colour field**
(Phase 5), physical Android device **not available** (stated, not assumed away).

---

## 9. Not verified

* **Physical Android device** — no device in this environment; all numbers are Chromium-in-sandbox with
  CPU/network emulation. Raster and GPU cost of blur/backdrop-filter/drop-shadow are the least reliable
  numbers here.
* iOS Safari — not measured (out of Edition 04 scope, the primary target is Android Chrome).
* `file://` boot was not profiled (the harness serves over http); the file:// path is covered by the UI
  suite's smoke test, not by a timing.
* The decode check is a snapshot at rest on the Watch screen, not a long-deck decode sweep.