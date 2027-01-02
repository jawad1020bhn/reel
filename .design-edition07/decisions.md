# Edition 07 — "Floating Chrome" (JS PWA overhaul, phase 1: foundation)

Identity law preserved verbatim (paint lint + edition05 test pin these hexes):
`--signal #c8f542`, `--void #05070a`, `--bg #090c11`, `--panel-2 #181e29`,
`--pulse #7c5cff`, `--fs-floor 12px`. Everything below evolves *around* them.
No backdrop-filter anywhere (paint law) — translucency is solid color-mix.

## Navigation model (the headline change)
- **Desktop ≥1024px:** the 240px labelled sidebar becomes a **floating icon rail**:
  detached capsule (76px wide, 14px inset from viewport edges, r-30, dock
  translucency, deep shadow). Brand mark only (wordmark is display:none — the
  link carries aria-label). Nav links icon-only 52px tiles; labels move to
  screen-reader-only text so accessible names survive. Active = signal-soft
  tile + signal icon (old left bar deleted). Search becomes a raised tile that
  opens its panel beside the rail. The collapse toggle and `.rail-collapsed`
  state are deleted — the rail is always slim.
- **Mobile/tablet <1024px:** the top bar dissolves into **floating chips**:
  brand becomes a pill chip, header icons become circular chrome chips, the
  `.hdr.is-solid` full-bar background is gone (chips carry their own ground).
  Header height contract unchanged (`calc(var(--hdr-h) + var(--inset-t))`).
- **Dock:** 68→64px, background `--dock-bg` (84% panel-2 solid mix, no blur),
  squircle r-xl corners (was full pill), sliding indicator becomes signal-soft
  tint (active dot removed as redundant), Watch disc grows to 60px with the
  signal-glow shadow. `bottom: var(--edge-b)` contract preserved.

## Tokens
- `--panel-3 #212a39 → #1e2635` (deeper step; also lifts fg-3/danger ratios).
- Radii generation up: xs 8→10, sm 10→12, md 14→16, lg 18→22, xl 24→28.
- Shadows become two-layer (contact + ambient): richer --shadow-1/--shadow-2;
  new --shadow-signal for the one loud action (Watch disc, primary hover).
- --rail-w 240→76; --rail-w-collapsed deleted with the collapse feature.
- --bottom-nav-h follows the 64px dock; --content-max 1520→1580;
  desktop --gutter 40→48; --hero-h grows (clamp 460/72dvh/800);
  --ease-spring bounce 1.4→1.56; new --fs-display clamp for hero/splash type.
- New grounds: --chrome-bg (86% panel), --dock-bg (84% panel-2).

## Components
Buttons gain the signal-glow hover + box-shadow transition; inputs step to
42px / r-md; segmented becomes a pill track on panel ground; chips move to
panel ground at 36px; menus/dialogs/sheets inherit the larger radii from
tokens; the previously unstyled source chip (.c-chip) becomes a proper chip
and enters the 44px touch contract.

## Phase 2 (next rounds)
Per-feature layout recomposition: Discover hero (uses --fs-display/--hero-h),
Watch chrome, Viewer, Library/tiles geometry, Insights, Settings rows.
