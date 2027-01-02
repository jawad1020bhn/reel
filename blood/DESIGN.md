# saves — Blood build design system (Edition 07)

The Blood/Wasm rebuild's visual system, evolved from the JS app's pinned
**Obsidian Pulse** identity (Edition 05/06, see repo `README.md` §1,
`styles/tokens.css`, `.design-edition06/decisions.md`). Tokens live in
`blood/ui/theme.blood`; components in `blood/ui/widgets.blood`; screens in
`blood/features/`. Mode: *Operate* — precision and restraint, media first.

## Tokens

- **Surfaces** (dark): void `#05070a` → bg `#090c11` → bg1 recessed `#0d1117` →
  panel `#12161f` → raised `#181e29` → panel3 `#212a39` → panel4 `#2c3648`.
  Light theme mirrors the ramp (white raised on `#eef0f3`).
- **Ink**: fg `#f4f7fb`, fg1 at 88%, fg2 `#a7b3c4`, fg3 `#6e7c90`.
- **Lines**: mist `#94b2ff` at 10% (hairline) / 18% (border).
- **Signal** `#c8f542` is the only accent: play, primary action, active nav,
  progress, focus, selected. Kept rare (≤3% of any screen, Edition 06 D10).
  Rare secondary: pulse `#7c5cff`. Semantics: danger `#ff5468`,
  warning `#ffb547`, success `#3ddc97`, info `#4cc3ff`.
- **Radii**: xs 8 · sm 10 · md 14 · lg 18 · xl 24; capsules for pills/dock.
- **Type** (host faces): display bold w/ -0.03em tracking, titles semibold,
  body regular w/ 1.45 pitch, tabular mono for data only (counts, dates,
  durations). Floor 11px (mono labels), body 13–14px.

## Depth law (one declaration per layer)

- Cards/rows: **border only** (1px line), raised fill, hover lifts to panel3.
- Floating layers only (dock, palette card, Watch transport): **soft shadow
  only** (`shadow_blur 20–22`, dy 8), no border.
- Fields/search: recessed bg1 + border; signal caret.
- Artwork wells: flat ambient tint computed from the post (never live blur
  over media — Edition 05 law) clipped to the card radius. Media is never
  cropped by Blood; the browser host fits `<img>`/`<video>` (`object-fit:
  contain` in `web/index.html`).

## Controls & states

Every control paints **hover / pressed / keyboard-focus** via `Style`
`hover_*` / `pressed_*` fields; focus ring = signal `pressed_border`.
Buttons: primary (solid signal, ink text), secondary (raised), ghost
(clear), danger (soft wash), toggle pills (on = signal wash + signal ink),
filter pills (active = solid signal), nav pills, footer links. Touch
targets ≈40–44px. `prefers-reduced-motion` intent carries over as the
`motion` pref: the Blood UI declares no decorative animation (Edition 06
deleted mount animations; keyboard flows never animate).

## Components (`widgets.blood`)

`top_bar` (brand disc + route, status pill, save count, search + `/` kbd) ·
`dock` (floating capsule; compact two-row form under 640px; shortcut hints
≥900px) · `chips` (KIND/STATE/SORT labelled rows, human labels) ·
`section_header` · `empty_state` (signal disc, title, detail) ·
`avatar_disc` (initials, deterministic tone by hash) · `badge` /
`kind_badge` · `kbd_chip` · `divider` · `stat_block` · `portal` (surface
slot) · `tile` / `grid_tile` (artwork, creator strip, caption, kind +
duration + likes meta, star, selected ring) · `rail`.

## Screens

- **Discover**: display greeting + recessed stat strip → bento hero
  (responsive: column <860px) → ranked rails.
- **Watch**: header (disc, name, kind badge, position) → theater stage
  (viewport-scaled 300–520pt) → progress → floating transport bar with
  toggle states → media pills → details panel → actions + shortcut hints.
  Keys: `j/k`/arrows, space, `l`, `z`, `i`.
- **Viewer**: floating-chrome header, large stage (≤580pt), pill picker,
  caption card; ←/→ switch media, Esc closes.
- **Palette**: scrim + floating card, highlighted top result, avatar rows,
  Enter opens top hit, Esc closes (keyboard-first, no open animation).
- **Library**: recessed search, labelled filter rows, result bar w/ active
  collection badge, signal selection bar, responsive `v.grid` (2/3/4 cols,
  5 compact) via `grid_tile`.
- **Collections**: create card; shelf rows with discs, active signal ring.
- **Creators**: leaderboard — rank (top 3 signal), disc, stats, `View posts`.
- **Insights**: LIBRARY / WATCHING stat cards + watches-by-month bar chart
  (signal bars sized to real counts).
- **History**: date-led rows, dwell, danger clear action, empty state.
- **Import**: floating card, honest file list + load status dot (no fake
  drag-and-drop claim — the host fetches `data/` files).
- **Settings**: APPEARANCE / PLAYBACK / LIBRARY groups with descriptions and
  toggle pills; short/long boundary segmented control.
- **Unreachable**: danger-wash rows, `Allow` restore, never-delete copy.

## Responsive rules

`View.width()/height()` drive: dock form, top-bar density, hero stacking,
stage heights, Library column count, Insights card stacking, hint visibility.
No layout reads happen outside draw (Edition 06 D15).

## Status

Written against the Blood `dev` tree API and statically audited (every
`ui.*`/`std.*`/`View.*` call resolves in `/tmp/blood-ref` lineage;
`stats.unseen` latent bug fixed). **Not yet compiled** — see
`blood/web/README.md` for the build recipe and the pending first
`blood check/build`.
