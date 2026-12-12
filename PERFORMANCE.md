# Performance follow-up — 2026-11-26

### Leaving the feed (the dismiss gesture)

A downward pull on the first post used to end in the same place as every other downward
pull: an edge bounce, because `release()` correctly refuses to step to a post that does not
exist. That left the most universal gesture on a phone — pull down to get out — unimplemented
on the one surface where a user most wants it.

`gesture.dismiss(dy, velocity, height, atStart)` is the whole decision, and it is pure, so it
is tested without a DOM: at the top of the feed only, downward only, a pull past
`min(120px, 18% of the viewport)` or a confident flick (≥44px at >0.55px/ms). It reuses
`offset()`'s existing rubber band, which already made an impossible pull feel heavy, so the
gesture telegraphs itself before the release.

On release the deck gets `.watch.is-leaving` — a 240ms transform of the surface itself, not a
route animation — and then calls the same `nav.back("discover")` the Back button calls. Cost
is one class and one timeout; reduce-motion skips the travel and fades.

Two bugs avoided rather than created: the `leaving` latch is cleared in `unmount()` (the
teardown outruns the animation's timers, and a stale flag would make the next visit
undismissable), and `S.leaving` is reset in `mount()` for the same reason.

### Paying for first paint by moving, not raising

The dismiss gesture and the viewer's haptics took the eager chain 0.4K past its ceiling.

The ceiling was **not** raised. `ui.rail` (8.4K) is required only by the lazy Discover
feature, so it moved into Discover's bundle; eager fell back under the same 604K budget.
That is the rule the budget is meant to enforce: an addition to first paint is paid for by
moving something out. `tests/manifest-split.test.mjs` records both the move and the
reasoning next to the constant.

This pass preserves the vanilla runtime, file:// support, CSP, visual design,
and existing Library state restoration. No runtime dependency or bundle was added.

### Only what moves gets a layer

`.cell` carried `will-change: transform` on every mounted cell, for the whole session. The
feed mounts three, so a phone held three full-screen texture layers — and two of them were
`visibility: hidden`, contributing nothing but memory the decoder wanted.

The promise now follows the transform: `.cell.is-active` (the one being animated), plus
every cell while `.watch-track.is-dragging` is set, because a drag moves the track's children
rather than one cell. Reduced motion drops it entirely. Nothing about the animation changed;
this is the same slide with a third of the surfaces reserved.

The freeze-frame poster got the same treatment from the other side. `img.cell-frame-poster`
had no decode hint at all, so a neighbour's 900px poster could decode on the main thread at
the worst possible moment — mid-swipe. It is now `decoding="async"` with
`fetchpriority="low"`, and `activate()` raises the one under the active clip to `high`.
`loading="lazy"` is deliberately *not* used: the window keeps a post ahead warm on purpose,
and a lazy poster would defer exactly until the swipe reveals it, which is a black frame.

### Paying for first paint by moving, not raising

The ceiling was not the only answer to a 0.4K overshoot. After `ui.rail`, the same audit
found `ui.masonry` (8.1K), `ui.tiles` (2.9K) and `ui.pullToShuffle` (2.2K) still eager,
although their only consumers are Discover, Library, Creators and Collections — all four
lazy. Moving them into those bundles took the eager chain from 596K to **583K** against an
unchanged 604K budget. `tests/mobile-perf.test.mjs` now fails if any of the three returns to
the eager list, and checks that each lazy consumer still declares what it uses.

### A note on a cleanup that was almost wrong

An automated pass reported thirteen "dead" classes in `components.css`. Grepping the source
showed ten of them were composed at runtime: `"btn-" + kind` in Discover (`btn-light`,
`btn-glass`), `"toast-" + kind` in `ui/toast.js`, `"dialog-" + size` in `ui/dialog.js`, and
`"rail-" + opts.size` in `ui/rail.js`. Deleting them would have broken Discover's spotlight
buttons, every toast colour, and every dialog size — silently, since nothing names the class
in source. Only `segmented-sm` was genuinely unreachable (no caller ever passes
`size: "sm"` to a segmented control) and only 125 bytes went. The general lesson is recorded
here because it will come up again: **a class name that appears nowhere in `src` is evidence
of a string, not of dead code.**

### Unreachable: a filter, not a deletion

The error this answers is "couldn't load this video. the source may be unreachable" — the
post is still in the library, and the feed keeps dealing it.

The important decision is what "exclude" means. It is **derived, never stored**: a post is
out of the feeds exactly while the user's switch is on AND the last scan called its media
unreachable. Nothing is deleted, so a star, a collection or a watched position cannot be lost
to a filter, and a post whose media comes back returns on the next query with nothing undone.
Posts the scan never looked at (imported after the last scan, or text-only) are never
excluded: absence of evidence is not evidence, and a post vanishing on its own looks like
data loss.

The old Settings checker was removed rather than kept beside the new one. It probed each
post's **thumbnail** only, so it called every clip "fine" whose poster was still cached — and
its "Hide all unavailable" button would then hide a working clip because one image 404'd.
The scan now probes the media the player actually needs, and does it per kind: an `Image()`
for stills, a `HTMLVideoElement` at `preload="metadata"` for clips. A timeout is recorded as
*no answer*, never as dead, because marking a slow post unreachable on a bad connection is
the one failure that looks like the app losing posts.

Cost: the policy and scanner are eager (the feed's filter runs inside every query), the page
is lazy. `app.health` (5.9K) went away with its button, so first paint is 600.8K against the
same 604K ceiling.

## What changed

### Swipe physics (the feel gap)

Three details made the feed read as "web" next to a native one, and none of them was the
animation vocabulary:

- The settle was `remaining / velocity` with a 180ms floor. After a flick `remaining` is
  almost the whole viewport, so **the harder you threw, the longer it took** — the opposite
  of every native feed. It is now momentum-led: 340ms coasting, 110ms for a throw, bounded
  by a distance term so a nudge from the edge is quicker than a full travel.
- A landing now pulses 8ms on devices with a vibration motor. Confirmation you can feel is
  most of what separates an app from a page, and it fires only on a committed move — not on
  an edge bounce, not on a cancelled drag.
- Save moved into the rail with a state you can see (filled icon, accent colour,
  `aria-pressed`), instead of living only in a `⋯` menu behind a toast that disappears.

### A shared-element Viewer

Tapping a photo used to fade a new overlay in over a fresh DOM, which reads as a page
appearing. Now the tapped tile and the viewer's picture box carry the same
`view-transition-name`, so the browser interpolates one rectangle into the other and the
pixels actually travel. `ui.viewerTransition` owns only that naming protocol — the tile and
the viewer may not import each other, so neither can own it.

Three guards worth keeping: the viewer pre-paints opaque when a morph is going to run (a
snapshot of an `opacity: 0` stage would arrive as a blank rectangle); every enter is paired
with a release that clears both names (`view-transition-name` promotes an element to its own
snapshot, so a stale name on a recycled tile is a latent layout bug); and `run()` always
returns a promise, never throws synchronously, so a failed mount reaches the caller's
`catch` instead of becoming an unhandled rejection.

### A pool of warm decoders (the reels gap)

Swiping used to *create and destroy* a `<video>` per cell. Every swipe therefore paid, in
order: element allocation, source attach, codec negotiation, decoder init, first frame,
then play. That is the difference that reads as "far behind" next to a native feed.

`ui.videoPool` keeps 3 decoders on a coarse-pointer device and 5 on a fine-pointer one:

- An element handed back with `pool.keep(mediaId, el)` keeps its source, its decoder and
  its buffered ranges. It is parked in `#video-pool` (in the document, so it is never
  collected and iOS/iPadOS still decodes it; invisible and inert) rather than destroyed.
- `pool.take(mediaId)` returns it warm on the way back in. Reuse is keyed by media id:
  serving another clip's element would be worse than a cold start.
- Eviction is LRU and calls `removeAttribute("src")` + `load()`, which is what actually
  releases the decoder and its bytes. A pool that forgets without clearing is a leak.
- `playback.poolDetach()` unbinds every listener *without* `engine.detach()`.
  `engine.reuse(el)` then adopts the live record, because `engine.attach()` begins with
  `detach()` — calling attach on a pooled element would destroy the decoder the pool just
  saved. That one line is the difference between the pool working and doing nothing.

### Prediction, so the animation never waits on the decoder

`prepare()` is now aimed by the gesture rather than only by the window:

- On drag, the direction the finger is already moving picks the destination, and that cell
  is prepared while the finger is still down. `release()` decides the same thing on lift-off;
  this just starts it earlier. The prediction is cheap to be wrong about — preparing an
  already-warm element is a no-op, and nothing plays.
- After a swipe, only the cell *ahead* is prepared. The cell being left is animating out and
  already has its bytes retained by `warmWindow()`, so attaching it would spend a decoder on
  a surface nobody is looking at.
- A prepared neighbour raises its own `preload` to `auto` (the only way to reach
  `readyState 2`, which is a presentable frame rather than metadata) and drops back to
  `metadata` when it leaves the window.

The ordering this protects is the one that matters for perceived speed: a warm frame first,
an animation second. Easing cannot hide a decoder that starts cold, so every transition in
the feed now runs over a surface that is already showing pixels.

### Composited progress

Every progress bar that updates during playback (the shared transport, the tile takeover bar,
the next-up countdown, the settings health check) is now a full-width element revealed with
`transform: scaleX()`. They previously animated or wrote `width`, which is a layout pass on
the main thread on every tick — i.e. exactly while a video is decoding and the compositor
should be free. `width` remains for one-off measured placement (masonry, the nav pill), where
it is written once per layout instead of once per frame.

`preload="none"` on a fresh element is still right (it is not yet the neighbour); the
neighbour path attaches explicitly in `prepare()`.

### Less competing network and decoder work

- Source attachment no longer unconditionally starts a whole-file download
  alongside native streaming. After playback progresses, the existing warm-ahead
  policy can still cache a short clip for later seeking/replay.
- Off-screen Watch cells warm neighbours through the shared queue **and** attach the
  immediate neighbour's source, then stop at `readyState >= 2` while paused. This
  deliberately reverses the earlier rule (which fetched bytes but attached nothing):
  fetching alone still left codec negotiation, decoder init and the first frame on the
  far side of the swipe, which was the visible gap against native reels. The decoder is
  now warm *before* the gesture, so the swipe itself is a compositor move. Only the
  immediate neighbour does this, only for plain video, and never while it is playing —
  so the competing-work cost stays bounded to one element, not the whole window.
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

- **No minification.** ~583K of source is served as written. A build step that only
  concatenates and minifies would cut it to roughly a third without changing a line of
  runtime code, but it breaks the file:// guarantee and is a decision for the project, not
  a refactor.
- **The quiet half of the layer budget is now handled** (see "Only what moves gets a
  layer"), and `ui.charts.js` was already moved into the Insights/History bundles.
- **What is left is small.** `src/lazy`-adjacent modules reachable only through a lazy
  feature are gone from the eager list; the remaining eager files are either boot
  (kernel, shell, catalog, storage) or Watch itself. Further gains need a build step or a
  feature split, not a manifest edit.
