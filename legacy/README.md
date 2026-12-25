# legacy/ — the v1 vanilla app, frozen

Everything here is the previous implementation of **saves**: a no-build,
`file://`-capable app built from `XR.define` modules and plain CSS, with its own
tests and tools.

It is kept for two reasons:

1. **Reference.** The data shapes, ranking rules, availability calendar and the
   wording of error states were written here first; the React app in `src/` was
   rebuilt from them.
2. **Rollback.** If the glass rewrite needs to be undone, this folder plus the old
   `index.html` (see `git show 27a0984:index.html`) is a working app.

## What still works from here

| Path | Use |
|---|---|
| `tools/set-site-password.mjs` | writes the salted digest into `site.config.js` (the new app reads the same file) |
| `src/core/availability.ts` | the opening-hours calendar, **not ported** to v2 |
| `api/library.js` | the serverless GitHub commit flow for permanent deletion, **not wired** to v2 |
| `xextension/` (repository root) | the separate Chrome exporter, unchanged and still the way exports are produced |

## What does not run from here

The scripts in `legacy/tests` and `legacy/tools` resolve their modules at
`src/…` and `styles/…` relative to the repository root, which now hold the React
app. They are kept as documentation of v1's behaviour, not as an active gate. The
active gates are `npm test` at the repository root.

The old service worker (`sw.js`), web manifest and `index.html` are here too; the
v2 app is a static Vite bundle and does not register them.
