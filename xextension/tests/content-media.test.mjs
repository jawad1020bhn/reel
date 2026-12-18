import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import media from "../tweet-media.js";

const ROOT = new URL("../", import.meta.url).pathname;
const source = readFileSync(ROOT + "content.js", "utf8");

function loadNormalizeTweet() {
  const context = {
    XTweetMedia: media,
    console,
    Date,
    Map,
    Set,
    URL,
    setTimeout,
    clearTimeout,
    location: { origin: "https://x.com", pathname: "/i/history" },
    document: {},
    window: { addEventListener() {} },
    chrome: {
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
      runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} },
    },
  };
  vm.createContext(context);
  vm.runInContext(source + "\nglobalThis.__normalizeTweet = normalizeTweet;", context, { filename: "xextension/content.js" });
  return context.__normalizeTweet;
}

const normalizeTweet = loadNormalizeTweet();
const user = { rest_id: "42", legacy: { screen_name: "creator", name: "Creator" } };

test("content normalizer maps modern media_results into the XReels export shape", () => {
  const post = normalizeTweet({
    rest_id: "101",
    core: { user_results: { result: user } },
    legacy: { full_text: "caption", entities: { media: [{}] } },
    media_results: [{ result: {
      media_key: "3_video", type: "video", preview_image_url: "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg",
      video_info: { duration_millis: 9000, variants: [
        { content_type: "video/mp4", bitrate: 900000, url: "https://video.twimg.com/v.mp4" },
      ] },
    } }],
  });
  assert.equal(post.tweet_id, "101");
  assert.equal(post.author_username, "creator");
  assert.equal(post.has_media, true);
  assert.deepEqual(Array.from(post.media_types), ["video"]);
  assert.equal(post.media_items[0].url, "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg");
  assert.equal(post.media_items[0].mp4, "https://video.twimg.com/v.mp4");
  assert.equal(post.normalizer_version, "2026-12-16.2");
});

test("content normalizer takes media from the original retweeted tweet", () => {
  const post = normalizeTweet({
    rest_id: "200",
    core: { user_results: { result: user } },
    legacy: {
      full_text: "RT @original",
      retweeted_status_result: { result: {
        __typename: "Tweet", rest_id: "199",
        core: { user_results: { result: user } },
        legacy: { full_text: "original caption", extended_entities: { media: [
          { type: "photo", media_url_https: "https://pbs.twimg.com/media/retweeted.jpg" },
        ] } },
      } },
    },
  });
  assert.equal(post.type, "retweet");
  assert.equal(post.text, "original caption");
  assert.equal(post.has_media, true);
  assert.equal(post.media_items[0].url, "https://pbs.twimg.com/media/retweeted.jpg");
});

test("source-less media stubs do not set has_media and empty tweets are marked unavailable", () => {
  const post = normalizeTweet({
    rest_id: "300",
    core: { user_results: { result: user } },
    legacy: { lang: "en", entities: { media: [{}] } },
  });
  assert.equal(post.has_media, false);
  assert.deepEqual(Array.from(post.media_items), []);
  assert.equal(post.state, "unavailable");
});

test("buffer merge keeps a hydrated capture when a later stub arrives", async () => {
  const store = (await import("../store.js")).default;
  const rich = normalizeTweet({ rest_id: "1", legacy: { full_text: "hello", extended_entities: { media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg" }] } } });
  const stub = normalizeTweet({ rest_id: "1", legacy: {} });
  const merged = store.mergeItem(rich, stub);
  assert.equal(merged.text, "hello");
  assert.equal(merged.media_items.length, 1);
  assert.equal(merged.state, "available");
});

test("capture upgrades only observed bookmark IDs from hydration and keeps them after a stub", async () => {
  const timeline = (await import("../timeline.js")).default;
  const store = (await import("../store.js")).default;
  const context = {
    XTweetMedia: media, XBookmarkTimeline: timeline, XBookmarkStore: store,
    console, Date, Map, Set, URL, setTimeout, clearTimeout,
    location: { origin: "https://x.com", pathname: "/i/history" }, document: {},
    window: { addEventListener() {} },
    chrome: { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } }, runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} } },
  };
  vm.createContext(context);
  vm.runInContext(source + "\nglobalThis.handle = handleResponse; globalThis.pending = pendingBeforeCapture; globalThis.normalize = normalizeTweet;", context);
  const stub = { __typename: "Tweet", rest_id: "101", legacy: {} };
  const page = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [{ entryId: "tweet-101", content: { itemContent: { tweet_results: { result: stub } } } }] }] } } } };
  const rich = { __typename: "Tweet", rest_id: "101", legacy: { full_text: "recovered", extended_entities: { media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg" }] } } };
  const hydration = { data: { tweetResults: [{ tweetResult: { result: rich } }, { tweetResult: { result: { ...rich, rest_id: "999" } } }] } };
  const payload = (json) => ({ ok: true, contentType: "application/json", json });
  await context.handle(payload(page));
  await context.handle(payload(hydration));
  await context.handle(payload(page));
  assert.equal(context.pending.size, 1);
  const post = context.normalize(context.pending.get("101"));
  assert.equal(post.text, "recovered");
  assert.equal(post.media_items.length, 1);
  assert.equal(post.state, "available");
});

test("normalizer reads the Relay bookmark format with photos, video, counts and links", () => {
  const post = normalizeTweet({
    __typename: "Tweet", rest_id: "201", core: { user_results: { result: { rest_id: "42", core: { screen_name: "alice", name: "Alice" } } } },
    legacy: { lang: "en" },
    details: { full_text: "A post with media", created_at_ms: 1795186800000 },
    counts: { favorite_count: 131, retweet_count: 2, reply_count: 14, bookmark_count: 3 }, views: { count: "6000" },
    url_entities: [{ expanded_url: "https://example.com/link" }],
    media_entities2: [
      { type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg" },
      { type: "video", media_url_https: "https://pbs.twimg.com/ext_tw_video_thumb/a.jpg", video_info: { variants: [
        { content_type: "video/mp4", bitrate: 832000, url: "https://video.twimg.com/a.mp4" },
      ] } },
    ],
  });
  assert.equal(post.state, "available");
  assert.equal(post.author_username, "alice");
  assert.equal(post.text, "A post with media");
  assert.equal(post.media_items.length, 2);
  assert.equal(post.media_items[1].mp4, "https://video.twimg.com/a.mp4");
  assert.equal(post.like_count_at_capture, 131);
  assert.equal(post.view_count_at_capture, 6000);
  assert.equal(post.tweet_created_at, new Date(1795186800000).toISOString());
  assert.equal(post.urls_expanded[0], "https://example.com/link");
});

test("Relay reposts retain original text and media; quotes stay part of the parent", () => {
  const original = { __typename: "Tweet", rest_id: "299", core: { user_results: { result: user } }, details: { full_text: "original" }, media_entities2: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/o.jpg" }] };
  const repost = normalizeTweet({ rest_id: "300", legacy: { retweeted_status_results: { result: original } } });
  assert.equal(repost.type, "retweet");
  assert.equal(repost.text, "original");
  assert.equal(repost.media_items.length, 1);
  const quote = normalizeTweet({ rest_id: "301", details: { full_text: "my comment" }, quoted_tweet_results: { result: original } });
  assert.equal(quote.text, "my comment");
  assert.equal(quote.quoted_tweet.text, "original");
  assert.equal(quote.media_items.length, 0);
});
