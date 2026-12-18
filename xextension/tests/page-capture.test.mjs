import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import timeline from "../timeline.js";
import media from "../tweet-media.js";
import store from "../store.js";

const hook = readFileSync(new URL("../page.js", import.meta.url), "utf8");
const content = readFileSync(new URL("../content.js", import.meta.url), "utf8");

test("fetch hook, Relay timeline reader, and capture normalizer preserve media end to end", async () => {
  const response = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries: [
    { entry_id: "tweet-101", content: { __typename: "TimelineTimelineItem", content: { __typename: "TimelineTweet", tweet_results: { result: {
      __typename: "Tweet", rest_id: "101", core: { user_results: { result: { core: { screen_name: "alice" } } } },
      details: { full_text: "Recovered caption" }, media_entities2: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/pic.jpg" }],
    } } } } },
    { entry_id: "cursor-bottom-1", content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value: "next" } },
  ] }] } } } };
  const forwarded = [];
  function XHR() {} XHR.prototype.open = function () {};
  const window = { fetch: async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, clone: () => ({ text: async () => JSON.stringify(response) }) }), XMLHttpRequest: XHR, postMessage: msg => forwarded.push(msg) };
  vm.runInNewContext(hook, { window, location: { pathname: "/i/history" }, URL });
  await window.fetch("https://api.x.com/graphql/abc/bookmarksQuery");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(forwarded.length, 1);
  const page = timeline.extractPage(forwarded[0].payload.json);
  assert.equal(page.bottomCursor, "next");
  const ctx = { XTweetMedia: media, console, Date, Map, Set, URL, setTimeout, clearTimeout, location: { origin: "https://x.com", pathname: "/i/history" }, document: {}, window: { addEventListener() {} }, chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} }, storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } } } };
  vm.createContext(ctx);
  vm.runInContext(content + "\nglobalThis.normalize = normalizeTweet;", ctx);
  const result = ctx.normalize(page.tweets[0]);
  assert.equal(result.text, "Recovered caption");
  assert.equal(result.media_items[0].url, "https://pbs.twimg.com/media/pic.jpg");
  assert.equal(result.state, "available");
  // A previously captured hollow record must upgrade on recapture.
  const upgraded = store.mergeItem({ tweet_id: "101", state: "unavailable", text: "", media_items: [] }, result);
  assert.equal(upgraded.media_items[0].url, "https://pbs.twimg.com/media/pic.jpg");
  assert.equal(upgraded.state, "available");
});
