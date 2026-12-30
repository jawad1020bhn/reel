# Edition 05 "Obsidian Pulse" — final report (§9)

Branch `arena/7098af68-reel`, base `c81a977`. Eight commits:
- `ff23383` UI v5 phase 0: baseline, concepts, decisions, skill log and edition05 roles
- `b5b1156` UI v5 phase 1: Obsidian Pulse tokens, Geist-only fonts, obsidian+signal icons
- `9276941` UI v5 phase 2: core modules ambient/dock/palette-rank + manifest registration
- `4593add` UI v5 phase 3: shell rewrite - floating command dock, collapsible sidebar, command bar
- `77cc2d1`... (phase 4) Discover pulse+bento, Watch ambient field+capsule+theatre, Viewer chrome
- (phase 5) remaining screens restyled, palette ranker wiring, shell chrome updates
- (phase 6) paint lint in check, eager style ceiling 70K, Edition 05 tests
- (phase 7) design law rewritten to Obsidian Pulse (README §5, AGENTS.md), sw v10

## Identity delivered (§1.6)
- Palette replaced: obsidian `--void #05070a → --bg #090c11 → panel #12161f`, `--fg #f4f7fb`, signal `--signal #c8f542`, sparing `--pulse #7c5cff`. Warm ink/paper/crimson deleted; no v3 hex survives in styles/index/sw/manifest (lint-enforced).
- Type replaced: Bebas Neue deleted (file + preload); Geist 700/800 display −0.03em, Geist body, Geist Mono data-only; 12px functional floor; sentence case (uppercase grep in styles = 0).
- Navigation replaced: mobile floating pill dock (Watch centre-raised signal, hides on scroll-down via `core.display.dock` 24/140/6 hysteresis); desktop ≥1024px collapsible 240↔72px sidebar + command bar; Cmd+K/`/` palette scored by `core.query.paletteRank`.
- Screens: Discover pulse header + bento hero (unseen-first picks, ambient tint); Watch flat `--ambient` field (computed once, cached, no live blur day), segmented progress, right action capsule, up-next peek, desktop theatre; Library pill search + density/selection + ≥1200px multi-pane; Viewer filmstrip/zoom kept, chrome restyled; Collections/Creators mosaics (hero blur removed); Insights chart palette `#c8f542/#7c5cff/#4cc3ff/#3ddc97/#ffb547`; History/Import/Settings/Unreachable restyled (accent picker removed, stored pref inert); splash/lock/site-gate obsidian+signal; PWA icons regenerated (obsidian rounded square + signal bookmark, maskable safe-zone, monochrome glyph).

## Gates (raw evidence, final committed state)
```
$ npm run check   → exit 0
  ts-build: all 112 translated files are current
  lint-deps: 108 modules, 10 ports (ports 1, app 18, core 25, features 15, infra 15, shell 8, ui 26)
  lint-mobile: mobile contract guards pass
  lint-edition05: Obsidian Pulse paint law passes
$ npm run test:unit → # tests 378  # pass 378  # fail 0
```
Baseline was 367/367; +11 Edition 05 tests (`tests/edition05.test.mjs`: ambient, ranker, dock hysteresis, token law, lint pass + seeded-failure proof). Three existing tests updated consciously (ambient harness load, Edition 05 motion durations, header notch paid via `--hdr-h`).

## Budgets (§7.1, before → after)
- Eager scripts: 412.5K → ~415K (ceiling 420K, unchanged; three small modules added, ambient+rank ship lazy).
- Eager styles: 69.2K → ~68K (ceiling lowered 80K → 70K in `tests/manifest-split.test.mjs`, same-commit ratchet).
- Total CSS: 215,799 → 213,979 bytes (−0.8%; pulse/theatre additions offset editorial-merge savings — weakest metric, recorded plainly).
- Fonts shipped: Geist + Geist Mono only.

## Process honesty
- Skills: `.design-edition05/skill-invocation-log.md` carries an artifact path per fired skill; rows with no artifact claim a real no-op reason. No forbidden skill commands were run.
- Subagents: this runtime cannot spawn subagents; the eight `edition05-*` roles ran as labelled passes (D9), never claimed as spawned agents. Red-team critique: `.design-edition05/critiques/red-team.md`.
- **No browser evidence exists**: no Chromium in this sandbox (`IMPECCABLE_BROWSER` unset), so `test:ui`/`audit:ui`, screenshots at 412×915 / 1440×900, and all runtime perf targets (60fps, <16.7ms frames, CLS, palette <50ms) are UNVERIFIED here. No perf numbers beyond file-size budgets are claimed.
- One self-inflicted incident, repaired: a duplicate-declaration CSS prune hollowed keyframe/media blocks; a declaration-level audit against HEAD restored every lost rule, and `npm run check` + `test:unit` were re-run green afterwards (D11).

## Laws never broken (§0.2)
Vanilla JS + `XR.define`, plain CSS, no framework/bundler; `file://` and CSP untouched; TS compiled 1:1 via `tools/ts-build.mjs`; new modules registered in `src/manifest.ts`; layer rules pass (`lint-deps`); Watch/Viewer media `contain` + ambient (no crop); reduced-motion respected; ≥44×44 targets; no private data, `.audit/`, or browser binaries committed — synthetic fixtures only.
