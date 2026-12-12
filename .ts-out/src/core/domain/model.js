"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/* core.domain.model — the canonical shapes every layer agrees on.

   Adapters (core.adapters.*) turn *any* export format into Post/Media; nothing
   downstream ever sees a vendor field again. Keep this file free of DOM and
   storage concerns: it is the contract, not a service.

   The Media/Post shapes used to be a JSDoc block that nothing checked. They are now
   real types in types/domain.d.ts, so a module that reads `post.author.handle` (a
   field that does not exist) fails the build instead of showing "undefined" in the UI.
   Source: model.ts — npm run ts:build regenerates this file. */
XR.define("core.domain.model", ["core.util"], function (util) {
    "use strict";
    /** Shorts vs long-form boundary (seconds). Overridable through prefs. */
    const SHORT_MAX_SECONDS = 180;
    const KINDS = Object.freeze(["photo", "video", "gif"]);
    function createMedia(partial) {
        const width = util.toNumber(partial.width), height = util.toNumber(partial.height);
        let aspect = util.toNumber(partial.aspect);
        if (!aspect && width && height)
            aspect = width / height;
        if (!aspect)
            aspect = 1;
        const kind = KINDS.includes(partial.kind) ? partial.kind : "photo";
        const sources = Array.isArray(partial.sources) ? partial.sources.filter((s) => s && s.url) : [];
        return {
            id: `${partial.postId}:${partial.index ?? 0}`,
            postId: String(partial.postId),
            index: partial.index ?? 0,
            kind,
            thumb: partial.thumb || partial.poster || "",
            poster: partial.poster || (kind === "photo" ? partial.thumb : "") || "",
            sources,
            hls: partial.hls || "",
            hlsFirst: !!partial.hlsFirst && !!partial.hls, // play the HLS stream before the listed sources
            audio: typeof partial.audio === "string" ? partial.audio : "", // synced sound track, played beside the (silent) sources
            width, height, aspect,
            duration: Math.max(0, util.toNumber(partial.duration)),
            alt: partial.alt || "",
        };
    }
    function createPost(partial) {
        const id = String(partial.id);
        const rawText = String(partial.text || "");
        const createdAt = util.toNumber(partial.createdAt);
        const media = (partial.media || []).map((m, i) => createMedia({ ...m, postId: id, index: m.index ?? i }));
        const author = partial.author || {};
        const username = String(author.username || "").replace(/^@/, "") || "unknown";
        return {
            id,
            url: partial.url || `https://x.com/${username}/status/${id}`,
            text: util.cleanText(rawText),
            rawText,
            lang: partial.lang || "",
            createdAt,
            savedAt: util.toNumber(partial.savedAt) || createdAt,
            order: util.toNumber(partial.order),
            author: {
                id: String(author.id || ""),
                username,
                name: author.name || username,
                avatar: author.avatar || "",
            },
            metrics: {
                likes: util.toNumber(partial.metrics?.likes),
                reposts: util.toNumber(partial.metrics?.reposts),
                replies: util.toNumber(partial.metrics?.replies),
                views: util.toNumber(partial.metrics?.views),
                bookmarks: util.toNumber(partial.metrics?.bookmarks),
            },
            media,
            hashtags: partial.hashtags?.length ? partial.hashtags : util.extractHashtags(rawText),
            links: Array.isArray(partial.links) ? partial.links.filter(Boolean) : [],
            quoted: partial.quoted || null,
            flags: {
                sensitive: !!partial.flags?.sensitive,
                reply: !!partial.flags?.reply,
                repostedBy: partial.flags?.repostedBy || "",
            },
            source: partial.source || "unknown",
            platform: partial.platform === "reddit" ? "reddit" : "x",
            haystack: "",
        };
    }
    /** Human name of the site a post came from, for menus and links. */
    const platformLabel = (post) => (post && post.platform === "reddit" ? "Reddit" : "X");
    /* ----------------------------------------------------- classification -- */
    const hasMedia = (post) => post.media.length > 0;
    const isCarousel = (post) => post.media.length > 1;
    const primary = (post) => post.media[0] || null;
    const hasVideo = (post) => post.media.some((m) => m.kind !== "photo");
    const isGif = (post) => post.media.some((m) => m.kind === "gif");
    /** Longest clip in the post, seconds. */
    const duration = (post) => post.media.reduce((max, m) => Math.max(max, m.duration), 0);
    const isShort = (post, max = SHORT_MAX_SECONDS) => hasVideo(post) && duration(post) <= max;
    const isLong = (post, max = SHORT_MAX_SECONDS) => hasVideo(post) && duration(post) > max;
    /** 'vertical' | 'square' | 'landscape' from the primary media. */
    function orientation(media) {
        const a = media?.aspect || 1;
        return a < 0.9 ? "vertical" : a > 1.1 ? "landscape" : "square";
    }
    /** Primary classification used by facets. */
    function kindOf(post, shortMax = SHORT_MAX_SECONDS) {
        if (!hasMedia(post))
            return "text";
        if (isGif(post) && !post.media.some((m) => m.kind === "video"))
            return "gif";
        if (hasVideo(post))
            return duration(post) > shortMax ? "long" : "short";
        return isCarousel(post) ? "carousel" : "photo";
    }
    /** Lowercase search blob: text, author, @username, #tags, quoted text, links. */
    function haystack(p) {
        return [p.text, p.author.name, "@" + p.author.username, p.hashtags.map((t) => "#" + t).join(" "), p.quoted?.text || "", p.links.join(" ")]
            .filter(Boolean).join(" \n ").toLowerCase();
    }
    return {
        SHORT_MAX_SECONDS, KINDS, createMedia, createPost, haystack, platformLabel,
        hasMedia, isCarousel, primary, hasVideo, isGif, duration, isShort, isLong, orientation, kindOf,
    };
});
