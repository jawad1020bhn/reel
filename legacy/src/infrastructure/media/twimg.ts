/* infra.media.twimg — MediaResolverPort for X's CDNs (+ optional local folder).
   pbs.twimg.com/media/<id>.jpg → ?format=jpg&name=small|medium|large|orig
   profile_images → _normal (48) | _bigger (73) | _200x200 | _400x400
   Local media: opts.localDir puts <localDir>/<postId>_<index>.<ext> first. */
XR.define("infra.media.twimg", [], function () {
  "use strict";
  const SIZES: Record<string, string> = { small: "small", medium: "medium", large: "large", orig: "orig" };
  const PBS = /^https?:\/\/pbs\.twimg\.com\//;

  function sized(url: string | undefined, size: string): string {
    if (!url) return "";
    if (!PBS.test(url)) return url;
    const m = url.match(/^(.*?)(?:\.(jpg|jpeg|png|gif|webp))?(?:\?.*)?$/i);
    if (!m) return url;
    const base = m[1];
    const format = (m[2] || "jpg").toLowerCase() === "jpeg" ? "jpg" : (m[2] || "jpg").toLowerCase();
    if (/_video_thumb\/|tweet_video_thumb\//.test(base)) return `${base}.${format}?name=${SIZES[size] || "medium"}`;
    return `${base}?format=${format}&name=${SIZES[size] || "medium"}`;
  }
  function avatar(url: string | undefined, px: number = 96): string {
    if (!url) return "";
    const want = px <= 48 ? "_normal" : px <= 96 ? "_bigger" : px <= 200 ? "_200x200" : "_400x400";
    return url.replace(/_(normal|bigger|mini|200x200|400x400)(\.\w+)$/, `${want}$2`);
  }
  function ext(url: string | undefined, fallback: string): string { const m = String(url || "").match(/\.(\w{3,4})(?:\?|$)/); return m ? m[1].toLowerCase() : fallback; }
  function local(media: Media, opts: { localDir?: string } | undefined, kind: "photo" | "video"): string {
    const dir = opts?.localDir; if (!dir) return "";
    const e = kind === "video" ? "mp4" : ext(media.thumb, "jpg");
    return `${dir.replace(/\/+$/, "")}/${media.postId}_${media.index + 1}.${e}`;
  }

  const api = {
    thumb: (media: Media, size = "small", _opts?: { localDir?: string }): string => sized(media.thumb || media.poster, size),
    poster: (media: Media, size = "medium", _opts?: { localDir?: string }): string => sized(media.poster || media.thumb, size),
    full: (media: Media, opts?: { localDir?: string }): string => local(media, opts, "photo") || sized(media.thumb || media.poster, "large"),
    original: (media: Media): string => sized(media.thumb || media.poster, "orig"),
    avatar,
    /** Best-first list the player should try. Local file (if configured) goes first. */
    sources(media: Media, opts?: { localDir?: string }): MediaVariant[] {
      const list: MediaVariant[] = [];
      const l = local(media, opts, "video");
      if (l) list.push({ url: l, type: "video/mp4", bitrate: 0, local: true });
      for (const s of media.sources || []) list.push(s);
      return list;
    },
    /** Sound-track candidates for a (silent) video: the file the extension downloaded
        (<localDir>/<postId>_<n>-audio.mp4), then the remote audio URL. */
    audio(media: Media, opts?: { localDir?: string }): MediaVariant[] {
      if (!media || !media.audio) return [];
      const list: MediaVariant[] = [];
      const dir = opts?.localDir;
      if (dir) list.push({ url: `${dir.replace(/\/+$/, "")}/${media.postId}_${(media.index ?? 0) + 1}-audio.mp4`, type: "audio/mp4", local: true });
      list.push({ url: media.audio, type: "audio/mp4" });
      return list;
    },
    hls: (media: Media): string => media.hls || "",
    download(media: Media): string {
      if (media.kind === "photo") return sized(media.thumb, "orig");
      const best = (media.sources || []).filter((s) => /mp4/.test(s.type || s.url)).sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
      return best?.url || media.hls || "";
    },
    canHls: (): boolean => typeof window !== "undefined" && !!window.Hls && !!window.Hls.isSupported?.(),
    sized,
  };
  return api;
});
