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
  assert.equal(post.normalizer_version, "2026-12-16.1");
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
