import test from "node:test";
import assert from "node:assert/strict";
import media from "../tweet-media.js";

test("reads legacy X photos and keeps dimensions, alt text, and order", () => {
  const items = media.fromTweet({ legacy: { extended_entities: { media: [
    { media_key: "3_photo1", type: "photo", media_url_https: "https://pbs.twimg.com/media/one.jpg", original_info: { width: 1200, height: 800 }, ext_alt_text: "first" },
    { media_key: "3_photo2", type: "photo", media_url_https: "https://pbs.twimg.com/media/two.jpg", sizes: { large: { w: 600, h: 900 } } },
  ] } } });
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.position), [1, 2]);
  assert.equal(items[0].url, "https://pbs.twimg.com/media/one.jpg");
  assert.equal(items[0].aspect, 1.5);
  assert.equal(items[0].alt, "first");
  assert.deepEqual([items[1].width, items[1].height], [600, 900]);
});

test("reads newer top-level media_entities and unwraps media_results GraphQL results", () => {
  const items = media.fromTweet({
    media_entities: [{ media_key: "3_photo", type: "photo", mediaUrlHttps: "https://pbs.twimg.com/media/new.jpg" }],
    media_results: [{ result: {
      media_key: "3_video", type: "video", preview_image_url: "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg",
      video_info: { aspect_ratio: [16, 9], duration_millis: 12500, variants: [
        { content_type: "video/mp4", bitrate: 256000, url: "https://video.twimg.com/low.mp4" },
        { content_type: "video/mp4", bitrate: 832000, url: "https://video.twimg.com/high.mp4" },
        { content_type: "application/x-mpegURL", url: "https://video.twimg.com/playlist.m3u8" },
      ] },
    } }],
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].type, "photo");
  assert.equal(items[0].url, "https://pbs.twimg.com/media/new.jpg");
  const video = items[1];
  assert.equal(video.type, "video");
  assert.equal(video.aspect, 16 / 9);
  assert.equal(video.duration, 12500);
  assert.equal(video.mp4, "https://video.twimg.com/high.mp4");
  assert.deepEqual(video.mp4_variants.map((variant) => variant.bitrate), [832000, 256000]);
  assert.equal(video.hls, "https://video.twimg.com/playlist.m3u8");
  assert.equal(video.poster, "https://pbs.twimg.com/ext_tw_video_thumb/v.jpg");
});

test("combines legacy entities with hydrated tweet-level media and de-duplicates the same media key", () => {
  const photo = { media_key: "3_same", type: "photo", media_url_https: "https://pbs.twimg.com/media/same.jpg" };
  const items = media.fromTweet({
    legacy: { entities: { media: [photo] }, extended_entities: { media: [photo] } },
    media_results: [{ result: { ...photo } }],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].url, photo.media_url_https);
});

test("does not treat empty media placeholders or t.co links as renderable media", () => {
  assert.deepEqual(media.fromTweet({ legacy: { entities: { media: [{}] } } }), []);
  assert.deepEqual(media.fromTweet({ media: [{ type: "photo", url: "https://t.co/short" }] }), []);
  const cleaned = media.cleanExportItem({
    has_media: true,
    media_types: [null],
    media_items: [{ type: "photo", url: null, poster: null, mp4: null, mp4_variants: [] }],
  });
  assert.equal(cleaned.has_media, false);
  assert.deepEqual(cleaned.media_types, []);
  assert.deepEqual(cleaned.media_items, []);
});

test("export cleanup preserves renderable poster-only videos and fixes media flags", () => {
  const cleaned = media.cleanExportItem({
    has_media: false,
    media_types: [],
    media_items: [{ type: "video", poster: "https://pbs.twimg.com/ext_tw_video_thumb/poster.jpg", mp4_variants: [] }],
  });
  assert.equal(cleaned.has_media, true);
  assert.deepEqual(cleaned.media_types, ["video"]);
  assert.equal(cleaned.media_items[0].poster, "https://pbs.twimg.com/ext_tw_video_thumb/poster.jpg");
  assert.deepEqual(media.audit([{ media_items: [{ type: "photo", url: null }, { type: "photo", url: "https://pbs.twimg.com/media/a.jpg" }] }]), {
    declaredItems: 2, renderableItems: 1, omittedItems: 1,
  });
});

test("duplicate media keys combine a legacy poster with newer playable variants", () => {
  const items = media.fromTweet({ legacy: { entities: { media: [{ media_key: "7_v", type: "video", media_url_https: "https://pbs.twimg.com/v.jpg" }] } },
    media_entities2: [{ media_key: "7_v", type: "video", video_info: { variants: [{ content_type: "video/mp4", bitrate: 500, url: "https://video.twimg.com/v.mp4" }] } }] });
  assert.equal(items.length, 1);
  assert.equal(items[0].poster, "https://pbs.twimg.com/v.jpg");
  assert.equal(items[0].mp4, "https://video.twimg.com/v.mp4");
});
