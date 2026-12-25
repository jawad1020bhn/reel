/* core.unreachable.scan — "do this post's media files still exist?"

   Two media kinds, two probes, and confusing them is how a checker lies:

     · image / poster: `Image()` with onload/onerror. No CORS needed, and X's CDN answers a
       missing file with an error rather than a placeholder, so this is a real signal.
     · video: `Image()` on the poster proves the THUMBNAIL exists, not the clip. A video
       whose poster was cached by the CDN but whose mp4 is gone is exactly the "couldn't
       load this video" case, so videos are probed with a ranged `<video>` load: ask for
       the first byte only (`Range: bytes=0-1` where the server honours it, otherwise let
       `loadedmetadata` fire) and keep whatever `error.code` says.

   A probe only ever reports; the caller decides what a null (timeout) means. Nothing here
   touches the DOM beyond creating throwaway elements, so it is safe to import anywhere. */
XR.define("core.unreachable.scan", [], function (): UnreachableScanModule {
  "use strict";

  const TIMEOUT = 12000;

  /** @returns {Promise<true|false|null>} true = loads, false = gone, null = no answer */
  function probeImage(url: string, timeout = TIMEOUT): Promise<ProbeResult> {
    return new Promise((resolve) => {
      if (!url) return resolve(false);
      const img = new Image();
      let settled = false;
      const done = (v: ProbeResult): void => { if (settled) return; settled = true; clearTimeout(t); resolve(v); };
      const t = setTimeout(() => { img.src = ""; done(null); }, timeout);
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.referrerPolicy = "no-referrer";
      img.src = url;
    });
  }

  /**
   * Does the clip answer? A media element that fires `error` before `loadedmetadata` is a
   * dead source; one that reaches `loadedmetadata` is alive even if it is paused and empty.
   * @returns {Promise<true|false|null>}
   */
  function probeVideo(url: string, timeout = TIMEOUT): Promise<ProbeResult> {
    return new Promise((resolve) => {
      if (!url) return resolve(false);
      const v = document.createElement("video");
      let settled = false;
      const cleanup = (): void => {
        v.removeEventListener("loadedmetadata", onOk);
        v.removeEventListener("error", onErr);
        try { v.removeAttribute("src"); v.load(); } catch { /* already gone */ }
      };
      const done = (value: ProbeResult): void => { if (settled) return; settled = true; clearTimeout(t); cleanup(); resolve(value); };
      const onOk = (): void => done(true);
      const onErr = (): void => done(false);
      const t = setTimeout(() => done(null), timeout);
      v.preload = "metadata";
      v.muted = true;
      v.playsInline = true;
      v.addEventListener("loadedmetadata", onOk, { once: true });
      v.addEventListener("error", onErr, { once: true });
      try { v.src = url; v.load(); } catch { done(false); }
    });
  }

  /* A playlist is not something a plain <video> can prove in Chromium: the element
     errors on a format the real player handles through hls.js. Never a probe target.
     `media.hls` is deliberately absent from sourceUrl for the same reason - see
     tests/unreachable.test.mjs, "a Reddit v2 clip ... is not declared missing". */
  const isHls = (url?: string): boolean => /\.m3u8(\?|$)/i.test(String(url || ""));

  function sourceUrl(media: Media): string {
    const list = media?.sources || [];
    const pick = list.find((s) => s && s.url && !isHls(s.url)) || list[0];
    const url = pick?.url || media?.url || "";
    return isHls(url) ? "" : url;
  }

  /**
   * Probe one post. What counts as "the media" follows the post's own first item, which is
   * what every surface shows first — a carousel is unreachable when its first slide is,
   * because that is the one that fails on screen.
   *
   * @param {any} post
   * @param {{image?: typeof probeImage, video?: typeof probeVideo, timeout?: number}} [deps]
   * @returns {Promise<{id: string, reachable: boolean|null, reason: string}>}
   */
  async function probePost(post: Post, deps: ProbeDeps = {}): Promise<ScanOutcome> {
    const probeImg = deps.image || probeImage;
    const probeVid = deps.video || probeVideo;
    const timeout = deps.timeout;
    const m = post?.media?.[0];
    const id = post?.id;
    if (!m) return { id, reachable: null, reason: "empty" };

    /* A video needs BOTH: the poster is what the feed shows, the file is what the player
       needs. Checking only the poster is the bug that marks every clip "fine". */
    if (m.kind === "video" || m.kind === "gif" || (m.sources && m.sources.length && m.kind !== "photo")) {
      const url = sourceUrl(m);
      /* hlsFirst: the player uses the playlist, so the mp4 ladder is a guess and a dead
         mp4 proves nothing. The poster is then the only witness; no poster is "no
         answer", never "dead". (Why: tests/unreachable.test.mjs.) */
      const playlistFirst = !!m.hls && (m.hlsFirst === true || !url);
      if (!url || playlistFirst) {
        const witness = m.poster || m.thumb || "";
        if (!witness) return { id, reachable: null, reason: "timeout" };
        const shot = await probeImg(witness, timeout);
        if (shot === true) return { id, reachable: true, reason: "ok" };
        if (shot === null) return { id, reachable: null, reason: "timeout" };
        return { id, reachable: false, reason: "missing" };
      }
      const ok = await probeVid(url, timeout);
      if (ok === true) return { id, reachable: true, reason: "ok" };
      if (ok === null) return { id, reachable: null, reason: "timeout" };
      return { id, reachable: false, reason: "missing" };
    }
    const src = m.url || (m.sources && m.sources[0] && m.sources[0].url) || "";
    if (!src) return { id, reachable: false, reason: "empty" };
    const ok = await probeImg(src, timeout);
    if (ok === null) return { id, reachable: null, reason: "timeout" };
    return { id, reachable: !!ok, reason: ok ? "ok" : "missing" };
  }

  /**
   * Probe many posts with limited concurrency, cancellable, reporting progress.
   *
   * @param {Array} posts
   * @param {{concurrency?: number, onProgress?: Function, signal?: {cancelled: boolean}, deps?: object}} opts
   * @returns {Promise<{checked: number, results: Array, cancelled: boolean}>}
   */
  async function scan(posts: Post[], opts: { concurrency?: number; signal?: { cancelled: boolean }; onProgress?: (done: number, total: number, dead: number) => void; deps?: ProbeDeps } = {}): Promise<ScanRun> {
    const list = posts || [];
    const concurrency = Math.max(1, Math.min(opts.concurrency || 6, 12));
    const results: ScanOutcome[] = [];
    let cursor = 0;
    let done = 0;
    let dead = 0;   /* a counter, not results.filter() per tick: that was O(n²) */
    const cancelled = (): boolean => !!opts.signal && opts.signal.cancelled === true;
    async function worker(): Promise<void> {
      while (!cancelled() && cursor < list.length) {
        const post = list[cursor++];
        let r: ScanOutcome;
        try {
          r = await probePost(post, opts.deps || {});
        } catch (err) {
          r = { id: post?.id, reachable: null, reason: "error", error: String((err as Error)?.message || err) };
        }
        results.push(r);
        done++;
        if (r.reachable === false) dead++;
        opts.onProgress?.(done, list.length, dead);
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
    return { checked: done, results, cancelled: cancelled() };
  }

  return { probeImage, probeVideo, probePost, sourceUrl, scan, TIMEOUT };
});
