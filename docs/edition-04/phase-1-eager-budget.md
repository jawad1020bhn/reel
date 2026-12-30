# Edition 04 — Phase 1: the eager chain, 604 K → 412 K

**Gate:** eager scripts ≤ 420 K. **Result: 412.5 K / 67 files — pass** (was 604.0 K / 88 files).
**Commit:** `UI v4 phase 1: eager scripts 604K → 412K (Watch and the player stack go lazy)`.
**Zero visual change:** no stylesheet, token, component or layout was touched in this phase.

---

## 1. What moved, and why those files

The Phase 0 report ranked script volume as the single largest cost (§6, #1): 604 K parsed on
every first paint, `watch/*` first (79 K), and the boot trace showed `watch/index.js` alone costing
2 435 ms of resource time under the 4× CPU profile. Phase 1 takes every module that **no screen
needs before its first paint** off the eager chain.

| moved | size | to | why it is safe |
| --- | --- | --- | --- |
| `src/features/watch/{index,cell,gesture}.js` | 80.8 K | new `watch` lazy feature | Watch is a dock tab; the descriptor registers it before load, the outlet shows its skeleton for the one chunk fetch, exactly like Library |
| `src/ui/{transport,video-pool,zoom-gesture,zoom-math,media-feedback,image-wall,image-wall-math,idle}.js` | 40.0 K | `watch` + `viewer` chunks | only `features.watch.cell`, `features.viewer` and `features.settings` depend on them — all lazy |
| `src/core/{media/actions,display/fit}.js` | 6.2 K | `watch` + `viewer` chunks | same reverse-dependency list |
| `src/infrastructure/media/{player,prefetch}.js` | 18.5 K | `watch` + `viewer` chunks | `app.playback` resolved them as constructor deps; now resolved on first use (see §2) |
| `src/ui/{tile,preview,post-menu,viewer-transition}.js` | 26.3 K | every tile-grid chunk (discover, library, creators, collections, viewer) | `ui.tile` is used only by `ui.tiles`, which is itself lazy |
| `src/core/ranking/rails.js` | 21.8 K | `discover` chunk | `app.catalog.buildRails`/`spotlight` are called by Discover only |
| `src/application/services/shuffle.js` | 2.2 K | `settings` + `palette` chunks | both consumers are lazy; the module had no eager consumer at all |

Not moved, on purpose: the query engine (`core.query.engine`, 27 K) — the landing screen queries
with it before anything is on screen, so moving it only moved the cost from `app:ready` to the
Discover chunk. `infra.media.offline` (6.8 K) — the service worker is registered after `app:ready`
already, but it is a boot-order invariant worth keeping in the easy-to-audit list.

## 2. Three seams that had to change to make the moves legal

1. **`app.catalog`** no longer takes `core.query.engine` / `core.ranking.rails` as constructor
   dependencies. It resolves them through `engine()` / `rails()` accessors at the call sites
   (`query`, `facets`, `describe`, `shuffle`, `buildRails`, `spotlight`). Every caller is a lazy
   feature that loads those two modules with its own chunk.
2. **`app.playback`** no longer takes `app.ports.playerEngine` / `app.ports.mediaPrefetch` at
   construction; it resolves them on first use (the shell only ever touches mute/speed/pauseAll,
   which need neither). The `assertPort` check is kept, on first use, so a broken player module
   still fails loudly.
3. **`src/boot.ts`** asserts only the ports whose implementation is in the eager chain
   (`storage, router, mediaResolver, platform, dataSources, installApp, offlineCache`). Asserting
   `playerEngine`/`mediaPrefetch`/`badge` at boot would have dragged those 20 K back in — the old
   loop resolved every `SHAPES` key unconditionally.

`core.util` gained `loadScript(src)` (same one-shot record the lazy-feature loader and the adapter
injector already share) so a module can be fetched on demand without a second copy of that logic.

## 3. Static numbers

| | before | after |
| --- | --- | --- |
| eager scripts | 604.0 K / 88 files | **412.5 K / 67 files** |
| eager styles | 114.7 K / 6 sheets | 114.7 K / 6 sheets (Phase 2) |
| `tests/manifest-split.test.mjs` ceiling | 604 | **420** (ratcheted, 7.5 K of headroom left) |

Lazy chunks after the move (JS): watch 155.4 K (17 scripts), viewer 130.2 K, discover 79.1 K,
library 67.7 K, creators 44.2 K, collections 43.8 K, settings 38.0 K, import 23.5 K, insights 19.5 K,
unreachable 15.4 K, palette 11.2 K, history 10.3 K. Every lazy feature declares a script; no file
appears both eagerly and lazily; every file still exists.

`src/manifest.ts` is the source of truth for the manifest (the `.js` is generated), so the edit
went there and `npm run ts:build` rewrote `src/manifest.js`.

## 4. One small change inside the loader: a chunk's scripts load in parallel

`app.features.load` awaited each script in a `for` loop, so a 9-script chunk paid the **sum** of
every script's latency. Classic scripts evaluate independently and the kernel resolves modules by
name, so nothing depends on their order; styles and scripts now go out together with
`Promise.all`. This is what took route content from 4 978 ms (sequential, measured right after the
move) to 4 269 ms.

## 5. Measured before / after (same harness, same fixture, same throttle)

Baseline measured on a worktree of `5b529ec` (the Edition 03 merge) with the same `.audit` harness,
so the comparison is not against a stale number from a different session.

**Boot — mobile profile** (412×915 @ 2.625, CPU 4×, Fast-4G; 4 runs p1 vs 3 runs base, medians):

| metric | base (5b529ec) | p1 | change |
| --- | --- | --- | --- |
| `xreels:app:ready` | 3 935 ms | **3 433 ms** | **−12.8 %** |
| route content (first real screen) | 5 314 ms | **4 269 ms** | **−19.7 %** |
| first paint / FCP | 608 ms | 592 ms | −2.6 % |
| `load` | 3 323 ms | 2 821 ms | −15.1 % |
| CLS | 0.0085 | 0.0091 | +0.0006 (gate < 0.05) |
| bytes started before `app:ready` | 830 613 B | **716 757 B** | **−113.9 K** |
| boot long tasks (count / total / worst) | 8 / 1 023 ms / 212 ms | 9 / 979 ms / 372 ms | total −4 %, one noisy run |
| worst boot animation frame | 582 ms | 645 ms | noise |

**Boot — desktop profile** (1440×900, no throttle; 3 runs each):

| metric | base | p1 |
| --- | --- | --- |
| `app:ready` | 309 ms | **286 ms** |
| route content | 386 ms | **364 ms** |
| CLS | 0.0057 | 0.0058 |
| bytes before `app:ready` | 830 613 B | 716 757 B |

**Interactions — mobile, 60-post library scroll, 3 flings, 2.6 s** (base 4 runs on the worktree,
p1 5 runs):

| metric | base | p1 | verdict |
| --- | --- | --- | --- |
| worst long task | 102 ms | 107 ms | unchanged |
| worst animation frame | 129 ms | 113 ms | unchanged |
| frame p95 / worst | 73.0 / 163.2 ms | 73.4 / 158.7 ms | unchanged |
| frames over 50 ms (of ~150) | 18 | 17 | unchanged |
| scroll distance | 1 437 px | 1 437 px | same |

(The Phase 0 baseline table listed 86 ms / 11 frames over 50 ms; that was a 3-run sample. A fresh
4-run baseline on the same worktree reads 102 ms / 18 frames, which is the honest number to
compare against — the p1 numbers are not a regression.)

**Interactions — mobile, 4 Watch swipes** (4 runs each):

| metric | base | p1 | verdict |
| --- | --- | --- | --- |
| worst long task | 91 ms | 62 ms | better |
| worst animation frame | 220 ms | 108 ms | better |
| frame p95 / worst | 40.4 / 111.7 ms | 32.7 / 75 ms | better |
| frames over 50 ms | 6 | 3 | better |
| active cell after 4 swipes | `fx-12` | `fx-12` | same |

**Tap — mobile dock** (2 runs): Library 66 ms / 0 long tasks (unchanged). **Watch 710–783 ms / 2 long
tasks (was 351 ms)** — a cold tap on Watch now fetches the 155 K watch chunk first. That is the
real cost of this phase and it is Phase 3's job (chunk trimming, prefetching, and the parallel
loader already in place). It is reported here rather than hidden.

## 6. Tests

| suite | result |
| --- | --- |
| `npm run check` (ts-build check, lint-deps, lint-mobile) | **exit 0** |
| `npm run test:unit` | **367 / 367 pass** |
| `node --test tests/ui.test.mjs` | **24 / 31 pass** — the same 7 failures as before Phase 1 (6, 10, 15, 24, 26, 29, 30), none new |
| `sw-version` | `sw.js` bumped **v7 → v8** and the pin updated (`497c65aa2ef1`, body hash unchanged) so installed devices drop the old eager chain |

The manifest test's `known` list went from three Watch scripts to "no feature is eager any more"
— that is a strengthening, not a weakening: the invariant it protects (a feature must not be parsed
before its route opens) now holds for Watch too.

## 7. Not verified

* **Physical Android device.** Same caveat as Phase 0: Chromium in a sandbox, CPU/network emulated.
* The Watch tap latency (710 ms to content) is a sandbox number under 4× CPU + Fast-4G; on a real
  device the chunk fetch is network-bound and the parse is the bigger part. Phase 3 has to bring
  it back below the pre-Phase-1 figure.
* `file://` boot not profiled (the harness serves over http).
* The decode check from Phase 0 was not re-run in this phase (no watch code changed).