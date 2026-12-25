/* core.adapters.xdash — X bookmarks exports and their raw GraphQL media fallbacks. */
XR.define("core.adapters.xdash", ["core.adapters.registry", "core.adapters.common", "core.util"], function (registry: RegistryModule, common: CommonAdapterModule, util: UtilModule) {
  "use strict";

  function score(json: any): number {
    const list: any[] = Array.isArray(json) ? json : json?.bookmarks;
    if (!Array.isArray(list) || !list.length) return 0;
    const sample = list.slice(0, 5);
    const hits = sample.filter((p: any) => p && (p.tweet_id || p.media_items || p.author_username)).length;
    return hits ? 0.5 + 0.5 * (hits / sample.length) : 0;
  }

  const first = (...values: any[]): any => values.find((value) => value !== undefined && value !== null && value !== "");
  const positive = (...values: any[]): number => values.map(util.toNumber).find((value) => value > 0) || 0;
  const object = (value: any): boolean => !!value && typeof value === "object" && !Array.isArray(value);

  function httpUrl(value: any): string {
    if (typeof value !== "string" || !value.trim()) return "";
    const input = value.trim().startsWith("//") ? "https:" + value.trim() : value.trim();
    try {
      const url = new URL(input);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      if (["t.co", "pic.twitter.com", "pic.x.com"].includes(url.hostname.toLowerCase())) return "";
      return url.href;
    } catch { return ""; }
  }

  function unwrap(item: any): any {
    let value = item;
    for (let depth = 0; depth < 5 && object(value); depth++) {
      const nested = value.result || value.media_result || value.mediaResult;
      if (!object(nested)) break;
      value = nested;
    }
    return value;
  }

  const mediaKeys = ["media_items", "mediaItems", "media", "media_results", "mediaResults", "media_entities", "mediaEntities", "extended_entities", "extendedEntities", "entities", "attachments", "note_tweet", "note_tweet_results", "tweet", "tweet_results", "tweetResults", "legacy", "raw", "result", "data", "photos", "videos"];
  function isMedia(item: any): boolean {
    if (!object(item)) return false;
    const type = String(item.type || item.media_type || item.mediaType || item.kind || item.__typename || "").toLowerCase();
    return /photo|image|video|gif/.test(type) || ["media_key", "mediaKey", "media_url_https", "media_url", "preview_image_url", "thumbnail_url", "video_info", "videoInfo", "video_variants", "videoVariants", "mp4_variants", "mp4Variants", "mp4", "hls", "hls_url", "m3u8", "video_url", "poster"].some((key) => item[key] != null);
  }

  function collectMedia(value: any, out: any[], seen: Set<any>, depth = 0): void {
    if (!value || typeof value !== "object" || depth > 9 || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { value.forEach((item) => collectMedia(item, out, seen, depth + 1)); return; }
    if (isMedia(value)) out.push(value);
    for (const key of mediaKeys) {
      const child = value[key];
      if (!child || typeof child !== "object") continue;
      if (key === "media_results" || key === "mediaResults") Object.values(child).forEach((item) => collectMedia(item, out, seen, depth + 1));
      else collectMedia(child, out, seen, depth + 1);
    }
  }

  function mapMedia(source: any, index: number): MediaPartial | null {
    const item = unwrap(source);
    if (!object(item)) return null;
    const info = object(item.media_info || item.mediaInfo) ? (item.media_info || item.mediaInfo) : {};
    const videoInfo = unwrap(item.video_info || item.videoInfo || item.video?.video_info || item.video?.videoInfo || item.video_info_result || item.videoInfoResult) || {};
    const variantLists = [item.mp4_variants, item.mp4Variants, item.video_variants, item.videoVariants, item.variants, videoInfo.variants, videoInfo.video_variants];
    const variants: any[] = variantLists.find((list) => Array.isArray(list) && list.length) || [];
    const cleanVariants: any[] = variants.map((variant: any) => {
      const url = httpUrl(typeof variant === "string" ? variant : variant?.url || variant?.src || variant?.src_url);
      return url ? (typeof variant === "string" ? { url, content_type: "video/mp4" } : { ...variant, url }) : null;
    }).filter(Boolean);
    const mp4 = [item.mp4, item.mp4_url, item.mp4Url, item.video_url, item.videoUrl, videoInfo.mp4, videoInfo.mp4_url, videoInfo.progressive_download_url].map(httpUrl).find(Boolean) ||
      (typeof item.url === "string" && /\.mp4(?:[?#]|$)/i.test(item.url) ? httpUrl(item.url) : "");
    const hlsInput = [item.hls, item.hls_url, item.m3u8, videoInfo.hls, videoInfo.hls_url, videoInfo.m3u8].map(httpUrl).find(Boolean) || "";
    const resolved = common.videoSources({ mp4, variants: cleanVariants, hls: hlsInput });
    const hls = httpUrl(resolved.hls);
    const posterUrl = [item.url, item.poster, item.media_url_https, item.media_url, item.mediaUrlHttps, item.mediaUrl, item.preview_image_url, item.previewImageUrl, item.preview_image_url_https, item.thumbnail_url, item.thumbnailUrl, item.thumbnail_url_https, item.image_url, item.imageUrl, info.media_url_https, info.media_url, info.preview_image_url, item.image?.url, item.image?.image_url, item.preview_image?.url, item.previewImage?.url, videoInfo.preview_image_url, videoInfo.previewImageUrl]
      .map(httpUrl).find((url) => url && !common.isVideoFile(url)) || "";
    const poster = posterUrl ? common.bareImageUrl(posterUrl) : "";
    const rawType = String(first(item.type, item.media_type, item.mediaType, item.kind, item.__typename, info.type, "") || "").toLowerCase();
    const isGif = /animated.?gif|^gif$/.test(rawType);
    const isVideo = !isGif && (/video/.test(rawType) || !!mp4 || !!hls || cleanVariants.length > 0 || (object(videoInfo) && Object.keys(videoInfo).length > 0));
    const kind = isGif ? "gif" : isVideo ? "video" : "photo";
    if (kind === "photo" ? !poster : !poster && !resolved.sources.length && !hls) return null;
    const original = item.original_info || item.originalInfo || info.original_info || info.originalInfo || {};
    const sizes = item.sizes || info.sizes || {};
    const size = sizes.large || sizes.medium || sizes.small || {};
    const width = positive(item.width, info.width, original.width, size.w, videoInfo.width);
    const height = positive(item.height, info.height, original.height, size.h, videoInfo.height);
    const aspectInput = first(item.aspect, item.aspect_ratio, videoInfo.aspect_ratio);
    const aspect = Array.isArray(aspectInput) && aspectInput[1] ? util.toNumber(aspectInput[0]) / util.toNumber(aspectInput[1]) : util.toNumber(aspectInput) || (width && height ? width / height : 0);
    const duration = util.toNumber(item.duration_seconds) || positive(item.duration, item.duration_millis, videoInfo.duration_millis, videoInfo.duration) / 1000;
    const alt = first(item.alt, item.ext_alt_text, item.alt_text, item.description, item.accessibility_alt_text, info.ext_alt_text);
    return { index, kind, thumb: poster, poster, sources: resolved.sources, hls, width, height, aspect, duration, alt: alt == null ? "" : String(alt) };
  }

  function postMedia(post: any): MediaPartial[] {
    const candidates: any[] = [];
    collectMedia(post, candidates, new Set<any>());
    const result: MediaPartial[] = [], positions = new Map<string, number>();
    for (const candidate of candidates) {
      const media = mapMedia(candidate, result.length);
      if (!media) continue;
      const item = unwrap(candidate) || {};
      const id = String(first(item.media_key, item.mediaKey, item.id_str, item.media_id_string, item.media_id) || "");
      const signature = [media.kind, media.thumb || "", media.sources?.[0]?.url || media.hls || ""].join("|");
      const existingIndex = (id ? positions.get("id:" + id) : undefined) ?? positions.get("media:" + signature);
      if (existingIndex !== undefined) {
        const previous = result[existingIndex];
        const sources = new Map<string, MediaVariant>();
        for (const source of [...(previous.sources || []), ...(media.sources || [])]) {
          const current = sources.get(source.url);
          if (source.url && (!current || util.toNumber(source.bitrate) > util.toNumber(current.bitrate))) sources.set(source.url, source);
        }
        result[existingIndex] = {
          ...previous, kind: previous.kind === "photo" ? media.kind || previous.kind : previous.kind,
          thumb: media.thumb || previous.thumb, poster: media.poster || previous.poster,
          sources: [...sources.values()].sort((a, b) => util.toNumber(b.bitrate) - util.toNumber(a.bitrate)),
          hls: media.hls || previous.hls, width: media.width || previous.width, height: media.height || previous.height,
          aspect: media.aspect || previous.aspect, duration: media.duration || previous.duration, alt: media.alt || previous.alt,
        };
        if (id) positions.set("id:" + id, existingIndex);
        positions.set("media:" + signature, existingIndex);
        continue;
      }
      const index = result.length;
      result.push({ ...media, index });
      if (id) positions.set("id:" + id, index);
      positions.set("media:" + signature, index);
    }
    return result;
  }

  function normalize(json: any): PostPartial[] {
    const list = Array.isArray(json) ? json : json.bookmarks;
    return list.map((p: any, i: number): PostPartial | null => {
      if (!p) return null;
      const raw = p.raw || {};
      const rawResult = raw.tweet_results?.result || raw.result;
      const tweet = raw.tweet?.tweet || raw.tweet || rawResult?.tweet?.tweet || rawResult?.tweet || rawResult || raw;
      const legacy = raw.legacy || tweet.legacy || tweet.tweet?.legacy || {};
      const user = tweet.core?.user_results?.result || {};
      const userCore = user.core || {}, userLegacy = user.legacy || {};
      const url = p.canonical_url || p.tweet_url || p.url || "";
      const id = String(p.tweet_id || p.original_tweet_id || tweet.rest_id || legacy.id_str || common.idFromUrl(url) || "");
      if (!id) return null;
      const username = p.author_username || p.author_username_at_capture || userCore.screen_name || userLegacy.screen_name || common.usernameFromUrl(url);
      const text = p.text || legacy.full_text || tweet.note_tweet?.note_tweet_results?.result?.text || "";
      const media = postMedia(p);
      if (!String(text).trim() && !media.length) return null;
      const quote = p.quoted_tweet || legacy.quoted_status_result?.result;
      const quoted = quote ? {
        id: String(quote.tweet_id || quote.rest_id || p.quoted_tweet_id || ""), username: quote.author_username || quote.core?.user_results?.result?.core?.screen_name || "",
        name: quote.author_name || quote.core?.user_results?.result?.core?.name || "", text: util.cleanText(quote.text || quote.legacy?.full_text || ""), url: quote.url || "",
      } : null;
      const links = p.urls_expanded || legacy.entities?.urls || [];
      return {
        id, url: url || common.statusUrl(username, id), text, lang: legacy.lang || "",
        createdAt: util.parseDate(p.tweet_created_at || legacy.created_at), savedAt: util.parseDate(p.captured_at || p.first_seen_at),
        order: util.toNumber(p.capture_order) || i + 1,
        author: { id: p.author_id || user.rest_id || legacy.user_id_str, username, name: p.author_name || p.author_name_at_capture || userCore.name || userLegacy.name, avatar: common.pick(p, "author_profile_image_url", "author_avatar", "author_avatar_url", "author_profile_image_url_https") || user.avatar?.image_url || userLegacy.profile_image_url_https },
        metrics: { likes: p.like_count_at_capture ?? legacy.favorite_count, reposts: p.retweet_count_at_capture ?? legacy.retweet_count, replies: p.reply_count_at_capture ?? legacy.reply_count, views: p.view_count_at_capture || util.toNumber(raw.views?.count || tweet.views?.count), bookmarks: legacy.bookmark_count },
        media,
        links: Array.isArray(links) ? links.map((u: any) => typeof u === "string" ? u : u?.expanded_url || u?.url).filter(Boolean) : [],
        quoted, flags: { sensitive: !!legacy.possibly_sensitive, reply: !!(p.in_reply_to_status_id || legacy.in_reply_to_status_id_str), repostedBy: p.retweeted_by_username || "" },
      };
    }).filter((post: PostPartial | null): post is PostPartial => post !== null);
  }

  return registry.register({ id: "xdash", label: "X bookmarks export (bookmarks[] / media_items[])", score, normalize });
});
