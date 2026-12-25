/* infra.media.player — PlayerEnginePort.
   Attaches a media item to a <video>: tries MP4 sources best-first with a
   per-element failure ladder; when they all fail (or the item is HLS-only) it
   falls back to hls.js (vendor/hls.min.js) or native HLS (Safari).

   Policy choices live in app.playback; this module only knows how to get bytes
   into a <video>. */
XR.define("infra.media.player", ["app.ports.mediaResolver", "app.ports.mediaPrefetch"], function (resolver: MediaResolverPort, prefetch: MediaPrefetchPort) {
  "use strict";
  const registry = new WeakMap<HTMLVideoElement, PlayerRecord>();
  const MAX_BITRATE_ON_SAVE_DATA = 2_500_000;

  const saveData = (): boolean => !!(navigator.connection && navigator.connection.saveData);
  const nativeHls = (video: HTMLVideoElement): boolean => !!video.canPlayType && video.canPlayType("application/vnd.apple.mpegurl") !== "";
  const hlsJs = (): HlsApi | null => (typeof window !== "undefined" && window.Hls && window.Hls.isSupported?.()) ? (window.Hls as HlsApi) : null;
  let hlsLoading: Promise<HlsApi | null> | null = null;

  /** hls.js is a 415 KB optional vendor; don't fetch or parse it unless an item needs it. */
  function loadHls(): Promise<HlsApi | null> {
    const ready = hlsJs();
    if (ready || (typeof window !== "undefined" && window.Hls)) return Promise.resolve(ready);
    if (hlsLoading) return hlsLoading;
    const src = typeof window !== "undefined" ? window.XREELS_MANIFEST?.vendor?.find((f) => /hls\.min\.js$/i.test(f)) : "";
    if (!src || typeof document === "undefined") return Promise.resolve(null);
    hlsLoading = new Promise<HlsApi | null>((resolve) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve(hlsJs());
      script.onerror = () => {
        const errors = window.XREELS_LOAD_ERRORS;
        if (Array.isArray(errors)) errors.push({ file: src, message: "failed to load" });
        hlsLoading = null;
        resolve(null);
      };
      document.head.appendChild(script);
    });
    return hlsLoading;
  }

  function startHls(video: HTMLVideoElement, url: string, rec: PlayerRecord): boolean {
    const Hls = hlsJs();
    if (Hls) {
      rec.hls = new Hls({ enableWorker: false, lowLatencyMode: false, maxBufferLength: 30, backBufferLength: 10, capLevelToPlayerSize: true, startLevel: -1 });
      rec.hls.loadSource(url);
      rec.hls.attachMedia(video);
      rec.hlsRetries = 0;
      rec.hls.on(Hls.Events.ERROR, (_: unknown, data: HlsErrorData) => {
        if (!data.fatal) return;
        const giveUp = () => {
          try { rec.hls?.destroy(); } catch { /* ignore */ }
          rec.hls = null;
          if (rec.hlsFirst && rec.idx < rec.sources.length) return hlsFailed(video, rec, false);
          video.dispatchEvent(new CustomEvent("xr:unplayable", { detail: { reason: data.details || data.type, url: rec.hlsUrl || "" } }));
        };
        if ((rec.hlsRetries = (rec.hlsRetries || 0) + 1) > 2) return giveUp();
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) setTimeout(() => rec.hls && rec.hls.loadSource(rec.hlsUrl), 800 * (rec.hlsRetries || 0));  // startLoad() is a no-op until a manifest has loaded — a failed manifest must be re-requested wholesale
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) rec.hls!.recoverMediaError();
        else giveUp();
      });
      return true;
    }
    if (nativeHls(video)) { video.src = url; return true; }
    return false;
  }

  /* A source that is already in the warm cache plays from a blob: URL — no request, no
     spinner, and every byte present, so seeking inside it costs nothing. Falls back to the
     network URL when it is not cached (or the cache is off). */
  function playSource(video: HTMLVideoElement, s: MediaVariant): boolean {
    /* Not every element carries a dataset (a bare fake in a test, an exotic embed):
       fall back to a detached bag so the warm flag never throws. */
    const ds: DOMStringMap | Record<string, string> = video.dataset || ((video as any).dataset = {});
    const cached = prefetch && prefetch.blobUrl ? prefetch.blobUrl(s.url) : "";
    if (cached) {
      ds.warm = "1";
      video.src = cached;
      return true;
    }
    if (ds.warm) delete ds.warm;
    video.src = s.url;
    // Attachment must not launch a second whole-file download alongside native
    // streaming. The feed schedules neighbours; playback warms only after progress.
    return true;
  }

  /* HLS first for media flagged hlsFirst (Reddit: its sound is in the playlist), otherwise after
     the listed sources. Every other item keeps the original order. */
  function tryNext(video: HTMLVideoElement, rec: PlayerRecord, resumeAfterHls: boolean = false): boolean {
    if (rec.hlsFirst && rec.hlsUrl && !rec.triedHls) return tryHls(video, rec, resumeAfterHls);
    while (rec.idx < rec.sources.length) {
      const s = rec.sources[rec.idx++];
      if (saveData() && Number(s.bitrate) > MAX_BITRATE_ON_SAVE_DATA && rec.idx < rec.sources.length) continue;
      return playSource(video, s);
    }
    if (rec.hlsUrl && !rec.triedHls) return tryHls(video, rec, resumeAfterHls);
    rec.ready = Promise.resolve(false);
    video.dispatchEvent(new CustomEvent("xr:unplayable", { detail: { reason: "exhausted", url: rec.sources[Math.max(0, rec.idx - 1)]?.url || rec.hlsUrl || "" } }));
    return false;
  }

  function tryHls(video: HTMLVideoElement, rec: PlayerRecord, resumeAfterHls?: boolean): boolean {
    rec.triedHls = true;
    if (resumeAfterHls) rec.wantsPlay = true; // the resume happens on loadeddata, after the stream has data
    video.removeAttribute("src");
    if (startHls(video, rec.hlsUrl, rec)) return true;
    rec.awaitingHls = true;
    rec.ready = loadHls().then((Hls) => {
      if (registry.get(video) !== rec) return false;
      rec.awaitingHls = false;
      if (Hls && startHls(video, rec.hlsUrl, rec)) return true;
      return hlsFailed(video, rec, resumeAfterHls);
    }).catch(() => {
      if (registry.get(video) === rec) {
        rec.awaitingHls = false;
        return hlsFailed(video, rec, resumeAfterHls);
      }
      return false;
    });
    return true;
  }

  /* HLS did not start: hlsFirst media falls back to its silent MP4s; the rest report unplayable. */
  function hlsFailed(video: HTMLVideoElement, rec: PlayerRecord, resumeAfterHls?: boolean): boolean {
    if (resumeAfterHls) rec.wantsPlay = true;
    if (rec.hlsFirst && rec.idx < rec.sources.length) {
      return tryNext(video, rec, false);
    }
    video.dispatchEvent(new CustomEvent("xr:unplayable", { detail: { reason: "exhausted", url: rec.sources[Math.max(0, rec.idx - 1)]?.url || rec.hlsUrl || "" } }));
    return false;
  }

  function attach(video: HTMLVideoElement, media: Media, opts: { localDir?: string } = {}): PlayerRecord {
    detach(video);
    const rec: PlayerRecord = { sources: resolver.sources(media, opts), idx: 0, hls: null, hlsUrl: resolver.hls ? resolver.hls(media) : media.hls || "", hlsFirst: !!media.hlsFirst, triedHls: false, ready: null, media };
    /* A failing source must not kill playback intent. Swapping src aborts the pending
       play() promise — Chrome rejects it with AbortError and pauses the element before
       the error even reaches this listener — so a resume issued synchronously after the
       swap is lost. The intent is taken from the play event (which fires while the
       element is still unpaused) and the play is re-issued when the next source has data. */
    rec.onError = () => {
      const err = video.error;
      // MEDIA_ERR_ABORTED (1) is caused by our own src swaps; ignore it.
      if (err && err.code === 1) return;
      const t = video.currentTime;
      if (tryNext(video, rec, rec.wantsPlay)) {
        if (t > 0) video.addEventListener("loadedmetadata", () => { try { video.currentTime = t; } catch { /* ignore */ } }, { once: true });
      }
    };
    rec.onPlay = () => { rec.wantsPlay = true; };
    rec.onResumeReady = () => {
      if (!rec.wantsPlay || !video.paused) return;
      rec.wantsPlay = false;
      video.play().catch(() => { /* the play control is the manual fallback */ });
    };
    rec.onPlaying = () => { rec.wantsPlay = true; };
    rec.onPause = () => { if (!video.error) rec.wantsPlay = false; };
    rec.onEnded = () => { rec.wantsPlay = false; };
    video.addEventListener("error", rec.onError as EventListener);
    video.addEventListener("play", rec.onPlay);
    video.addEventListener("loadeddata", rec.onResumeReady);
    video.addEventListener("playing", rec.onPlaying);
    video.addEventListener("pause", rec.onPause);
    video.addEventListener("ended", rec.onEnded);
    registry.set(video, rec);
    tryNext(video, rec);
    return rec;
  }
  function detach(video: HTMLVideoElement): void {
    const rec = registry.get(video);
    if (!rec) return;
    video.removeEventListener("error", rec.onError as EventListener);
    video.removeEventListener("play", rec.onPlay as EventListener);
    video.removeEventListener("loadeddata", rec.onResumeReady as EventListener);
    video.removeEventListener("playing", rec.onPlaying as EventListener);
    video.removeEventListener("pause", rec.onPause as EventListener);
    video.removeEventListener("ended", rec.onEnded as EventListener);
    if (rec.hls) { try { rec.hls.destroy(); } catch { /* ignore */ } }
    registry.delete(video);
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch { /* ignore */ }
  }
  /* Adopt an element that is still attached — the video pool keeps the source, the
     decoder and the buffered ranges alive, so re-attaching would throw all three away
     (attach() begins with detach(), which clears src and calls load()).
     Returns the live record, or null when the element was never attached or was
     detached behind our back. */
  function reuse(video: HTMLVideoElement): PlayerRecord | null {
    const rec = registry.get(video);
    if (!rec) return null;
    /* A record whose element lost its source (iOS evicts aggressively under memory
       pressure) is not reusable, whatever the registry says. */
    const hasSource = rec.hls ? true : !!(rec.sources && rec.sources[rec.idx - 1]);
    if (!hasSource) return null;
    return rec;
  }
  const currentSource = (video: HTMLVideoElement): MediaVariant | null => { const rec = registry.get(video); return rec ? (rec.hls ? { url: rec.hlsUrl, type: "hls" } : rec.sources[rec.idx - 1] || null) : null; };

  return { attach, detach, reuse, currentSource, canHls: (): boolean => !!hlsJs() };
});
