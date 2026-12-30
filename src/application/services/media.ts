/* app.media — URL policy for stills (thumbnails, posters, avatars) on top of the
   MediaResolver port, plus a tiny shared IntersectionObserver for lazy loading
   and a download helper. Players use app.playback; this is for <img>. */
XR.define("app.media", ["app.ports.mediaResolver", "app.ports.platform", "app.prefs"], function (resolver: MediaResolverPort, platform: PlatformPort, prefs: PrefsModule) {
  "use strict";

  /** Pick a thumbnail size name from a rendered width in CSS px. */
  function sizeFor(widthPx: number): 'small' | 'medium' | 'large' {
    const dpr = Math.min(2, platform.dpr());
    const w = widthPx * dpr;
    if (w <= 240) return "small";
    if (w <= 700) return "medium";
    return "large";
  }
  const thumb = (media: Media, widthPx: number = 320): string => resolver.thumb(media, sizeFor(widthPx), { localDir: prefs.get("localMediaDir") });
  const poster = (media: Media, widthPx: number = 720): string => resolver.poster(media, sizeFor(widthPx), { localDir: prefs.get("localMediaDir") });
  const full = (media: Media): string => resolver.full(media, { localDir: prefs.get("localMediaDir") });
  const avatar = (post: Post, px: number = 48): string => resolver.avatar(post.author.avatar, px * Math.min(2, platform.dpr()));
  const downloadUrl = (media: Media): string => resolver.download(media);

  /* Edition 06 responsive stills: real srcset per slot. Tier widths are the
     resolver's honest pixel widths (X CDN small/medium/large); when every tier
     resolves to the same URL (local files, fixture) srcset stays empty and the
     single src is already optimal. src is the smallest tier covering 2× the slot. */
  const TIERS = [["small", 340], ["medium", 660], ["large", 1024]] as const;
  function still(media: Media, cssWidth: number = 320, posterOnly: boolean = false): { src: string; srcset: string; sizes: string } {
    const localDir = prefs.get("localMediaDir");
    const byUrl = new Map<string, number>();
    for (const [name, px] of TIERS) {
      const url = posterOnly ? resolver.poster(media, name, { localDir }) : resolver.thumb(media, name, { localDir });
      if (url && px > (byUrl.get(url) || 0)) byUrl.set(url, px);
    }
    const list = [...byUrl.entries()].map(([url, px]) => ({ url, px })).sort((x, y) => x.px - y.px);
    if (!list.length) return { src: "", srcset: "", sizes: "" };
    const src = list.find((c) => c.px >= cssWidth * 2)?.url || list[list.length - 1].url;
    if (list.length < 2) return { src, srcset: "", sizes: "" };
    return { src, srcset: list.map((c) => `${c.url} ${c.px}w`).join(", "), sizes: `${Math.max(1, Math.round(cssWidth))}px` };
  }

  /* Shared lazy loader: elements with data-src get their src when near the viewport. */
  let io: IntersectionObserver | null = null;
  function observer(): IntersectionObserver | null {
    if (io || typeof IntersectionObserver === "undefined") return io;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLImageElement;
        io!.unobserve(el);
        const src = el.dataset.src;
        if (src) { el.src = src; delete el.dataset.src; }
        if (el.dataset.srcset) { el.srcset = el.dataset.srcset; delete el.dataset.srcset; }
      }
    }, { rootMargin: "600px 0px" });
    return io;
  }
  function lazy(img: HTMLImageElement, src: string): HTMLImageElement {
    if (!src) return img;
    const o = observer();
    if (!o) { img.src = src; return img; }
    img.dataset.src = src;
    o.observe(img);
    return img;
  }
  function unlazy(img: Element): void { if (io) io.unobserve(img); }

  /** Open the best source in a new tab (browsers block cross-origin forced downloads). */
  function open(media: Media): void { const url = downloadUrl(media); if (url) platform.openExternal(url); }

  return { thumb, poster, full, avatar, downloadUrl, lazy, unlazy, open, sizeFor, still };
});
