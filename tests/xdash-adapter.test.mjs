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
  const ctx = { XR, console, setTimeout, clearTimeout, Math, Date, JSON, URL, Number, String, Array, Object, Set, Map, RegExp, parseInt, parseFloat, isNaN };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: path });
  return exported;
}

const xdash = loadModule("src/core/adapters/xdash.js");

function normalizeBookmarks(list) {
  return xdash.normalize({ bookmarks: list, count: list.length, source: "x", exported_at: new Date().toISOString() });
}

test("xdash: hollow photo placeholders do not become blank media cards", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "has media", media_items: [{ type: "photo", url: "https://pbs.twimg.com/media/abc.jpg", position: 1 }] },
    { tweet_id: "2", text: "", media_items: [{ type: "photo", url: null, poster: null, position: 1 }] },
  ]);
  assert.equal(posts.length, 1, "a bookmark with no text or renderable media is excluded");
  assert.equal(posts[0].id, "1");
  assert.equal(posts[0].media.length, 1, "good photo retained");
});

test("xdash: a video with neither poster nor sources is dropped", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "", media_items: [{ type: "video", url: null, poster: null, mp4_variants: [], hls: null, position: 1 }] },
  ]);
  assert.equal(posts.length, 0, "a bookmark with no text or playable/poster media is excluded");
});

test("xdash: a video with a poster is kept even without mp4 sources", () => {
  const posts = normalizeBookmarks([
    { tweet_id: "1", text: "", media_items: [{ type: "video", poster: "https://pbs.twimg.com/media/v.jpg", mp4_variants: [], hls: null, position: 1 }] },
  ]);
  assert.equal(posts[0].media.length, 1, "poster-only video retained");
});

test("xdash: raw legacy GraphQL media is a compatibility fallback", () => {
  const posts = normalizeBookmarks([{
    tweet_id: "77", text: "", author_username: "creator",
    raw: { legacy: { extended_entities: { media: [{
      type: "video", media_url_https: "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg",
      video_info: { duration_millis: 12500, variants: [
        { content_type: "video/mp4", bitrate: 320000, url: "https://video.twimg.com/low.mp4" },
        { content_type: "application/x-mpegURL", url: "https://video.twimg.com/v.m3u8" },
      ] },
    }] } } },
  }]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].media.length, 1);
  assert.equal(posts[0].media[0].kind, "video");
  assert.equal(posts[0].media[0].poster, "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg");
  assert.equal(posts[0].media[0].sources.length, 1);
  assert.equal(posts[0].media[0].hls, "https://video.twimg.com/v.m3u8");
  assert.equal(posts[0].media[0].duration, 12.5);
});

test("xdash: wrapped GraphQL media results and empty variant aliases are normalized", () => {
  const raw = { tweet_results: { result: { tweet: {
    rest_id: "88", legacy: { full_text: "" }, media_results: {
      "7_88": { result: {
        __typename: "TweetVideo", media_key: "7_88",
        media_info: { preview_image_url: "https://pbs.twimg.com/ext_tw_video_thumb/88.jpg", width: 640, height: 360 },
        video_info: { duration_millis: 12500, variants: [
          { content_type: "video/mp4", url: "https://video.twimg.com/88.mp4" },
          { content_type: "application/x-mpegURL", url: "https://video.twimg.com/88.m3u8" },
        ] },
      } },
    },
  } } } };
  const posts = normalizeBookmarks([{
    tweet_id: "88", text: "", raw,
    media_items: [{ type: "video", poster: "https://pbs.twimg.com/ext_tw_video_thumb/88.jpg", mp4_variants: [], variants: [], video_info: {
      variants: [{ content_type: "video/mp4", url: "https://video.twimg.com/88.mp4" }],
    } }],
  }]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].media.length, 1, "direct media and its raw GraphQL copy are de-duplicated");
  assert.equal(posts[0].media[0].kind, "video");
  assert.equal(posts[0].media[0].width, 640);
  assert.equal(posts[0].media[0].height, 360);
  assert.equal(posts[0].media[0].sources[0].url, "https://video.twimg.com/88.mp4", "empty aliases do not hide the populated variants array");
  assert.equal(posts[0].media[0].hls, "https://video.twimg.com/88.m3u8");
  assert.equal(posts[0].media[0].duration, 12.5);
});

test("xdash: non-HTTP media URLs are not rendered", () => {
  const posts = normalizeBookmarks([{
    tweet_id: "99", text: "",
    media_items: [
      { type: "photo", url: "javascript:alert(1)" },
      { type: "video", poster: "file:///tmp/poster.jpg", mp4_variants: [{ url: "file:///tmp/clip.mp4" }] },
    ],
  }]);
  assert.equal(posts.length, 0);
});

test("xdash: null media_items never throws and text-only posts are retained", () => {
  const posts = normalizeBookmarks([{ tweet_id: "1", text: "plain" }]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].media.length, 0);
});

test("the checked-in x-posts3 export has no recoverable media; empty stubs are excluded, not rendered as blanks", () => {
  const exported = JSON.parse(readFileSync(ROOT + "data/x-posts3.json", "utf8"));
  const normalized = normalizeBookmarks(exported.bookmarks);
  assert.equal(exported.bookmarks.length, exported.count);
  assert.equal(normalized.length, exported.bookmarks.filter((post) => String(post.text || "").trim()).length, "only rows with actual caption text survive when media URLs are absent");
  assert.ok(normalized.every((post) => post.text.trim().length > 0));
  assert.ok(normalized.every((post) => post.media.length === 0));
  const registry = loadModule("src/core/adapters/registry.js");
  assert.equal(registry.normalize(exported, { keepTextOnly: false }).posts.length, 0, "the app's media-only default has nothing renderable to show from this export");
});
