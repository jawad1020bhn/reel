/* features.watch.cell — renders one post as a full-screen cell for the Watch feed.
   createCell(post, env) → { el, post, activate(), deactivate(), destroy(), fit(mode), carousel: {next, prev}|null, seekBy(s), togglePlay(), handle }
   env: { playback, media, prefs, catalog, onEnded(), onVideoEnded(), onProgress(t,d), onTap(), onOpenCreator(u), onTag(t), onUnplayable(), fitMode(), onZoomChange(zoomed, el) } */
XR.define("features.watch.cell", ["ui.dom", "ui.icons", "ui.widgets", "ui.menu", "ui.mediaFeedback", "ui.transport", "ui.zoomGesture", "ui.videoPool", "core.display.fit", "core.display.ambient", "core.util", "core.events", "core.domain.events", "core.domain.model"], function (dom: DomModule, icons: IconsModule, W: WidgetsModule, menu: MenuModule, mediaFeedback: MediaFeedbackModule, transport: TransportModule, zoomGesture: ZoomGestureModule, videoPool: VideoPoolModule, Fit: FitModule, Ambient: AmbientModule, util: UtilModule, events: { bus: EventBus }, EV: EventsModule, model: ModelModule) {
  "use strict";
  const h = dom.h;

  function createCell(post: Post, env: CellEnv): CellApi {
    const { playback, media, prefs } = env;
    const kind = env.catalog.ctx.kindOf(post);
    const isCarousel = post.media.length > 1;
    const el = h("section.cell", { inert: true, "aria-hidden": "true", class: `cell-${kind}`, dataset: { id: post.id } });
    const stage = h("div.cell-stage");
    el.appendChild(stage);
    interface Slide { el: HTMLElement; media: Media; hd: PlaybackHandle | null; target: HTMLImageElement | HTMLVideoElement | null }
    let handle: PlaybackHandle | null = null;
    const slides: Slide[] = [];
    let slideIndex = 0;
    let imageTimer: ReturnType<typeof setTimeout> | 0 = 0;
    let active = false, destroyed = false;
    let carousel: CellCarousel | null = null;
    const feedbacks = new Map<HTMLImageElement | HTMLVideoElement, MediaFeedbackHandle>();
    const frameCleanups: Array<() => void> = [];
    let selectedMediaEl: HTMLImageElement | HTMLVideoElement | null = null;
    let zoomCtl: ZoomGestureHandle | null = null;   // bound pinch/double-tap on the visible still
    const failedVideos = new WeakSet<HTMLVideoElement>();
    let scrubbing = false, resumeAfterSeek = false;
    let scrollT: ReturnType<typeof setTimeout> | 0 = 0;
    /* <video> → media id, so destroy() can return a warm decoder to the pool */
    const pointerOwners = new Map<HTMLVideoElement, string>();
    const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    /* The one shared playhead. Watch skins it (`.cell-bar`) and hands it the feed's
       own meaning for each control; the markup, the 44px drag band and the
       one-seek-per-frame coalescing live in ui.transport, not here. */
    const bar = transport.makeTransport({
      kind: "cell", cls: "cell-bar", menu: true,
      speed: playback.speed || 1,
      getCurrentTime: () => handle?.video?.currentTime || 0,
      getDuration: () => duration(),
      onTogglePlay: () => handle?.toggle(),
      onSeek: (t) => { if (handle && !destroyed) handle.seek(t); },
      onScrub: (on) => {
        /* a drag pauses the clip so the frame under the fingers is the frame
           you get; releasing resumes only a clip that was playing */
        scrubbing = on;
        el.classList.toggle("is-scrubbing", on);
        if (!handle) return;
        if (on) { resumeAfterSeek = !handle.video.paused; handle.pause(); }
        else { if (resumeAfterSeek && active && !destroyed) handle.play(); resumeAfterSeek = false; }
      },
      onSpeed: (btn) => menu.open(btn,
        SPEEDS.map((rate) => ({ label: rate === 1 ? "Normal · 1×" : rate + "×", checked: playback.speed === rate, run: () => playback.setSpeed(rate) })),
        { title: "Playback speed" }),
    });
    const offPlayback = events.bus.on(EV.PLAYBACK_CHANGED, syncControls);

    function duration(): number {
      const d = handle?.video.duration || handle?.media.duration || 0;
      return Number.isFinite(d) && d > 0 ? d : 0;
    }
    function syncControls(): void {
      const video = handle?.video;
      const failed = (selectedMediaEl ? feedbacks.get(selectedMediaEl)?.state.failed : false) || (!!video && failedVideos.has(video));
      const playing = !!video && !video.paused && !video.ended;
      bar.el.hidden = !video;          // a still has no playhead; the clip brings it back
      el.classList.toggle("is-unplayable", failed);
      el.classList.toggle("is-paused", active && !!video && video.paused && !failed);
      bar.setEnabled(!failed);
      bar.setPlaying(playing);
      bar.setSpeed(playback.speed || 1);
    }

    /* ------------------------------------------------------------- media -- */
    function syncFeedback(): void {
      for (const [target, feedback] of feedbacks) feedback.setActive(active && !!selectedMediaEl && target === selectedMediaEl);
    }
    function addFeedback(target: HTMLImageElement | HTMLVideoElement, imageMedia: Media | null = null): MediaFeedbackHandle {
      const feedback = mediaFeedback.create(target, {
        image: !!imageMedia, fallback: imageMedia ? media.poster(imageMedia, 1200) : "",
        failureClass: "cell-unplayable", actionsClass: "cell-unplayable-actions",
        retry: () => env.onRetry?.(post), next: () => env.onNext?.(),
        open: () => env.onOpenX?.(post), openLabel: `Open on ${model.platformLabel(post)}`,
        hide: () => env.onHide?.(post),
        onChange(state) {
          if (!active || target !== selectedMediaEl) return;
          el.classList.toggle("has-media-feedback", state.phase !== "idle");
          if (target.tagName === "VIDEO") { const vid = target as HTMLVideoElement; if (state.failed) failedVideos.add(vid); else failedVideos.delete(vid); }
          syncControls();
        },
      });
      feedbacks.set(target, feedback); stage.appendChild(feedback.el);
      return feedback;
    }
    function videoNode(m: Media, { primary = true }: { primary?: boolean } = {}): { video: HTMLVideoElement; hd: PlaybackHandle; poster: HTMLImageElement } {
      /* Reuse a decoder already attached to this clip: `take` returns the element warm, so
       a swipe back skips element creation, codec negotiation and the first-frame wait.
       The pool owns it — it is moved, not cloned, and destroy() hands it back with keep().
       Any video with a stable media id may pool, carousel slides included: keep() and
       take() must agree, or a slot is never reclaimed. */
      const warm = m.id ? videoPool.take(m.id) : null;
      if (warm) el.classList.add("is-pooled");
      const video = warm ? warm.el : h("video.cell-video", { preload: "none", disablePictureInPicture: true, controlsList: "nodownload" });
      if (warm) {
        /* Restore the presentation the pooled element lost when it was parked: its size
           classes were stripped on the way into the pool, and it must be visible again. */
        video.classList.add("cell-video");
        video.classList.remove("pool-video");
        delete video.dataset.pooled;
        video.removeAttribute("style");
      }
      const hd = playback.wire(video, m, {
        preload: "metadata",
        loop: prefs.get("loopShorts") && m.duration > 0 && m.duration <= 60 && !(isCarousel),
        onEnded: () => { if (!video.loop) env.onVideoEnded?.(); },
        onProgress: (t, d) => { if (handle !== hd) return; if (!scrubbing) updateProgress(t, d); env.onProgress?.(t, d); },
      });
      // Keep a separate still until a frame has actually reached the compositor.
      // Native posters may disappear as soon as play() starts, before pixels arrive.
      /* Not `loading="lazy"`: the window keeps a neighbour warm on purpose, and a lazy
         poster would defer exactly until the swipe reveals it — a black frame on arrival.
         So: async decode, `low` fetch priority, raised by activate() (see raisePoster). */
      const poster = h("img.cell-frame-poster", { src: media.poster(m, 900), alt: "", "aria-hidden": "true", draggable: false, decoding: "async", fetchpriority: "low" });
      let frameId = 0, fallbackFrame = 0;
      function cancelFrame() {
        if (frameId) video.cancelVideoFrameCallback?.(frameId);
        cancelAnimationFrame(fallbackFrame); frameId = fallbackFrame = 0;
      }
      function revealFrame() {
        frameId = fallbackFrame = 0;
        if (destroyed || !active || handle !== hd || video.paused || video.readyState < 2) return;
        poster.hidden = true;
      }
      poster.addEventListener("error", () => { poster.hidden = true; });
      /* The decoder's own dimensions, which is the only source that cannot be stale.
         `loadedmetadata` fires as soon as the header is parsed — before the first frame is
         presented — and `resize` again if the stream switches rendition. Neither reflows
         anything: they only re-decide object-fit on a box whose size is fixed. */
      const onShape = () => { if (handle === hd) noteShape(video, m); };
      video.addEventListener("loadedmetadata", onShape);
      video.addEventListener("resize", onShape);
      frameCleanups.push(() => {
        video.removeEventListener("loadedmetadata", onShape);
        video.removeEventListener("resize", onShape);
      });
      video.addEventListener("playing", () => {
        if (!active || handle !== hd) return;
        cancelFrame();
        if (video.requestVideoFrameCallback) frameId = video.requestVideoFrameCallback(revealFrame);
        else fallbackFrame = requestAnimationFrame(() => { fallbackFrame = requestAnimationFrame(revealFrame); });
        el.classList.remove("is-paused"); syncControls(); env.onPlayState?.(true, el);
      });
      video.addEventListener("pause", cancelFrame);
      const resetFrame = () => { cancelFrame(); poster.hidden = false; };
      video.addEventListener("emptied", resetFrame);
      frameCleanups.push(cancelFrame);
      video.addEventListener("pause", () => { if (active) el.classList.add("is-paused"); syncControls(); env.onPlayState?.(false, el); });
      video.addEventListener("play", () => { el.classList.remove("is-paused"); syncControls(); });
      const metadata = () => { if (handle === hd) { updateProgress(video.currentTime, duration()); syncControls(); } };
      video.addEventListener("loadedmetadata", metadata);
      video.addEventListener("durationchange", metadata);
      video.addEventListener("progress", () => { try { if (handle === hd && video.buffered.length && Number.isFinite(video.duration) && video.duration > 0) bar.setBuffer(video.buffered.end(video.buffered.length - 1) / video.duration); } catch { /* not buffered yet */ } });
      video.addEventListener("xr:unplayable", () => {
        failedVideos.add(video);
        if (handle !== hd) return;
        syncControls();
        /* keep the frame's poster as a still so the stage reads as a lost clip,
           not a hole in the layout */
        if (!stage.querySelector(".cell-still")) {
          const still = media.poster(m, 1400);
          if (still) stage.appendChild(h("img.cell-still", { src: still, alt: m.alt || "", "aria-hidden": "true", draggable: false }));
        }
        env.onUnplayable?.(post, m);
      });
      /* The silent-video path: Reddit blocked every audio candidate, playback continues muted. */
      video.addEventListener("xr:audio-unavailable", () => {
        if (handle !== hd) return;
        el.classList.add("is-quiet");
        if (!stage.querySelector(".cell-quiet")) {
          stage.appendChild(h("button.cell-quiet", { type: "button", title: "Open on Reddit for sound", onclick: (e: MouseEvent) => { e.stopPropagation(); env.onOpenX?.(post); } },
            icons.icon("mute", 14), h("span", "Audio unavailable — playing without sound")));
        }
      });
      if (primary) { handle = hd; selectedMediaEl = video; }
      addFeedback(video);
      /* the pool needs to know which clip this element is bound to when it is handed back */
      if (m.id) pointerOwners.set(video, m.id);
      return { video, hd, poster };
    }
    function imageNode(m: Media, primary = true): HTMLImageElement {
      const img = h("img.cell-img", { src: media.full(m), alt: m.alt || "", draggable: false, decoding: "async" });
      if (primary) { selectedMediaEl = img; bindZoom(img); }
      addFeedback(img, m);
      return img;
    }
    /* A still in the feed is inspectable exactly like one in the Viewer: pinch,
       double-tap, pan, ⌘-wheel. While zoomed, the feed's swipe stands down so
       inspecting a screenshot never flips to the next post. */
    function bindZoom(img: HTMLImageElement): void {
      unbindZoom();
      zoomCtl = zoomGesture.bindZoomGesture({
        img,
        surface: stage,
        onZoomChange: (state, zoomed) => {
          el.classList.toggle("is-zoomed", zoomed);
          env.onZoomChange?.(zoomed, el);
        },
        isZoomedOut: () => !active || destroyed,
      });
    }
    function unbindZoom(): void {
      if (!zoomCtl) return;
      zoomCtl.destroy();
      zoomCtl = null;
      el.classList.remove("is-zoomed");
    }
    /* Edition 05 ambient field: the blurred poster backdrop is gone. One tiny
       sample per artwork (cached in core.display.ambient) tints the field behind
       the contained media; a CORS failure simply leaves the obsidian default. */
    function backdrop(m: Media): HTMLElement {
      const el = h("div.cell-bg", { "aria-hidden": "true" });
      const key = post.id + ":" + m.id;
      const hit = Ambient.recall(key);
      if (hit) el.style.setProperty("--ambient", hit);
      else {
        try {
          const im = new Image();
          im.crossOrigin = "anonymous";
          im.onload = () => {
            try {
              const c = document.createElement("canvas"); c.width = 8; c.height = 8;
              const x = c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
              x.drawImage(im, 0, 0, 8, 8);
              el.style.setProperty("--ambient", Ambient.ambientFor(key, x.getImageData(0, 0, 8, 8).data));
            } catch { /* tainted canvas: keep the default field */ }
          };
          im.src = media.poster(m, 120);
        } catch { /* no sampling available: keep the default field */ }
      }
      return el;
    }

    const fitBox = (m: Media): HTMLElement => h("div.cell-fit", { style: { "--ar": (m.aspect || 1).toFixed(4) } });
    /* A failed poster needs a visible fallback; it does not prove the post was deleted. */
    function probePoster(url: string): void { if (!url) return; const probe = new Image(); probe.onerror = () => el.classList.add("is-posterless"); probe.src = url; }

    if (!isCarousel) {
      const m = post.media[0];
      stage.appendChild(backdrop(m));
      const box = fitBox(m);
      if (m.kind === "photo") box.appendChild(imageNode(m));
      else { const { video, poster } = videoNode(m); video.poster = media.poster(m, 900); box.append(video, poster); probePoster(media.poster(m, 300)); }
      stage.appendChild(box);
      if (m.kind !== "photo") { stage.appendChild(h("div.cell-pauseglyph", icons.icon("play", 44, { filled: true }))); }
    } else {
      /* carousel: horizontal snap scroller of slides; only the visible slide's video plays */
      const scroller = h("div.carousel", { tabindex: "-1" });
      post.media.forEach((m, i) => {
        const slide = h("div.carousel-slide", { dataset: { index: String(i) } });
        slide.appendChild(backdrop(m));
        const box = fitBox(m);
        let hd = null;
        if (m.kind === "photo") box.appendChild(imageNode(m, i === 0));
        else { const v = videoNode(m, { primary: i === 0 }); v.video.poster = media.poster(m, 900); box.append(v.video, v.poster); hd = v.hd; }
        slide.appendChild(box);
        scroller.appendChild(slide);
        slides.push({ el: slide, media: m, hd, target: box.querySelector("video, img") });
      });
      stage.appendChild(scroller);
      const dots = h("div.carousel-dots", post.media.map((_, i) => h("i", { class: i === 0 ? "on" : "" })));
      const counter = h("span.badge.badge-dark.carousel-counter", `1 / ${post.media.length}`);
      stage.appendChild(dots); stage.appendChild(counter);
      stage.appendChild(h("button.carousel-arrow.carousel-prev", { "aria-label": "Previous image", onclick: (e: MouseEvent) => { e.stopPropagation(); api.carousel?.prev(); } }, icons.icon("chevronLeft", 24)));
      stage.appendChild(h("button.carousel-arrow.carousel-next", { "aria-label": "Next image", onclick: (e: MouseEvent) => { e.stopPropagation(); api.carousel?.next(); } }, icons.icon("chevronRight", 24)));
      if (slides.some((s) => s.hd)) { stage.appendChild(h("div.cell-pauseglyph", icons.icon("play", 44, { filled: true }))); }
      scroller.addEventListener("scroll", () => { clearTimeout(scrollT); scrollT = setTimeout(() => setSlide(Math.round(scroller.scrollLeft / scroller.clientWidth), false), 80); }, { passive: true });
      function setSlide(i: number, scroll = true): void {
        i = util.clamp(i, 0, slides.length - 1);
        if (scroll) scroller.scrollTo({ left: i * scroller.clientWidth, behavior: document.documentElement.dataset.motion === "reduce" ? "auto" : "smooth" });
        if (i === slideIndex && handle === (slides[i].hd || null)) return;
        bar.abort(); scrubbing = false; clearTimeout(imageTimer); zoomCtl?.reset();
        const prev = slides[slideIndex];
        if (prev?.hd) prev.hd.deactivate();
        slideIndex = i;
        [...dots.children].forEach((d, k) => d.classList.toggle("on", k === i));
        counter.textContent = `${i + 1} / ${slides.length}`;
        handle = slides[i].hd || null;
        selectedMediaEl = slides[i].target;
        if (slides[i].media.kind === "photo" && slides[i].target?.tagName === "IMG") bindZoom(slides[i].target as HTMLImageElement);
        else unbindZoom();
        el.classList.remove("has-media-feedback");
        syncFeedback();
        bar.setTime(handle?.video.currentTime || 0, duration());
        bar.setBuffer(0);
        syncControls(); fit(env.fitMode());
        if (active && handle) { feedbacks.get(selectedMediaEl as HTMLVideoElement | HTMLImageElement)?.begin(); handle.activate(); }
      }
      carousel = { next: () => { if (slideIndex < slides.length - 1) setSlide(slideIndex + 1); else env.onCarouselEnd?.(); }, prev: () => { if (slideIndex > 0) setSlide(slideIndex - 1); else env.onCarouselStart?.(); }, get index() { return slideIndex; }, get length() { return slides.length; } };
    }

    /* ----------------------------------------------------------- overlay -- */
    const m0 = post.media[0];
    stage.appendChild(h("div.cell-gradient"));
    if (post.media.some((m) => m.kind !== "photo")) el.append(bar.el);
    syncControls();
    /* the shared bar owns the drawing; the cell only says what time it is */
    const updateProgress = (t: number, d: number): void => { if (!destroyed) bar.setTime(t, d); };

    /* -------------------------------------------------------------- fit -- */
    /* The shape the decoder actually delivers, which is not always the shape the metadata
       claimed: curated JSON omits width/height or carries a stale aspect. videoWidth/Height
       arrive with the metadata (before first paint) and again if the stream switches
       rendition. Only a meaningfully different ratio is believed — a rounding pixel is not
       news. */
    const measured = new Map<string, number>();   // media id → aspect read from the stream
    function measuredAspect(video: HTMLVideoElement | null): number {
      const w = Number(video?.videoWidth) || 0, h = Number(video?.videoHeight) || 0;
      return w > 0 && h > 0 ? w / h : 0;
    }
    function noteShape(v: HTMLVideoElement, m: Media): void {
      if (!m?.id) return;
      const aspect = measuredAspect(v);
      if (!aspect) return;
      /* Compare against the shape in force, not the stored one — that would latch: after one
         override, a rendition matching the original metadata could never clear it. */
      if (Math.abs(aspect - Fit.aspectOf(shapeOf(m))) < 0.02) return;
      measured.set(m.id, aspect);
      /* Re-resolve now that we know: the cell may be on screen, so this is the only
         moment the correction can reach the user's eyes. */
      fit(env.fitMode());
    }
    function shapeOf(m: Media): Media {
      const mine = m?.id ? measured.get(m.id) : 0;
      return mine ? { ...m, width: 0, height: 0, aspect: mine } : m;
    }
    function fit(mode: string): void {
      const m = isCarousel ? slides[slideIndex].media : m0;
      const shape = shapeOf(m);
      /* what the preference means for *this* item — one rule, shared with the Viewer */
      el.dataset.fit = Fit.resolve(mode, shape);
      /* The same two signals the Viewer publishes: a category for CSS and the numeric
         ratio. Under `auto` every shape but portrait resolves to one object-fit, so
         `data-fit` alone cannot report the measured ratio. */
      const aspect = Fit.aspectOf(shape);
      /* same thresholds as the Viewer, so one clip is categorised the same in both */
      el.dataset.aspect = !(aspect > 0) ? "unknown" : aspect < 0.85 ? "portrait" : aspect > 1.15 ? "landscape" : "square";
      el.style.setProperty("--ar", aspect.toFixed(4));
    }

    /* ---------------------------------------------------------- lifecycle -- */
    function activate(): void {
      if (destroyed) return;
      active = true;
      /* the poster under the active clip is the frame the user is looking at until the
         decoder presents: it should not sit behind the neighbour's in the queue */
      raisePoster();
      el.inert = false; el.removeAttribute("aria-hidden");
      el.classList.add("is-active");
      fit(env.fitMode());
      syncFeedback();
      if (handle) { feedbacks.get(selectedMediaEl as HTMLVideoElement | HTMLImageElement)?.begin(); handle.activate(); }
      else if (m0?.kind === "photo" || (isCarousel && !slides[slideIndex].hd)) {
        env.markSeen?.(post);
        const secs = Number(prefs.get("imageSeconds")) || 0;
        if (secs > 0) imageTimer = setTimeout(() => env.onEnded?.(), secs * 1000);
      }
      syncControls();
    }
    /* Only the primary poster matters: an album's slides are not shown until paged, and
       raising a dozen of them would be the opposite of the point. */
    function raisePoster(): void {
      const p = el.querySelector(".cell-frame-poster");
      if (p) p.setAttribute("fetchpriority", "high");
    }
    function deactivate(): void {
      active = false;
      zoomCtl?.reset();
      syncFeedback(); el.classList.remove("has-media-feedback");
      el.inert = true; el.setAttribute("aria-hidden", "true");
      bar.abort(); scrubbing = false; resumeAfterSeek = false; el.classList.remove("is-scrubbing");
      el.classList.remove("is-active", "is-paused");
      clearTimeout(imageTimer);
      /* Leave the aggressive preload behind with the gesture that asked for it: a cell
         that is merely in the window must not keep fetching. The attribute does not reset
         a media element, so whichever bytes were already fetched stay available. */
      if (handle && handle.video.preload === "auto") handle.video.preload = "metadata";
      if (handle) handle.deactivate();
      for (const s of slides) s.hd?.deactivate();
      syncControls();
    }
    /** Warm a neighbour — bytes and the first frame, not just bytes: attach here, stop at
     *  readyState 2, stay paused. That is what makes the swipe a compositor move. */
    function prepare(): void {
      if (!prefs.get("preload")) return;
      env.warm?.(post);
      /* Only the immediate neighbour, only a plain video, and never while it is playing. */
      if (!handle || active || destroyed) return;
      try {
        /* `preload="metadata"` stops at readyState 1, which is not a frame: decoding needs
           permission to fetch the first GOP. `auto` is what makes readyState 2 reachable,
           and it is scoped to this one neighbour — deactivate() puts it back. */
        handle.video.preload = "auto";
        handle.attach();
        /* readyState 2 (HAVE_CURRENT_DATA) means a frame is available to present. */
        if (handle.video.readyState < 2) {
          const v = handle.video;
          const done = () => { v.removeEventListener("loadeddata", done); v.removeEventListener("canplay", done); };
          v.addEventListener("loadeddata", done, { once: true });
          v.addEventListener("canplay", done, { once: true });
        }
      } catch { /* attach failure is not fatal: activate() retries through play() */ }
    }
    function destroy(): void {
      if (destroyed) return; destroyed = true;
      deactivate();
      offPlayback(); clearTimeout(scrollT); bar.destroy();
      for (const cleanup of frameCleanups) cleanup();
      for (const feedback of feedbacks.values()) feedback.destroy(); feedbacks.clear();
      unbindZoom();
      /* Hand decoders back warm: the element keeps its decoder, buffered ranges and
         negotiated codec, so returning to this post skips all of that. Only what the pool
         accepts is kept; everything else takes the destroy path. */
      const keepWarm = (v: HTMLVideoElement | null): boolean => {
        if (!v) return false;
        const mediaId = pointerOwners.get(v);
        if (!mediaId) return false;
        if (!videoPool.keep(mediaId, v)) return false;
        pointerOwners.delete(v);
        /* In the document but out of the cell: a detached <video> can be collected, and
           iPadOS has refused to decode off-document media. */
        v.classList.remove("cell-video");
        v.classList.add("pool-video");
        v.removeAttribute("style");
        poolHost().appendChild(v);
        return true;
      };
      const pooled = keepWarm(handle?.video || null);
      if (handle && !pooled) handle.destroy();
      else if (handle) handle.poolDetach?.();
      for (const s of slides) {
        /* On a carousel `handle` IS the visible slide's `hd`: settled above already, and a
           second poolDetach() on a destroyed handle is pointless. */
        if (!s.hd || s.hd === handle) continue;
        if (keepWarm(s.hd.video)) s.hd.poolDetach?.();
        else s.hd.destroy();
      }
      el.remove();
    }
    /* A single hidden host for pooled elements: present in the document (so the decoder is
       never collected) but out of flow, invisible and inert. */
    function poolHost(): HTMLElement {
      let host = document.getElementById("video-pool");
      if (!host) {
        host = h("div#video-pool", { "aria-hidden": "true", inert: "" });
        document.body.appendChild(host);
      }
      return host;
    }
    const api = {
      el, post, kind, isCarousel,
      get handle() { return handle; },
      get video() { return handle?.video || null; },
      carousel,
      activate, deactivate, prepare, destroy, fit,
      togglePlay(): void { if (handle) { handle.toggle(); } },
      /* the still under the fingers, if this cell shows one */
      get zoomed() { return !!zoomCtl?.zoomed(); },
      get zoomScale() { return zoomCtl ? zoomCtl.state().scale : 1; },
      zoomBy(factor: number): void { if (zoomCtl) { if (factor) zoomCtl.zoomBy(factor); else zoomCtl.reset(); } },
      zoomToggle(): void { zoomCtl?.toggle(); },
      zoomReset(): void { zoomCtl?.reset(); },
      seekBy(s: number): void { handle?.seekBy(s); },
      seekTo(t: number): void { handle?.seek(t); },
      setRate(r: number): void { if (handle) handle.video.playbackRate = r; },
    };
    return api;
  }
  return { createCell };
});
