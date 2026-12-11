# Plan — unify the player parts (2026-12-11)

Follow-on to the full scan's "viewers" finding. Not a screen merge: shared parts.

## What shipped

1. **`ui.transport`** (`src/ui/transport.js`) — one builder for the playhead:
   play, buffer/fill track, native range with a 44px band, time codes, speed
   chip, optional mute, one seek per animation frame, release always lands the
   last position. Watch's `cell.js` and the Viewer's `renderControls` both mount
   it; the skin is a `kind` class. `.cell-progress*`, `.cell-seek`, `.cell-time`,
   `.cell-speed`, `.cell-play`, `.viewer-scrub*`, `.viewer-seek`, `.viewer-time`,
   `.viewer-ctrl-*` and `.speed-chip` are gone; one block in
   `styles/components.css` replaces both copies.
   After: Watch 44px drag band + menu speed chip, Viewer 44px band + cycling chip
   + mute — the same control, skinned.
2. **One `fit` preference** (`src/core/display/fit.js`) — `prefs.fit`
   (`auto|contain|cover`) drives both players. `normalize`, `cycle`, `resolve`
   (auto → contain; fill never crops reels-format portrait), `label`, `aspectOf`.
   The Viewer no longer reads the non-existent `viewerFit`, and pressing Fit in
   either screen writes the preference back, so it survives a reload and reaches
   the other screen. Settings > Playback changes both.
3. **`ui.imageWall`** — the `g` grid, lifted out of the Viewer.
   `ui.imageWallMath` (was `features.viewer.wall`) holds the windowing; the
   component owns the markup, the bounded 60-cell window, laziness and the pick.
   The Viewer mounts it over the stage; the Watch feed mounts the same grid over
   the root (`g`, or the player options menu on touch) and a pick jumps the feed.
4. **Zoom in Watch stills** — `ui.zoomGesture` (was the Viewer's private binder)
   now binds pinch / double-tap / pan / ⌘-wheel on a feed photo too;
   `ui.zoomMath` is the shared maths (was `features.viewer.zoom`). While a still
   is zoomed the feed's swipe and tap-to-skip stand down and the chrome fades, so
   inspecting a screenshot never flips the post. `+` / `−` / `0` work in the feed.
5. **`--watch-settle`** is declared in `styles/tokens.css` (300ms) and the swipe
   writes its measured duration inline; reduce-motion snaps instead of gliding.

## Verify

`npm run test:unit` — 207 tests, including `tests/transport.test.mjs`,
`tests/fit.test.mjs`, `tests/watch-stills.test.mjs` (the feed really gets the
shared zoom and the shared wall), the existing viewer wiring/zoom/wall tests.
`npm run check` — layer rules, mobile contract, manifest complete.
`tests/ui.test.mjs` selectors moved to the shared `.transport-*` classes (it
needs Chrome and is not runnable here).
