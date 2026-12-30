/* The paint budget. A phone spends its time on layout and decode, and the feed
   keeps three cells mounted at once with only one visible. These pin the cheap
   wins so a refactor cannot quietly take them back. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("watch: an off-screen cell does not paint, and does not need containment to stop", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell\b[^{]*\{[^}]*will-change: transform/s, "the swipe needs a layer");
  /* Cells are absolutely positioned at inset:0, so their size never depends on
     their contents — content-visibility has nothing to save, and
     contain-intrinsic-size on them made a measured neighbour paint its chrome
     over the active cell. Hiding is the correct, cheaper answer. */
  assert.match(css, /\.cell:not\(\.is-active\) \{[^}]*visibility: hidden/s);
  assert.doesNotMatch(css, /contain-intrinsic-size:\s*auto\s+100dvh/);
});

test("tiles: artwork decodes off the main thread and loads lazily", () => {
  const src = read("src/ui/tile.js");
  assert.match(src, /decoding: "async"/, "a 40-tile grid must not decode on the main thread");
  assert.match(src, /loading: opts\.priority \? "eager" : "lazy"/, "only the first tile is eager");
});

test("tiles: the grid does not paint what is scrolled away", () => {
  /* Edition 06: masonry DOM-windowing is the skip mechanism (only near-viewport
     tiles are mounted at all). content-visibility on .tile was measured giving a
     180px intrinsic placeholder for a 119px real tile — wrong heights, CLS. */
  const css = read("styles/features/tiles.css");
  assert.doesNotMatch(css, /\.tile\b[^{]*\{[^}]*content-visibility\s*:/s);
  const masonry = read("src/ui/masonry.js");
  assert.match(masonry, /overscan/, "masonry must window by overscan");
  assert.match(masonry, /mounted\.delete\(/, "masonry must unmount tiles that leave the window");
});

test("watch: only the cell that is moving is promised a layer", () => {
  /* Three mounted cells each holding a full-screen layer all session was three textures
     the decoder could not use. The promise now follows the transform. */
  const css = read("styles/features/watch.css");
  const base = css.match(/^\.cell \{[^}]*\}/m)?.[0] || "";
  assert.doesNotMatch(base, /will-change/, "the base cell must not reserve a layer for the session");
  assert.match(css, /\.cell\.is-active \{[^}]*will-change: transform/);
  assert.match(css, /\.watch-track\.is-dragging \.cell \{[^}]*will-change: transform/,
    "a drag moves every cell, so every cell needs the layer while it lasts");
});

test("watch: the freeze-frame poster decodes off the main thread and yields to the neighbour", () => {
  /* A poster that arrives late is a black frame; one that decodes on the main thread is a
     stutter during the swipe. `lazy` would defer it exactly until it is needed. */
  const src = read("src/features/watch/cell.js");
  assert.match(src, /img\.cell-frame-poster.*decoding: "async"/s);
  assert.match(src, /img\.cell-frame-poster.*fetchpriority: "low"/s, "a neighbour's poster must not outrank the clip on screen");
  assert.match(src, /function activate\(\)[^}]*raisePoster\(\)/s, "the poster under the active clip is raised on activation");
  assert.doesNotMatch(src, /loading: "lazy"/, "a lazy poster is a black frame at the moment of the swipe");
});

test("nothing a lazy feature needs is paid for on first paint", () => {
  /* ui.masonry / ui.tiles / ui.pullToShuffle are named only by Discover, Library, Creators
     and Collections — all lazy. 13.2K of eager payload that nothing at boot can reach. */
  const manifest = read("src/manifest.js");
  const eager = manifest.slice(manifest.indexOf("scripts: ["), manifest.indexOf("lazyFeatures"));
  for (const f of ["src/ui/masonry.js", "src/ui/tiles.js", "src/ui/pull-to-shuffle.js"]) {
    assert.ok(!eager.includes(f), `${f} is eager again — its only consumers are lazy features`);
  }
  /* and each lazy consumer still declares what it uses, or it breaks at runtime */
  assert.match(manifest, /id: "library"[^\n]*ui\/masonry\.js[^\n]*ui\/tiles\.js[^\n]*ui\/pull-to-shuffle\.js/);
  assert.match(manifest, /id: "discover"[^\n]*ui\/tiles\.js[^\n]*ui\/pull-to-shuffle\.js/);
  assert.match(manifest, /id: "creators"[^\n]*ui\/masonry\.js[^\n]*ui\/tiles\.js/);
  assert.match(manifest, /id: "collections"[^\n]*ui\/masonry\.js[^\n]*ui\/tiles\.js/);
});
