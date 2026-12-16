# xextension capture fix — X.com no longer returns `legacy.full_text` / `extended_entities`

## What broke (evidence from `data/x-posts1.json`)

The exporter writes `bookmarks[]` with `media_items[].url` and `text`. After a recent
X.com change, the GraphQL **Bookmarks** timeline returns tweets whose `legacy` only has
four fields:

```
raw.legacy == { bookmark_count, created_at, lang, possibly_sensitive }
// no full_text, no extended_entities, no entities
```

Consequences in the export:

- `media_items[].url` is `null` for **all 899** entries (no `extended_entities.media` to read).
- `text` is empty for **885 / 899** (only 14 retain text — those were captured in an earlier
  session and kept in the extension's local store; they were re-exported, not re-captured).

The importer is fine (it loads whatever is in the file). The capture step is what X.com broke.
The extension passively records X.com's own requests, and X.com's current frontend omits the
fields unless the request carries the modern `features` / `fieldToggles` bundle.

## Fix 1 — inject `features` + `fieldToggles` into X.com's GraphQL requests (primary)

This makes the responses include `legacy.full_text` and `legacy.extended_entities.media[].media_url_https`
again, so every subsequent capture is complete. Apply it wherever the extension hooks the
network (wrap `fetch`/`XMLHttpRequest` in the content script, or rewrite the body in a
`webRequest`/`declarativeNetRequest` handler in the background — use whichever the new
xextension already uses).

```js
// Modern X.com web GraphQL feature bundle. If X changes it again, copy the exact
// `features`/`fieldToggles` object from your browser's Network tab for any /i/api/graphql request.
const X_FEATURES = {
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,           // restores full_text for long tweets
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_a11y_implementation_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_media_download_video_enabled: true,
  responsive_web_enhance_cards_enabled: false,
};
const X_FIELD_TOGGLES = {
  withArticleRichContentState: true,
  withArticlePlainText: false,
  withGrokAnalyze: false,
  withDisallowedReplyControls: false,
};

// Deep-merge the bundles into a GraphQL request body (works for both
// `{variables:{features}}` and a top-level `{features}` shape).
function injectXFeatures(bodyText) {
  let body;
  try { body = JSON.parse(bodyText); } catch { return bodyText; }
  const target = body.variables || body;
  target.features = Object.assign({}, X_FEATURES, target.features || {});
  target.fieldToggles = Object.assign({}, X_FIELD_TOGGLES, target.fieldToggles || {});
  return JSON.stringify(body);
}

// Example: wrap fetch in the content script so captured responses are full.
const realFetch = window.fetch?.bind(window);
if (realFetch) {
  window.fetch = (input, init = {}) => {
    const url = typeof input === "string" ? input : input?.url || "";
    if (/x\.com\/i\/api\/graphql\//.test(url) && (init.method || "GET").toUpperCase() === "POST" && typeof init.body === "string") {
      init = { ...init, body: injectXFeatures(init.body) };
    }
    return realFetch(input, init);
  };
}
```

If your new xextension intercepts via the background page instead, rewrite the POST body in the
`chrome.webRequest.onBeforeRequest` / `declarativeNetRequest` handler the same way
(`injectXFeatures` is transport-agnostic).

## Fix 2 — make `normalizeTweet` / `buildMediaItems` robust (defence in depth)

Even with Fix 1, keep these fallbacks so a partial response still yields the best capture.

```js
// Long tweets now live in note_tweet; some responses only carry media_key (not media_url_https).
function tweetText(t) {
  const l = t.legacy || {};
  return l.full_text
    || t.note_tweet?.note_tweet_results?.result?.text
    || t.note_tweet?.text
    || t.text
    || "";
}

function mediaUrl(m) {
  if (m.media_url_https) return m.media_url_https;
  if (m.media_url) return m.media_url;
  if (m.media_key) {
    const fmt = (m.type === "animated_gif" || m.type === "video") ? "mp4" : "jpg";
    return `https://pbs.twimg.com/media/${m.media_key}?format=${fmt}&name=large`;
  }
  return null;
}

function buildMediaItems(media) {
  if (!Array.isArray(media)) return [];
  return media.map((m, index) => {
    const url = mediaUrl(m);
    const kind = m.type === "animated_gif" ? "gif" : m.type === "video" ? "video" : "photo";
    const vi = m.video_info || {};
    const variants = (vi.variants || []).filter((v) => /video\/mp4/.test(v.content_type));
    return {
      type: kind,
      url,
      poster: url,
      width: m.original_info?.width || 0,
      height: m.original_info?.height || 0,
      aspect: Array.isArray(vi.aspect_ratio) && vi.aspect_ratio[1] ? vi.aspect_ratio[0] / vi.aspect_ratio[1] : 0,
      mp4: variants.length ? variants.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0].url : null,
      mp4_variants: variants.map((v) => ({ bitrate: v.bitrate || 0, url: v.url })),
      hls: (vi.variants || []).find((v) => /application\/x-mpegURL/.test(v.content_type))?.url || null,
      duration: vi.duration_millis ? vi.duration_millis / 1000 : 0,
      alt: m.ext_alt_text || null,
      position: index + 1,
    };
  });
}

function normalizeTweet(t) {
  const l = t.legacy || {};
  const media = buildMediaItems((l.extended_entities && l.extended_entities.media) || (l.entities && l.entities.media) || []);
  return {
    tweet_id: String(t.rest_id || t.id_str || t.id || ""),
    text: tweetText(t),
    created_at: l.created_at || t.created_at || null,
    lang: l.lang || null,
    media_items: media,
    // keep the raw tweet so future adapters can recover more if X changes again
    raw: { legacy: l, views: t.views || null, note_tweet: t.note_tweet || null },
    savedAt: Date.now(),
  };
}
```

## Fix 3 — DOM fallback (last resort, when `legacy` is still empty)

If a captured response is hollow, read the rendered bookmark card instead. Run this on the
bookmarks page (`https://x.com/i/bookmarks`):

```js
function scrapeBookmarkCards() {
  const out = [];
  for (const article of document.querySelectorAll("article[role='article'], article")) {
    const links = [...article.querySelectorAll("a[href*='/status/']")];
    const statusLink = links.find((a) => /\/status\/\d+/.test(a.getAttribute("href") || ""));
    if (!statusLink) continue;
    const id = (statusLink.getAttribute("href") || "").match(/\/status\/(\d+)/)?.[1];
    if (!id) continue;
    const text = article.querySelector("div[lang]")?.textContent || "";
    const imgs = [...article.querySelectorAll("img")].map((i) => i.src).filter((s) => /pbs\.twimg/.test(s));
    const video = article.querySelector("video");
    out.push({
      tweet_id: id,
      text,
      media_items: imgs.length
        ? imgs.map((src, i) => ({ type: "photo", url: src, poster: src, position: i + 1 }))
        : video ? [{ type: "video", url: null, poster: video.poster || null, position: 1 }] : [],
    });
  }
  return out;
}
```

## Verify

After applying Fix 1+2 and re-capturing a fresh batch of bookmarks:

```bash
node -e "const d=require('./data/x-posts1.json').bookmarks;const bad=d.filter(x=>(x.media_items||[]).every(m=>!m.url&&!m.poster)).length;const empty=d.filter(x=>!(x.text||'').trim()).length;console.log('total',d.length,'| null-media',bad,'| empty-text',empty);"
```

A healthy capture prints **`null-media 0`** and a small `empty-text` count.
