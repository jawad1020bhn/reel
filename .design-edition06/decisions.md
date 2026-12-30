# Edition 06 decisions
- D1 Browser evidence route: IMPECCABLE_BROWSER convention (repo-native). This
  sandbox: @sparticuz/chromium (npm) + NSS/NSPR built from Mozilla GitHub source
  into /tmp only; harness forwards EDITION06_LD_LIBRARY_PATH. Binary/libs never committed.
- D2 Fixture: harness-served synthetic 2,000-post library (seeded), /__fx media,
  repo clip.webm for videos. One fixture for every run, before and after.
- D3 Probe honesty: headless swiftshader rig without CPU throttling understates
  scroll cost and CLS. Phase 2 gate numbers come from CDP-throttled traces;
  baseline probe is rig-relative only.
- D4 Subagents: no subagent-spawn tool in this runtime; edition06-* roles run as
  labelled passes with named artifacts (never claimed as spawned agents).
- D5 Phase discipline: no phase starts until the previous gate's evidence exists.
- D6 (--hdr-offset): token arithmetic only (`calc(var(--hdr-h) + var(--inset-t))`, 0px ≥1024px). JS measuring deleted from layout.ts; every consumer already used the var. syncHeaderChrome now only re-seats pills.
- D7 (--bottom-nav-h): `calc(68px + var(--edge-b))` base, 0px ≥1024px, 60px short-landscape. Consumers audited: discover bottom padding (base rule), page padding shorthand, toast host, library bulk bar. Immersive override kept (:root:has(.app-immersive)).
- D8 Pill/search morphs: widths set instantly by JS (activation-time measurement only, never scroll path); morph is transform scaleX from previous rect (origin left). Search is fixed-width absolute field revealed by translate/scale+opacity — zero layout shift.
- D9 Touch targets: Edition 05 already had a scattered [data-touch] kit block (btn/btn-sm/btn-icon/chip/seg/input covered — §1.1.4 partially overstated for the kit). Genuine gaps fixed: menu-item, toast-x/action (already covered — verified by grep, duplicates merged), tile-more/coll-card-more (44px hit, ::before disc keeps visual), rail-act/recent-act, billboard-mute, lib-act height, filter select, palette-close, settings-nav-link, viewer-frame-arrow, unreachable btn-icon, src-chip, switch label.
- D10 Signal diet: measured pixel share was already ≤3% on every fixture screen (method: downscaled histogram near #c8f542; fixture hues caveat). Code sites 128→82: decorative demoted to neutral (stat ticks, section tick, pulse numerals, meta dots, src-chip icon, import washes, foot gradient, end-card icon, quote bars, tile-tag fill, chipnav/settings filled-active pills → panel-3). Semantic fixes: toast-error icon→--danger, toast-info→--info, row-error desc→--danger, unreachable border→--danger. Kept: primary fills, active states, progress, focus, brand marks.
- D11 Shadows: two-elevation only (--shadow-1/2; --shadow-3/card deleted, lean-mode defs pruned). 73 box-shadow lines collapsed; all drop-shadow (12) and text-shadow (8) removed — scrims/veils carry legibility (verified in p1 Watch/Discover shots). Lint now fails raw values.
- D12 Aliases deleted after migration (21 tokens): --accent*, --amber, --teal, --glass*, --bg-2/3/4 (→--panel/--panel-3/--panel-4 new), --screen/--card/--surface/--footer, --line-strong→--line-2, --shadow-3/card, --dur-slow→--dur-3. --dur-4/--dur-5 definitions restored (lint-mobile requires the scale; callers stay migrated). Added --mist (#94b2ff) for line-hue tints. All raw rgb() outside tokens tokenised to color-mix (44 warm lines → 0).
- D13 B-1 root cause: components.css header comment swallowed the entire .btn base rule (unterminated before `.btn {`) — every button rendered without base styles since Edition 05; hero "light" button blockified as flex item → icon stacked over label. Fixed by closing the comment. Buttons now render as designed (verified p1 shots).
- D14 Dedupes merged by hand (14 pairs across 8 sheets); generic prune rejected after Edition 05 incident — declaration-level care + screenshot verification instead. One mis-merge caught and corrected (.tile-info visibility).
- D15 Scroll geometry cached: masonry hostOffset measured once per layout() (was getBoundingClientRect per scroll frame); rail updateArrows/updateTicks read cached geoMax/geoPages/geoW refreshed on build chunks + resize — scroll handlers now read scrollLeft only. (tools/edition06-scrolltrace.mjs p2-before/after)
- D16 content-visibility REMOVED from .tile: measured intrinsic placeholder 180px vs real tile 119px (mobile) — every skipped tile was the wrong height and popped on render; Discover fling CLS 0.239 → 0.000 after removal + skeleton fix. Masonry DOM windowing (overscan 900, mounted 15→23 of 2000) is the skip mechanism. lint-mobile check + 2 unit tests inverted with rationale; lint-edition05 now bans .tile content-visibility (seeded proof).
- D17 Mount animations deleted: item-in from .rail-item and .masonry-item > * (recycled tiles animated on every mount). page-in 240→180ms, view-transition-group(page) 300→220ms (§1.14 double-cost; §3.6 instant feel).
- D18 Skeleton geometry measured per rail class × viewport (media box + in-flow info): std 144px desktop / 138px mobile(+touch info 44px), wide 184/174, rank mobile card 120×190. Was 141/128, 178/156, 108×170 — the mismatch was the CLS source.
- D19 First viewport: --hero-h 72dvh→66dvh; mobile bb card 58svh→54svh. Mobile bento section 683→646px; header+hero+picks+shelf head now fit 412×915 with a shelf peek (p2 shots).
- D20 touch-action: pan-x pan-y explicit on .rail-track/.recent-track (overscroll-behavior already contain on both + outlet).
- D21 Watch swipe settle: 10/10 ≤280ms before (max 227ms) and after (max 220ms) — gesture machinery needed no P2 change; Phase 4 owns chrome cost.
- D22 discover.css cleanup: 2 dead rules removed (.discover-foot, .foot-word-rest — defined, never in markup). Full discover rewrite continues in Phase 3 with the tile system.
