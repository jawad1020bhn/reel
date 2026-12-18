/*
 * X tweet media compatibility layer.
 *
 * X has shipped the same tweet media through several GraphQL shapes. Keep this
 * reader deliberately small and conservative: return only media with a usable
 * poster/image or a playable video URL. A type-only `{}` placeholder is not
 * media and must never make it into the archive as if it could be rendered.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.XTweetMedia = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const own = (value, key) => value && Object.prototype.hasOwnProperty.call(value, key);
  const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  const first = (...values) => values.find((value) => value !== undefined && value !== null && value !== "");
  const number = (value) => {
    const result = Number(value);
    return Number.isFinite(result) && result > 0 ? result : 0;
  };
  const firstNumber = (...values) => values.map(number).find((value) => value > 0) || 0;

  function httpUrl(value, { direct = false } = {}) {
    if (typeof value !== "string" || !value.trim()) return "";
    let text = value.trim();
    if (text.startsWith("//")) text = "https:" + text;
    try {
      const parsed = new URL(text);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      const host = parsed.hostname.toLowerCase();
      if (direct && (host === "t.co" || host === "pic.twitter.com" || host === "pic.x.com")) return "";
      return parsed.href;
    } catch {
      return "";
    }
  }

  function unwrap(item) {
    let value = item;
    for (let depth = 0; depth < 5 && isObject(value); depth++) {
      if (isObject(value.result)) { value = value.result; continue; }
      if (isObject(value.media_result)) { value = value.media_result; continue; }
      if (isObject(value.mediaResult)) { value = value.mediaResult; continue; }
      break;
    }
    return isObject(value) ? value : null;
  }

  const ENTITY_KEYS = [
    "media_url_https", "media_url", "mediaUrlHttps", "mediaUrl", "preview_image_url",
    "previewImageUrl", "thumbnail_url", "thumbnailUrl", "image_url", "imageUrl",
    "url", "poster", "video_info", "videoInfo", "video_variants", "videoVariants", "mp4_variants",
    "mp4Variants", "mp4", "hls", "variants", "media_key", "mediaKey", "id_str",
    "media_id_string", "media_id", "type", "media_type", "mediaType",
  ];
  const CONTAINER_KEYS = [
    "media", "media_entities", "media_entities2", "mediaEntities", "media_results", "mediaResults",
    "media_info", "mediaInfo", "results", "items", "photos", "videos",
  ];

  function looksLikeEntity(value) {
    return isObject(value) && ENTITY_KEYS.some((key) => own(value, key));
  }

  function flatten(value, output, visited = new Set()) {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
      for (const item of value) flatten(item, output, visited);
      return;
    }

    // A GraphQL result wrapper can itself contain metadata (e.g. media_key), so
    // collect it and also walk through its result to the fully hydrated entity.
    if (looksLikeEntity(value)) output.push(value);
    for (const key of ["result", "media_result", "mediaResult"]) {
      if (isObject(value[key]) || Array.isArray(value[key])) flatten(value[key], output, visited);
    }
    for (const key of CONTAINER_KEYS) {
      if (value[key] && typeof value[key] === "object") flatten(value[key], output, visited);
    }
    // Some X responses key media results by media_key rather than returning an
    // array. This is only reached from a known media container, not a whole tweet.
    if (!looksLikeEntity(value) && !CONTAINER_KEYS.some((key) => value[key])) {
      for (const child of Object.values(value)) {
        if (child && typeof child === "object") flatten(child, output, visited);
      }
    }
  }

  function collectFrom(source, output) {
    if (!isObject(source)) return;
    const containers = [
      source.extended_entities?.media,
      source.extendedEntities?.media,
      source.entities?.media,
      source.media_entities,
      source.media_entities2,
      source.mediaEntities,
      source.media_results,
      source.mediaResults,
      source.media_details?.media,
      source.mediaDetails?.media,
      source.media_attachments,
      source.attachments?.media,
      source.attachments?.media_results,
      source.attachments?.mediaResults,
      source.media,
      source.note_tweet?.note_tweet_results?.result?.media,
      source.note_tweet?.note_tweet_results?.result?.media_entities,
      source.note_tweet?.note_tweet_results?.result?.entities?.media,
      source.note_tweet_results?.result?.media,
      source.note_tweet_results?.result?.media_entities,
      source.note_tweet_results?.result?.entities?.media,
    ];
    for (const container of containers) if (container && typeof container === "object") flatten(container, output);
  }

  function ratioOf(value) {
    if (Array.isArray(value) && value.length >= 2) {
      const width = number(value[0]), height = number(value[1]);
      return width && height ? width / height : 0;
    }
    return number(value);
  }

  function entityUrls(item, mediaInfo, videoInfo) {
    const nestedImage = item.image || item.preview_image || item.previewImage || mediaInfo.image || mediaInfo.preview_image;
    const values = [
      item.media_url_https, item.media_url, item.mediaUrlHttps, item.mediaUrl,
      item.preview_image_url, item.previewImageUrl, item.preview_image_url_https,
      item.thumbnail_url, item.thumbnailUrl, item.image_url, item.imageUrl, item.poster,
      mediaInfo.media_url_https, mediaInfo.media_url, mediaInfo.preview_image_url,
      mediaInfo.thumbnail_url, mediaInfo.image_url,
      nestedImage?.url, nestedImage?.image_url, nestedImage?.media_url_https,
      videoInfo.preview_image_url, videoInfo.previewImageUrl, videoInfo.poster,
      // `url` on legacy entities is usually a t.co link. Accept it only when it
      // actually points at a media host; normalized exporter records use it too.
      item.url,
    ];
    for (const value of values) {
      const url = httpUrl(value, { direct: value === item.url });
      if (url) return url;
    }
    return "";
  }

  function mediaType(item, videoInfo, mp4Variants, hls) {
    const raw = String(first(item.type, item.media_type, item.mediaType, item.kind) || "").toLowerCase();
    if (raw.includes("animated_gif") || raw === "gif" || raw.includes("animatedgif")) return "animated_gif";
    if (raw.includes("video")) return "video";
    if (raw.includes("photo") || raw.includes("image")) return "photo";
    if ((isObject(videoInfo) && Object.keys(videoInfo).length > 0) || mp4Variants.length || hls || item.mp4 || item.mp4_url || item.video_url) return "video";
    return "photo";
  }

  function normalizeOne(original, index) {
    const item = unwrap(original);
    if (!item) return null;
    const mediaInfo = unwrap(item.media_info || item.mediaInfo) || {};
    const videoInfo = unwrap(item.video_info || item.videoInfo || item.video?.video_info || item.videoInfoResult) ||
      (isObject(item.video) ? item.video : {});
    const rawVariants = first(
      videoInfo.variants, item.video_variants, item.videoVariants,
      item.mp4_variants, item.mp4Variants, item.variants,
    );
    const variants = Array.isArray(rawVariants) ? rawVariants : [];
    const mp4Variants = [];
    let hls = httpUrl(first(item.hls, item.hls_url, item.m3u8, videoInfo.hls, videoInfo.hls_url, videoInfo.m3u8));

    for (const variant of variants) {
      if (!isObject(variant)) continue;
      const url = httpUrl(first(variant.url, variant.src, variant.src_url));
      if (!url) continue;
      const contentType = String(first(variant.content_type, variant.contentType, variant.type, variant.mime_type) || "").toLowerCase();
      if (/mpegurl|m3u8/.test(contentType + " " + url)) {
        hls = hls || url;
        continue;
      }
      if (/video\/mp4/.test(contentType) || /\.mp4(?:[?#]|$)/i.test(url) || /video\.twimg\.com/i.test(url)) {
        mp4Variants.push({ url, bitrate: number(variant.bitrate || variant.bit_rate) });
      }
    }

    const directMp4 = httpUrl(first(item.mp4, item.mp4_url, item.mp4Url, item.video_url, item.videoUrl, videoInfo.mp4, videoInfo.mp4_url, videoInfo.progressive_download_url));
    if (directMp4 && !mp4Variants.some((variant) => variant.url === directMp4)) {
      mp4Variants.push({ url: directMp4, bitrate: 0 });
    }
    const uniqueVariants = [...new Map(mp4Variants.map((variant) => [variant.url, variant])).values()]
      .sort((a, b) => b.bitrate - a.bitrate);

    const type = mediaType(item, videoInfo, uniqueVariants, hls);
    const url = entityUrls(item, mediaInfo, videoInfo) || null;
    const mp4 = uniqueVariants[0]?.url || null;
    if (type === "photo" ? !url : !url && !mp4 && !hls) return null;

    const originalInfo = item.original_info || item.originalInfo || mediaInfo.original_info || mediaInfo.originalInfo || {};
    const sizes = item.sizes || mediaInfo.sizes || {};
    const size = sizes.large || sizes.medium || sizes.small || {};
    const width = firstNumber(item.width, originalInfo.width, size.w, videoInfo.width);
    const height = firstNumber(item.height, originalInfo.height, size.h, videoInfo.height);
    const aspect = ratioOf(item.aspect) || ratioOf(videoInfo.aspect_ratio) || ratioOf(item.aspect_ratio) || (width && height ? width / height : 0);
    const duration = firstNumber(item.duration, item.duration_millis, videoInfo.duration_millis, videoInfo.duration);
    const alt = first(item.alt, item.ext_alt_text, item.alt_text, item.description, item.accessibility_alt_text, mediaInfo.ext_alt_text, null);
    const mediaKey = String(first(item.media_key, item.mediaKey, item.id_str, item.media_id_string, item.media_id) || "");

    return {
      type,
      url,
      poster: url,
      width,
      height,
      aspect: Number.isFinite(aspect) && aspect > 0 ? aspect : 0,
      mp4,
      mp4_variants: uniqueVariants,
      hls: hls || null,
      duration,
      alt: alt == null ? null : String(alt),
      position: number(item.position) || index + 1,
      ...(mediaKey ? { media_key: mediaKey } : {}),
    };
  }

  function normalizeMediaItems(input) {
    const candidates = [];
    flatten(input, candidates);
    const output = [];
    const seen = new Map();
    for (const [index, candidate] of candidates.entries()) {
      const media = normalizeOne(candidate, index);
      if (!media) continue;
      const identity = media.media_key || `${media.type}|${media.url || ""}|${media.mp4 || ""}|${media.hls || ""}`;
      if (seen.has(identity)) {
        const at = seen.get(identity), old = output[at];
        const variants = [...new Map([...old.mp4_variants, ...media.mp4_variants].map(v => [v.url, v])).values()].sort((a, b) => b.bitrate - a.bitrate);
        output[at] = { ...old, type: old.type === "photo" ? media.type : old.type,
          url: old.url || media.url, poster: old.poster || media.poster,
          mp4: variants[0]?.url || old.mp4 || media.mp4, mp4_variants: variants,
          hls: old.hls || media.hls, width: old.width || media.width, height: old.height || media.height,
          aspect: old.aspect || media.aspect, duration: old.duration || media.duration, alt: old.alt || media.alt };
        continue;
      }
      seen.set(identity, output.length);
      output.push(media);
    }
    return output.map((media, index) => ({ ...media, position: media.position || index + 1 }));
  }

  function fromTweet(tweet, legacy = null) {
    const source = isObject(tweet) ? tweet : {};
    const resolvedLegacy = isObject(legacy) ? legacy : (isObject(source.legacy) ? source.legacy : {});
    const raw = [];
    collectFrom(resolvedLegacy, raw);
    if (source !== resolvedLegacy) collectFrom(source, raw);
    return normalizeMediaItems(raw);
  }

  /** Sanitize already-captured records before any export format is generated. */
  function cleanExportItem(item) {
    if (!isObject(item)) return item;
    const mediaItems = normalizeMediaItems(Array.isArray(item.media_items) ? item.media_items : []);
    return {
      ...item,
      has_media: mediaItems.length > 0,
      media_types: mediaItems.map((media) => media.type),
      media_items: mediaItems,
    };
  }

  function audit(items) {
    const rows = Array.isArray(items) ? items : [];
    let declared = 0, renderable = 0;
    for (const item of rows) {
      const source = Array.isArray(item?.media_items) ? item.media_items : [];
      declared += source.length;
      renderable += normalizeMediaItems(source).length;
    }
    return { declaredItems: declared, renderableItems: renderable, omittedItems: Math.max(0, declared - renderable) };
  }

  return { fromTweet, normalizeMediaItems, cleanExportItem, audit };
});
