import test from "node:test";
import assert from "node:assert/strict";
import timeline from "../timeline.js";

const tweet = (id, text = `post ${id}`) => ({
  __typename: "Tweet",
  rest_id: String(id),
  legacy: { full_text: text },
});

const timelineJson = (entries) => ({
  data: {
    bookmark_timeline_v2: {
      timeline: {
        instructions: [{ type: "TimelineAddEntries", entries }],
      },
    },
  },
});

test("extracts unique bookmark tweets and the bottom cursor", () => {
  const json = timelineJson([
    { entryId: "tweet-101", content: { itemContent: { tweet_results: { result: tweet(101) } } } },
    { entryId: "tweet-102", content: { itemContent: { tweet_results: { result: { __typename: "TweetWithVisibilityResults", tweet: tweet(102) } } } } },
    { entryId: "tweet-101", content: { itemContent: { tweet_results: { result: tweet(101) } } } },
    { entryId: "cursor-bottom-token", content: { operation: { cursor: { cursorType: "Bottom", value: "next-page" } } } },
  ]);

  const page = timeline.extractPage(json);
  assert.equal(page.recognized, true);
  assert.deepEqual(page.tweets.map((item) => item.rest_id), ["101", "102"]);
  assert.equal(page.hasBottomCursor, true);
  assert.equal(page.bottomCursor, "next-page");
  assert.equal(page.entryCount, 4);
});

test("ignores ambiguous modules and keeps deleted bookmark identity", () => {
  const json = timelineJson([
    {
      entryId: "profile-conversation-1",
      content: {
        items: [{ item: { itemContent: { tweet_results: { result: tweet(303) } } } }],
      },
    },
    { entryId: "tweet-404", content: { tombstone: { text: "Post unavailable" } } },
  ]);

  const page = timeline.extractPage(json);
  assert.deepEqual(page.tweets.map((item) => item.rest_id), ["404"]);
  assert.equal(page.tweets[0].legacy.full_text, undefined);
});

test("ignores unrelated GraphQL timelines instead of collecting arbitrary tweets", () => {
  const json = {
    data: {
      home: { timeline: { instructions: [{ entries: [
        { entryId: "tweet-999", content: { itemContent: { tweet_results: { result: tweet(999) } } } },
      ] }] } },
    },
  };

  const page = timeline.extractPage(json);
  assert.equal(page.recognized, false);
  assert.deepEqual(page.tweets, []);
});

test("recognizes X /i/history timeline envelopes, camelCase tweetResult, and typeless Tweet nodes", () => {
  const json = {
    data: {
      viewer: {
        history_timeline: {
          timeline: {
            instructions: [
              {
                type: "TimelineAddEntries",
                entries: [
                  { entryId: "tweet-505", content: { itemContent: { tweet_results: { result: tweet(505) } } } },
                  {
                    entryId: "tweet-506",
                    content: {
                      itemContent: {
                        tweetResult: {
                          result: {
                            rest_id: "506",
                            legacy: { full_text: "Typeless history tweet under camelCase tweetResult" },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  };
  const page = timeline.extractPage(json);
  assert.equal(page.recognized, true);
  assert.deepEqual(page.tweets.map((item) => item.rest_id), ["505", "506"]);
  assert.equal(page.tweets[1].legacy.full_text, "Typeless history tweet under camelCase tweetResult");
});

test("extracts hydration tweet bodies without treating the response as a bookmark timeline", () => {
  const media = { __typename: "Tweet", rest_id: "101", media_results: [{ result: { type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg" } }] };
  const payload = { data: { tweetResults: [{ tweetResult: { result: media } }, { tweetResult: { result: tweet(102) } }] } };
  assert.equal(timeline.extractPage(payload).recognized, false);
  assert.deepEqual(timeline.extractHydration(payload).map(t => t.rest_id), ["101", "102"]);
  assert.equal(timeline.extractHydration(payload)[0].media_results[0].result.type, "photo");
});

test("Relay bookmark entries retain real posts, handle tombstones and recognize the bottom cursor", () => {
  const post = { __typename: "Tweet", rest_id: "201", details: { full_text: "hello" }, media_entities2: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/a.jpg" }], quoted_tweet_results: { result: tweet("999") } };
  const page = timeline.extractPage({ data: { bookmark_timeline_v2: { timeline: { instructions: [{ __typename: "TimelineAddEntries", entries: [
    { entry_id: "tweet-201", content: { __typename: "TimelineTimelineItem", content: { __typename: "TimelineTweet", tweet_results: { result: post } } } },
    { entry_id: "tweet-202", content: { tombstone: { text: "unavailable" } } },
    { entry_id: "cursor-bottom-1", content: { __typename: "TimelineTimelineCursor", cursor_type: "Bottom", value: "next" } },
  ] }] } } } });
  assert.deepEqual(page.tweets.map(t => t.rest_id), ["201", "202"]);
  assert.equal(page.tweets[0].details.full_text, "hello");
  assert.equal(page.tweets[1].__unavailable, true);
  assert.equal(page.bottomCursor, "next");
});


test("does not capture recommendation modules, mismatched entries or generic timelines", () => {
  const entry = (id, body) => ({ entry_id: id, content: { itemContent: { tweet_results: { result: body } } } });
  const page = timeline.extractPage(timelineJson([
    entry("tweet-1", { ...tweet(1), quoted_tweet_results: { result: tweet(9) } }),
    entry("recommendation-2", tweet(2)), entry("tweet-3", tweet(4)),
    { entryId: "tweet-6", content: { itemContent: { promotedMetadata: { advertiser: "x" }, tweet_results: { result: tweet(6) } } } },
    { entry_id: "who-to-follow", content: { items: [entry("tweet-5", tweet(5))] } },
  ]));
  assert.deepEqual(page.tweets.map(t => t.rest_id), ["1"]);
  assert.equal(timeline.extractPage({ data: { timeline_response: { timeline: { instructions: [{ entries: [entry("tweet-8", tweet(8))] }] } } } }).recognized, false);
});
