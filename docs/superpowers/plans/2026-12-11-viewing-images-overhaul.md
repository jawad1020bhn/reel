# Plan — "Viewing images" overhaul (Viewer, photo path)

**Date:** 2026-12-11 · **Scope:** `src/features/viewer/` + `styles/features/viewer.css`.
Video playback, Watch, Discover, Library untouched. No new runtime dependency,
stays vanilla JS / `XR.define`, works on `file://`.

## What the user asked for

A UI/UX overhaul of *viewing images*. Chosen from the brainstorm list:
**pinch-zoom + pan (C-5)** and **keyboard quick-look / better still browsing
(C-6)**. Delivered as one coherent change so the Viewer stops needing `fit`
toggling as its only spatial control.

## Tasks (each verifiable)

1. **`src/features/viewer/zoom.js`** — pure zoom/pan math (scale clamp, focal
   zoom around a point, pan clamping, double-tap timing, zoom climb 1→2.5→5→1).
   No DOM. Unit-tested.
2. **Wire it into `viewer/index.js`** — per-image gesture controller:
   - double-tap / double-click toggles the zoom climb; single tap still
     toggles fit only when not zoomed;
   - two-finger pinch scales around the pinch midpoint, releases snap back to 1;
   - one-finger pan while zoomed, clamped to the image, with rubber-band ends;
   - vertical feed swipe and horizontal album swipe are *disabled* while zoomed
     so panning never flips the post;
   - `+` `-` `0` keys, a zoom control in the rail (photos only), and a
     one-time dismissible hint on the first photo ("Pinch or double-tap to zoom").
3. **Album swipe + filmstrip** — horizontal swipe steps media when not zoomed;
   the thumbnail strip gets prev/next buttons, edge fades and keeps the active
   thumb in view (it currently overflows silently).
4. **Wall (`src/features/viewer/wall.js`)** — `g` (and a rail button) opens a
   grid of the current list, virtual-windowed around the current post; click a
   cell to jump. Pure window math is unit-tested; the grid reuses `media.lazy`.
5. **Save image** — `d` / More menu entry downloads the current still through
   the existing `platform.download`.
6. **Accessibility** — `aria-label`s on every new control, the hint is
   `role="status"`, zoom state is announced via `aria-pressed` on the rail
   button, and all motion is behind `[data-motion="reduce"]`.
7. **Guards** — new tests in `package.json` `test:unit`; `npm run check`
   (lint-deps manifest rule + mobile contract guards) stays green.

## Verification

- `npm run test:unit` (new `viewer-zoom.test.mjs`, `viewer-wall.test.mjs`).
- `npm run check`.
- No browser here: gesture behaviour is unit-tested on the math and the DOM
  wiring is reviewed against the existing touch handlers; a rendered pass is
  still required on a phone (recorded in the summary).
