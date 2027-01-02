# saves — Edition 08 "Prism"

The Blood/WebAssembly build's design system, rebuilt from scratch. Edition 07
("Obsidian Pulse," a refinement of the JS PWA's Edition 05/06) is replaced —
not restyled. The JS PWA at the repo root keeps its own editions and is
untouched by this document.

## Idea

**The media is the light source.** Every post carries a dominant ambient hue
(`ranking.ambient_hex`). Edition 08 lets that hue wash the surfaces around the
artwork — hero stage, Watch frame, palette's top hit, selected tiles, month
bars — so the library glows with its own saved colors. Chrome stays a deep
neutral void; content supplies the chroma. Brand signal lime is reserved for
actions and active states, never decoration.

## Tokens (`ui/theme.blood`)

- **Surfaces (dark):** void `#04060a` → bg `#070a10` → bg1 `#0b0f16` → panel
  `#10151f` → raised `#151c28` → hover `#1c2534` → elevated `#232f42`.
  Light ramp mirrors with paper surfaces and deep ink.
- **Ink:** fg `#f5f8fc` / fg1 `#d7dee9` / fg2 `#aab6c8` / fg3 `#75839c`
  (meta only). Body text ≥ 4.5:1, large/meta ≥ 3:1 — ambient hues are never
  used for text.
- **Lines:** hairlines `rgb(150 180 255 / .09)`, borders `/.16`.
- **Signal:** `#c8f542` (strong `#dcff6a`, ink `#131a05`), used sparingly —
  primary actions, active nav, focus, live indicators. **Pulse** `#7c5cff`
  stays a secondary accent (disc tones, info).
- **Ambient:** `wash(hex, light)` at .18/.12 alpha for wells, `ambient_line`
  at .5 for borders/rings, solid hex for bars/dots.

## Geometry & type

- **Squircle everywhere** (`CornerShape.Squircle`): radii 10 / 14 / 20 / 24 /
  28, capsules for pills/dock, circles only for status dots. Avatars are
  squircle discs, not circles.
- **Kinetic type:** tracked display (−0.03em) at 26–40pt for greetings and
  hero names; huge tabular numerals (26pt) for stats; micro mono caps
  (+0.06em tracking) only for data labels. One voice (Geist faces):
  BOLD display, SEMIBOLD headings, REGULAR body (1.45 line height), TABULAR
  MONO for numbers/dates/metrics.

## Elevation law (unchanged craft floor)

Border **xor** shadow — never both. Shadows are offset + blurred
(`shadow_dy > 0`, `shadow_blur ≈ 2×dy`). Floating layers (dock, transport,
palette) shadow without border; cards border without shadow. Every control
paints hover / pressed / focus states; primary targets ≥ 44px touch height.

## Motion — key moments only

Controls are **instant** (`.Snap`): no lag on anything tapped 100× a day.
Springs are spent where the eye already is:

| Moment | Treatment |
|---|---|
| Screen entry | fade + rise 12pt, `motion.GLIDE` |
| Hero / stage mount | fade + rise 16pt, `motion.GLIDE` |
| Palette open | drop-in −14pt, `motion.MORPH`, fading exit |
| Grid tiles | fade + rise 8pt, `motion.SETTLE` |
| Month bars | width springs, `motion.REFLOW` (`v.spring`) |
| Info panel | fade + rise 10pt, `motion.SETTLE` |

The **Reduced motion** preference (Settings → Appearance) collapses all of
this to `.Snap` with no fades. Springs use the framework's Token presets
(`motion.GLIDE.enter` etc.) via `Style.transition = .Curve(token.enter)`,
`fade_enter`/`enter_dy` for entrances.

## Screens

- **Discover** — kinetic greeting over a mono stats line; floating stat bar
  with huge numerals; full-width chroma hero (artwork well washed in the
  post's ambient, copy below/beside); ranked rails.
- **Watch** — theater stage in an ambient frame, floating capsule transport,
  oversized tabular position readout, spring-fading info panel.
- **Library** — large search field, chip rows, chroma-ringed selected tiles.
- **Palette** — floating card, top hit ringed in its own ambient color.
- **Insights** — giant numerals, spring-driven month bars.
- Collections / Creators / History / Import / Settings / Unreachable keep
  their Edition 07 information architecture on the new tokens.

## Edition 09 — Floating Chrome (parity with the JS PWA overhaul)

The JS shell's Edition 07 model carried into Blood: chrome floats, content
owns the edges.
- Radii generation up: R_XS 10→12, R_SM 14→16, R_MD 20→24, R_LG 24→28,
  R_XL 28→32 (squircle everywhere; tiles and cards inherit).
- Ramp deepens one step: hover #1c2534→#1a2231, elevated #232f42→#202b3e
  (fg3 on elevated improves 4.68→4.93).
- Floating layers (dock, palette card, transport) sit on dock_bg_color —
  the elevated hue at 84% alpha — with the deeper float shadow
  (blur 24→32, dy 10→14). Elevation law unchanged: shadow OR border.
- Dock bar: capsule → squircle (r24) on the translucent ground.
- Primary buttons and the Watch transport primary gain a quiet lift shadow;
  the transport floats hardest.
- Top bar: the solid bar ground and hairline divisor are gone; the brand
  becomes a floating pill chip (panel ground, border, capsule), matching
  the JS floating header chips. Msg contract and portal routing unchanged.

## Refusals (craft floor, still in force)

No gradient text, no glass/blur panels, no emoji icons (a rotated square is
a diamond, ★ is out), no costume mono, no eyebrow kickers as decoration, no
double-declared elevation, ambient color never carries text contrast.
