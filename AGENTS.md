# Agent guide — XReels / `saves` v2

Read `README.md` first; it is the whole documentation (stack, data, routes, design
law, tests, known edges). Then read the module you are about to change.

## The shape of the app

- **React 19 + Vite + Tailwind CSS v4.** `src/main.tsx` mounts `App` inside a
  root `ErrorBoundary` and hands the boot splash over; `App` is gate → router →
  store → shell. Anything that must happen even when the passcode keeps the app
  closed belongs in `main.tsx`/`App`, not in a screen.
- **Screens are files in `src/screens/`**, one per route, registered in
  `src/router.tsx` (`SCREENS`) and rendered by the `switch` in `src/App.tsx`.
  Adding a screen means touching both, plus `DESTINATIONS` in
  `src/components/ui.tsx` if it belongs in the nav.
- **State is one reducer** in `src/store.tsx` (`prefs`, `stars`, `collections`,
  `history`, `unreachable`, `seen`) persisted to `localStorage` under
  `saves.v2.state`. Add a field = add it to `State`, `initialState`, the reducer and
  the hydrate sanitiser. Bump `version` if an old record would break a new shape.
- **Data is read, never bundled**: `loadShippedLibrary` in `src/data/catalog.ts`
  probes `data/x-posts*.json` and `data/r-posts.json`; adapters in
  `src/data/adapters.ts` produce `Post`. A new export format = one new branch in
  `parseExport` and a test in `tests/data.test.ts`. The reading happens in
  `catalog.worker.ts` (with an inline fallback), the result is cached in
  IndexedDB (`cache.ts`) under vite's `__DATA_VERSION__`, and the main window is
  delivered on its own so the first screen paints early. Keep that order.
- **The kit in `src/components/liquid-glass/` is vendored verbatim.** Never edit it.
  See its `VENDORED.md`. Use its props; if a component is missing, add a thin wrapper
  in `src/components/`, not a fork.

## Rules that keep the UI honest

- **Media is never cropped.** Use `Poster` / `VideoPlayer` from
  `src/components/Media.tsx`; they letterbox on a blurred copy.
- **Glass is for interactions, not for every box.** A grid of tiles uses `.glass`
  (CSS) or nothing; kit components (WebGL) belong on chrome and deliberate actions.
  A screen with fifty canvases is a bug, not a look.
- **One press state.** Colour and opacity only; no `:active` scale.
- **Reduced motion is honoured twice**: `prefers-reduced-motion` in CSS and the
  `Reduce motion` preference written to `<html data-motion>`.
- **Icon-only controls carry `aria-label`**; touch targets ≥ 40 px; functional text
  ≥ 11 px.
- **Palette tokens, not hex**, in app code (`text-ink`, `bg-cinema-2`,
  `border-accent/60`). Hex is allowed only inside the kit's own files and the
  aurora/ambience gradient.
- **Chrome is CSS, interactions are glass.** The dock, header, menu, toasts,
  loading/error panels and the passcode card are `.glass`; the kit is for what the
  visitor touches and then dismisses. Nothing in the boot chunk may import
  `@/components/liquid-glass` — that pulls the WebGL engine into the first screen
  (the `Main sections` dock assertion in `tests/app.test.tsx` is the guard for the
  dock; keep the engine out of `App.tsx`, `Gate.tsx`, `Header.tsx`, `Watch.tsx` and
  `panels.tsx`).
- **The cinema is a reel, not a page.** `#/watch` shows media and four actions,
  nothing else: no caption, no counts, no previous/next buttons, no full-screen
  overlay (a tap hushes the video, a swipe moves on). Anything that reads as a
  card or a paragraph belongs in Library, not over the artwork.
- **Screens are chunks.** They are `React.lazy` in `App.tsx`; the palette is its own
  chunk, warmed on idle. A new screen = a lazy import there.
- **Small devices get the flat material.** `src/lib/perf.ts` writes
  `<html data-perf="low">` from memory/cores/Save-Data before the first paint, and
  `styles.css` drops `backdrop-filter`, the grain and `[data-backdrop]` copies. Test
  both modes when touching the material.
- **Thumbnails are asked for, not scaled.** Any poster in a grid or rail goes through
  `smallImage()` so X's CDN serves a small rendition; only the cinema uses the full
  one.
- **The splash belongs to the boot.** `src/shell/splash.ts` fades `#boot-splash`
  from `main.tsx` and from `App`; it must never be a screen's job — the gate can
  hold every screen back, and a splash left in front of the passcode form looks
  exactly like a hung deployment. `index.html` also carries a 12 s failsafe and
  `pointer-events: none`, so the splash can never block a click.
- **An unreadable library is a state, not a spinner.** `loadCatalog` aborts a
  stalled request and names the missing file; `App` renders `LibraryUnreadable`
  with a retry instead of an empty cinema.
- **Destructive actions are deliberate**: `GlassSlideToConfirm`, or a `GlassDialog`
  with the destructive choice last. Never a bare one-click delete.

## Verify

```bash
npm run typecheck   # strict TS, app + vendored kit
npm run test:data   # adapters + merge against the real export
npm run test:app    # jsdom: the gate opens, every screen mounts, palette opens, a switch reaches <html>
npm run build       # production bundle + static copy of data/, vendor/, assets/
```

The gates to judge by exit code are `npm test` and `npm run build`.

## Environment notes

- The sandbox this was rebuilt in has **no browser and no WebGL**, so the glass is
  verified by type-checking, the build and jsdom only. If you change a screen, say
  what you could not see.
- `data/` (13 MB) is user content: keep it out of code changes and out of the
  bundle. The Vite plugin serves it in dev and copies it into `dist/` on build.
- UI SDK is a beta pinned to one exact version together with the kit. Bump both at
  once, or neither.
