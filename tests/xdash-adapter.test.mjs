import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const ROOT = new URL("../", import.meta.url).pathname;
const cache = new Map();
function depPath(dep) {
  const parts = dep.split(".");
  const rel = "src/" + parts.join("/") + ".js";
  if (existsSync(ROOT + rel)) return rel;
  return "src/" + parts.join("/") + "/index.js";
}
function loadModule(rel) {
  const path = ROOT + rel;
  if (cache.has(path)) return cache.get(path);
  const code = readFileSync(path, "utf8");
  let exported;
  const XR = {
    define(name, deps, factory) {
      if (typeof deps === "function") { factory = deps; deps = []; }
      const resolved = (deps || []).map((d) => loadModule(depPath(d)));
      exported = factory(...resolved);
      cache.set(path, exported);
      return exported;
    },
    has: () => false,
    resolve: () => { throw new Error("no workers"); },
  };
  const ctx = { XR, console, setTimeout, clearTimeout, Math, Date, JSON, Number, String, Array, Object, Set, Map, RegExp, parseInt, parseFloat, isNaN };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: path });
  return exported;
}

const xdash = loadModule("src/core/adapters/xdash.js");

function normalizeBookmarks(list) {
  return xdash.normalize({ bookmarks: list, count: list.length, source: "x", exported_at: new Date().toISOString() });
}

test("xdash: a photo media item with no URL is dropped (hollow re-export)", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "has media", media_items: [{ type: "photo", url: "https://pbs.twimg.com/media/abc.jpg", position: 1 }] },
    { tweet_id: "2", text: "", media_items: [{ type: "photo", url: null, poster: null, position: 1 }] },
  ]);
  assert.equal(posts[0].media.length, 1, "good photo retained");
  assert.equal(posts[1].media.length, 0, "hollow photo dropped -> no blank card");
});

test("xdash: a video with neither poster nor sources is dropped", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "", media_items: [{ type: "video", url: null, poster: null, mp4_variants: [], hls: null, position: 1 }] },
  ]);
  assert.equal(posts[0].media.length, 0, "hollow video dropped");
});

test("xdash: a video with a poster is kept even without mp4 sources", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "", media_items: [{ type: "video", poster: "https://pbs.twimg.com/media/v.jpg", mp4_variants: [], hls: null, position: 1 }] },
  ]);
  assert.equal(posts[0].media.length, 1, "poster-only video retained");
});

test("xdash: null media_items never throws", () => {
  const posts = normalizeBookmarks([{ tweet_id: "1", text: "plain" }]);
  assert.equal(posts[0].media.length, 0);
});
