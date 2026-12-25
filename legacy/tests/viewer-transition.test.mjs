/* ui.viewerTransition — the shared-element protocol between a tapped tile and the
   Viewer's picture box.

   Two things must be true, and both are invisible when broken in the usual way:
     1. NOTHING IS EVER LEFT NAMED. `view-transition-name` is not decoration — an element
        carrying it is captured into its own snapshot, which promotes it to a containing
        block and can strand it out of the layout. A name left on a recycled tile is a
        latent visual bug on a screen nobody is looking at.
     2. IT DEGRADES TO A PLAIN MOUNT. No API, reduced motion, no origin: the change must
        still happen, exactly once. A viewer that fails to open because an animation was
        unavailable is far worse than one that opens without one.
   These tests drive the real module against a fake document, so the assertions are about
   the protocol rather than the browser. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function harness({ supported = true, reduced = false } = {}) {
  const { XR, load } = createXR();
  XR.provide("ui.dom", { h: () => ({ style: {}, appendChild() {} }) });
  let started = 0, skipCount = 0, rejectNext = false;
  const doc = {
    visibilityState: "visible",
    documentElement: { dataset: {} },
    startViewTransition(change) {
      started++;
      change();                        // the callback runs synchronously in Chrome
      if (rejectNext) {
        rejectNext = false;
        skipCount++;
        /* A skipped transition rejects `finished`. The promise is created here, in the
           test realm, so the module's await sees it settle. */
        return { finished: Promise.reject(new Error("skipped")), skipTransition() {} };
      }
      return { finished: Promise.resolve(), skipTransition() {} };
    },
  };
  if (!supported) delete doc.startViewTransition;
  const matchMedia = () => ({ matches: reduced });
  load("src/ui/viewer-transition.js", { document: doc, matchMedia });
  return {
    vt: XR.resolve("ui.viewerTransition"),
    doc,
    counts: () => ({ started, skipped: skipCount }),
    skipNext() { rejectNext = true; },
  };
}

test("viewerTransition: origin and stage share one name, and both are cleared afterwards", async () => {
  const h = harness();
  const tile = { style: {} };
  const stage = { style: {} };
  assert.equal(h.vt.setOrigin(tile), true);
  assert.equal(tile.style.viewTransitionName, "media", "the tapped tile is named");
  h.vt.setStage(stage);
  assert.equal(stage.style.viewTransitionName, "media", "so is the destination");
  let mounted = 0;
  await h.vt.run(() => { mounted++; });
  assert.equal(mounted, 1);
  assert.equal(tile.style.viewTransitionName, "", "the tile must not keep its name");
  assert.equal(stage.style.viewTransitionName, "", "nor the stage");
});

test("viewerTransition: without the API the change still happens, exactly once", async () => {
  const h = harness({ supported: false });
  const tile = { style: {} };
  const stage = { style: {} };
  assert.equal(h.vt.setOrigin(tile), false, "no naming without support");
  h.vt.setStage(stage);
  let mounted = 0;
  const morphed = await h.vt.run(() => { mounted++; });
  assert.equal(morphed, false);
  assert.equal(mounted, 1, "an unavailable animation must never cost the open");
  assert.equal(h.counts().started, 0);
});

test("viewerTransition: reduced motion never names anything", async () => {
  const h = harness({ reduced: true });
  assert.equal(h.vt.setOrigin({ style: {} }), false);
  let mounted = 0;
  assert.equal(await h.vt.run(() => { mounted++; }), false);
  assert.equal(mounted, 1);
  assert.equal(h.counts().started, 0, "the preference is respected without a fallback animation");
});

test("viewerTransition: no origin means no morph, but still a mount", async () => {
  const h = harness();
  h.vt.setStage({ style: {} });          // staged, never originated (a deep link, a key press)
  let mounted = 0;
  assert.equal(await h.vt.run(() => { mounted++; }), false);
  assert.equal(mounted, 1);
  assert.equal(h.counts().started, 0);
});

test("viewerTransition: a skipped transition still releases both names", async () => {
  /* A second navigation, or the tab hiding mid-morph, rejects `finished`. That is not an
     error — but if it skipped the cleanup, the tile would keep its snapshot name. */
  const h = harness();
  const tile = { style: {} };
  const stage = { style: {} };
  h.vt.setOrigin(tile);
  h.vt.setStage(stage);
  h.skipNext();
  let mounted = 0;
  assert.equal(await h.vt.run(() => { mounted++; }), false);
  assert.equal(mounted, 1);
  assert.equal(tile.style.viewTransitionName, "", "a skipped morph must not strand the origin");
  assert.equal(stage.style.viewTransitionName, "");
  assert.equal(h.counts().skipped, 1);
});

test("viewerTransition: a throwing change cannot leave a name behind", async () => {
  const h = harness();
  const tile = { style: {} };
  h.vt.setOrigin(tile);
  h.vt.setStage({ style: {} });
  await assert.rejects(() => h.vt.run(() => { throw new Error("mount failed"); }), /mount failed/);
  assert.equal(tile.style.viewTransitionName, "", "the failure path cleans up too");
});

test("viewerTransition: canMorph answers before the change runs, so callers can pre-paint", () => {
  /* The viewer paints at opacity 0 and fades in. A morph snapshots the AFTER state, so if
     the caller cannot ask "is this going to morph?" before mounting, the stage is captured
     invisible and the picture arrives as a blank rectangle. */
  const h = harness();
  assert.equal(h.vt.canMorph(), false, "nothing staged yet");
  h.vt.setOrigin({ style: {} });
  assert.equal(h.vt.canMorph(), false, "an origin alone is not a morph");
  h.vt.setStage({ style: {} });
  assert.equal(h.vt.canMorph(), true, "both ends named: the caller can paint for it");
  h.vt.release();
  assert.equal(h.vt.canMorph(), false, "and it stops being true the moment they are cleared");
});
