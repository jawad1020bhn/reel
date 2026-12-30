/* Edition 06 invariants (phases 2-3): the tile wall's skip/reserve discipline and
   the responsive-still pipeline. Behavioural where possible: app.media's still()
   is exercised against stub resolvers, not just grepped. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function loadMedia(resolver) {
  let factory = null;
  const sandbox = { XR: { define: (_name, _deps, fn) => { factory = fn; } }, console };
  runInNewContext(read("src/application/services/media.js"), sandbox);
  assert.ok(factory, "app.media must register its factory");
  const platform = { dpr: () => 2 };
  const prefs = { get: () => "" };
  return factory(resolver, platform, prefs);
}

test("edition06: still() emits honest tiered srcset for sized CDNs", () => {
  const resolver = { thumb: (m, size) => `https://pbs.twimg.com/media/${m.id}.jpg?name=${size}`, poster: (m, size) => `https://pbs.twimg.com/media/${m.id}.jpg?name=${size}`, avatar: () => "", download: () => "" };
  const media = loadMedia(resolver);
  const s = media.still({ id: "abc" }, 200);
  assert.equal(s.sizes, "200px");
  assert.match(s.srcset, /name=small 340w/);
  assert.match(s.srcset, /name=medium 660w/);
  assert.match(s.srcset, /name=large 1024w/);
  assert.match(s.src, /name=medium/, "src covers 2x the slot (400px -> medium)");
});

test("edition06: still() collapses to one URL when tiers resolve identically", () => {
  const resolver = { thumb: (m) => `file:///local/${m.id}.jpg`, poster: (m) => `file:///local/${m.id}.jpg`, avatar: () => "", download: () => "" };
  const media = loadMedia(resolver);
  const s = media.still({ id: "x1" }, 200);
  assert.equal(s.srcset, "", "identical tier URLs must not fake a srcset");
  assert.equal(s.src, "file:///local/x1.jpg");
});

test("edition06: tiles wire srcset through the shared lazy loader", () => {
  const tile = read("src/ui/tile.js");
  assert.match(tile, /dataset\.srcset/, "lazy tiles must park srcset for the loader to promote");
  assert.match(tile, /\.srcset = still\.srcset/, "eager tiles must set srcset directly");
  assert.match(tile, /removeAttribute\("srcset"\)/, "poster fallback must drop the stale srcset");
});

test("edition06: touch long-press peeks, except Library selection", () => {
  const tile = read("src/ui/tile.ts");
  assert.match(tile, /preview\.open\(/, "long-press must open the peek preview");
  assert.match(tile, /opts\.onToggleSelect\(post/, "Library long-press must toggle selection");
  assert.match(tile, /preview\.close\(\)/, "releasing the press must close the peek");
});

test("edition06: tile info is never display:none on touch surfaces", () => {
  const lib = read("styles/features/library.css");
  assert.doesNotMatch(lib, /\.lib-grid \.tile-info \{[^}]*display:\s*none/);
  const tiles = read("styles/features/tiles.css");
  assert.match(tiles, /\[data-touch="on"\] \.tile:not\(\.tile-info-always\) \.tile-info \{[^}]*position: static/, "touch strip is in-flow");
  assert.doesNotMatch(tiles, /\.tile-caption \{[^}]*display:\s*none/, "captions render on touch");
});
