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

test("intercepted old and Relay pages flow through message handling, storage and JSON export", async () => {
  const audit = (await import("../audit.js")).default;
  const values = {};
  const local = {
    async get(keys) { if (typeof keys === "string") return { [keys]: values[keys] }; return Object.fromEntries((Array.isArray(keys) ? keys : Object.keys(keys || {})).map(k => [k, values[k]])); },
    async set(data) { Object.assign(values, structuredClone(data)); },
    async remove(keys) { for (const key of [].concat(keys)) delete values[key]; },
  };
  globalThis.chrome = { storage: { local } };
  let listener;
  function XHR() {} XHR.prototype.open = function () {};
  let response;
  const window = {
    addEventListener(type, fn) { if (type === "message") listener = fn; },
    postMessage(data) { listener({ source: window, origin: "https://x.com", data }); },
    XMLHttpRequest: XHR,
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, clone: () => ({ text: async () => JSON.stringify(response) }) }),
  };
  const ctx = { window, location: { origin: "https://x.com", pathname: "/i/history" }, document: {}, console, Date, Map, Set, URL, setTimeout, clearTimeout,
    XBookmarkTimeline: timeline, XTweetMedia: media, XBookmarkStore: store,
    chrome: { storage: { local }, runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} } } };
  vm.createContext(ctx);
  vm.runInContext(content + '\nglobalThis.startTest = async () => { capture = createRun(await XBookmarkStore.open()); }; globalThis.drainTest = async () => { await queue; await flushBuffer(capture); return captureAudit(capture); };', ctx);
  vm.runInContext(hook, ctx);
  await ctx.startTest();
  const rich = { __typename: "Tweet", rest_id: "101", details: { full_text: "new caption" }, media_entities2: [{ type: "video", media_url_https: "https://pbs.twimg.com/poster.jpg", video_info: { variants: [{ content_type: "video/mp4", bitrate: 100, url: "https://video.twimg.com/a.mp4" }] } }], quoted_tweet_results: { result: { rest_id: "999", details: { full_text: "quote" } } } };
  response = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [
    { entry_id: "tweet-101", content: { content: { tweet_results: { result: rich } } } },
    { entry_id: "tweet-102", content: { tombstone: {} } },
    { entry_id: "recommendations", content: { tweet_results: { result: { ...rich, rest_id: "999" } } } },
    { entry_id: "cursor-bottom-1", content: { cursor_type: "Bottom", value: "next" } },
  ] }] } } } };
  await window.fetch("https://api.x.com/graphql/abc/BookmarkTimeline");
  await new Promise(resolve => setImmediate(resolve));
  response = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [
    { entryId: "tweet-101", content: { itemContent: { tweet_results: { result: { __typename: "Tweet", rest_id: "101", legacy: {} } } } } },
    { entryId: "tweet-103", content: { itemContent: { tweet_results: { result: { __typename: "Tweet", rest_id: "103", legacy: { full_text: "old caption", extended_entities: { media: [{ type: "photo", media_url_https: "https://pbs.twimg.com/old.jpg" }] } } } } } } },
  ] }] } } } };
  await window.fetch("https://x.com/i/api/graphql/abc/Bookmarks");
  await new Promise(resolve => setImmediate(resolve));
  const runAudit = await ctx.drainTest();
  assert.equal(runAudit.bottomCursorSeen, true);
  const popup = readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const build = popup.slice(popup.indexOf("  async function buildExport("), popup.indexOf("  function buildCsv("));
  const warnings = [];
  const exportCtx = { XBookmarkStore: store, XTweetMedia: media, XBookmarkAudit: audit, currentState: { audit: runAudit }, getLastExportTime: async () => 0, snackbar: { show() {} }, log: text => warnings.push(text), Date, Set, JSON };
  vm.createContext(exportCtx);
  vm.runInContext(build + '\nglobalThis.exportJSON = buildExport;', exportCtx);
  const exported = JSON.parse(await exportCtx.exportJSON("json", false));
  assert.deepEqual(exported.bookmarks.map(b => b.tweet_id), ["101", "102", "103"]);
  assert.equal(exported.bookmarks[0].text, "new caption");
  assert.equal(exported.bookmarks[0].media_items[0].mp4, "https://video.twimg.com/a.mp4");
  assert.equal(exported.bookmarks[0].media_items[0].poster, "https://pbs.twimg.com/poster.jpg");
  assert.equal(exported.bookmarks[1].state, "unavailable");
  assert.equal(exported.bookmarks[2].media_items[0].url, "https://pbs.twimg.com/old.jpg");
  assert.equal(exported.verification.idCoverageVerified, true);
  assert.equal(exported.verification.content.emptyRows, 1);
  assert.ok(warnings.some(w => /no captured text or media/.test(w)));
});

test("the actual message listener accepts hydration only for observed IDs", async () => {
  let listener;
  const window = { addEventListener(type, fn) { if (type === "message") listener = fn; } };
  const ctx = { window, location: { origin: "https://x.com", pathname: "/i/history" }, document: {}, console, Date, Map, Set, URL, setTimeout, clearTimeout,
    XBookmarkTimeline: timeline, XTweetMedia: media, XBookmarkStore: store,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } }, runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} } } };
  vm.createContext(ctx);
  vm.runInContext(content + '\nglobalThis.drain = async () => queue; globalThis.pending = pendingBeforeCapture; globalThis.normalize = normalizeTweet;', ctx);
  const send = json => listener({ source: window, origin: "https://x.com", data: { source: "x-bookmark-exporter", type: "bookmarks-response", payload: { ok: true, json } } });
  send({ data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries: [{ entryId: "tweet-1", content: {} }] }] } } } });
  await ctx.drain();
  send({ data: { tweetResults: [{ tweetResult: { result: { rest_id: "1", details: { full_text: "hydrated" } } } }, { tweetResult: { result: { rest_id: "2", details: { full_text: "recommendation" } } } }] } });
  await ctx.drain();
  assert.equal(ctx.pending.size, 1);
  assert.equal(ctx.normalize(ctx.pending.get("1")).text, "hydrated");
});
