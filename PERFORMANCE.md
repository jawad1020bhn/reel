# Performance follow-up — 2026-11-26

This pass preserves the vanilla runtime, file:// support, CSP, visual design,
and existing Library state restoration. No runtime dependency or bundle was added.

## What changed

### Less competing network and decoder work

- Source attachment no longer unconditionally starts a whole-file download
  alongside native streaming. After playback progresses, the existing warm-ahead
  policy can still cache a short clip for later seeking/replay.
- Fresh off-screen Watch cells warm neighbours through the shared queue; they
  no longer also attach native metadata sources (or start HLS setup) before activation.
- Reddit side-track elements use `preload="none"` and receive their audio source on
  first play, rather than downloading tracks for every off-screen cell.
- All speculative paths (`warm`, `prefetch`, `warmAhead`) now share a strict
  two-request scheduler. Previously direct `warm` and `warmAhead` bypassed the
  queue's concurrency limit. Duplicate callers share one job/promise.
- Changing the Watch window cancels queued/in-flight jobs that are no longer
  relevant. Leaving Watch or hiding it cancels its speculative work without
  evicting already-warm clips. Disabling preloading prunes pending work too.
- Neighbour warm-ups use bitrate × duration estimates to refuse obviously oversized
  downloads. Local-media configurations and HLS-first media do not speculatively
  fetch an unrelated remote MP4. Native playback/fallback remains available.
- Save-Data, offline, reported 2G/3G, and hidden-page guards remain conservative.
  The existing 64MiB cache and 14MiB per-entry limits are unchanged.

### Playback lifecycle

- Pause is immediate, not deferred until an outstanding play promise resolves.
- Play attempts carry an intent sequence. An engine/HLS readiness promise from
  before a swipe cannot start an obsolete clip; an old pause cannot stop a newly
  reactivated clip. Repeated play calls join a pending attempt.
- Late autoplay failures cannot change global mute state or retry a stale clip.
  Pending resume-metadata listeners are removed on destruction.

### Exact small-result selection

Sorted queries with a small positive integer limit use a stable max-heap top-K
selection. Full sorting remains the fallback for larger limits and unsorted
queries, so ordering and smart diversity are unchanged.

---

# Boot budget — 2026-12-11

Everything above is work the app does *after* it is on screen. This pass is about
how long it takes to get there, which nobody had measured: `diag.timingSummary()`
only understood marks named `<thing>:start`/`<thing>:end`, while every mark the app
emits is `<phase>:<event>`, so it had returned an empty array on every boot it had
ever run. `diag.bootBudget()` now pairs the real boot sequence and `?diag=1` shows
it as a table. Use that before optimising anything else here.

## The rule this file exists to state

**A screen pays only for itself.** `?view=watch` was parsing Library (28.7K),
Discover (18.3K) and Import (11.5K) — plus 43K of their CSS — to paint a feed it
had already started drawing. The fix is not a bundler; it is the manifest already
having two lists.

| | before | after |
|---|---|---|
| eager scripts | 96 files / 638K | 93 / 579K |
| eager CSS | 11 files / 156K | 6 / 122K |
| PNG icons | 381K | 155K (WebP set: 13K) |

Watch stays eager on purpose. It is the default landing screen, so making it lazy
would add a round-trip to the most common launch in exchange for a smaller number
in a file.

## Moving a feature to `lazyFeatures`

Three things must be true, and two of them are enforced by tests now:

1. **Its entry points must not assume it is listening.** A lazy feature has not
   subscribed to anything. `app.lazyIntent.open(id, event, payload)` loads the
   feature and *then* emits, and coalesces concurrent requests. Emitting directly
   at a lazy feature is a keystroke that goes nowhere and throws nothing —
   `tests/lazy-intent.test.mjs` exists for that silence.
2. **Every path must exist and be listed exactly once.** A file in both the eager
   list and a `lazyFeatures` entry downloads twice and the split does nothing; a
   path that no longer exists is a 404 nobody sees. `tests/manifest-split.test.mjs`
   checks both, plus the size ceiling.
3. **Deep links need a skeleton.** The outlet used to show one only when there was
   existing content to keep on screen; a cold `?view=library` had nothing, so it
   showed blank until the script landed. It now shows one immediately in that case.

## What is cached, and when

`sw.js` precaches the shell on install (`PRECACHE`), so "works offline" is a fact
rather than a hope; before, the shell was warmed on idle and an app whose warm pass
had not finished had holes that were blank screens with no error. Navigation preload
is on, so the request for a document races the worker instead of queueing behind its
boot. Both lists are checked against the filesystem by `tests/sw-version.test.mjs`,
which also pins a content hash of the handler to `VERSION` — editing the worker
without a bump means every installed copy silently keeps serving the old shell, which
has cost this project three rounds already.

## Paint budget

`content-visibility: auto` is now on all three unbounded lists — History (a row per
visit), Creators, Collections — not just the tile wall. The property is only safe
with an accurate `contain-intrinsic-size` beside it, or the scrollbar jumps, so
`tests/paint-budget.test.mjs` fails a rule that uses one without the other.

**Deliberately not changed:** the Watch feed keeps `will-change: transform` on every
cell. It is five full-screen cells with `translate3d` transforms, and the inactive
ones are already `visibility: hidden` so their contents are not painted. The
per-layer memory is real, but removing it would cost the one interaction that has to
stay smooth, for a saving that does not exist here.

## Left on the table

- **No minification.** 579K of source is served as written. A build step that only
  concatenates and minifies the manifest lists would cut it to roughly a third
  without changing a line of runtime code, but it breaks the file:// guarantee and
  is a decision for the project, not a refactor.
- **`ui/charts.js` (7.3K) is eager** for a module only Insights and History use.
  Moving it needs the lazy feature's `scripts` order to carry a shared module.
