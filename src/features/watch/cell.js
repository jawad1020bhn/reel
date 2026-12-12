/* features.watch.cell — renders one post as a full-screen cell for the Watch feed.
   createCell(post, env) → { el, post, activate(), deactivate(), destroy(), fit(mode), carousel: {next, prev}|null, seekBy(s), togglePlay(), handle }
   env: { playback, media, prefs, catalog, onEnded(), onVideoEnded(), onProgress(t,d), onTap(), onOpenCreator(u), onTag(t), onUnplayable(), fitMode(), onZoomChange(zoomed, el) } */
XR.define("features.watch.cell", ["ui.dom", "ui.icons", "ui.widgets", "ui.menu", "ui.mediaFeedback", "ui.transport", "ui.zoomGesture", "ui.videoPool", "core.display.fit", "core.util", "core.events", "core.domain.events", "core.domain.model"], function (dom, icons, W, menu, mediaFeedback, transport, zoomGesture, videoPool, Fit, util, events, EV, model) {
  "use strict";
  const h = dom.h;

  function createCell(post, env) {
    const { playback, media, prefs } = env;
    const kind = env.catalog.ctx.kindOf(post);
    const isCarousel = post.media.length > 1;
    const el = h("section.cell", { inert: true, "aria-hidden": "true", class: `cell-${kind}`, dataset: { id: post.id } });
    const stage = h("div.cell-stage");
    el.appendChild(stage);
    let handle = null, slides = [], slideIndex = 0, imageTimer = 0, active = false, destroyed = false, carousel = null;
    const feedbacks = new Map();
    const frameCleanups = [];
    let selectedMediaEl = null;
    let zoomCtl = null;           // bound pinch/double-tap on the visible still
    const failedVideos = new WeakSet();
    let scrubbing = false, resumeAfterSeek = false, scrollT = 0;
    /* <video> → media id, so destroy() can return a warm decoder to the pool */
    const pointerOwners = new Map();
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

    function duration() {
      const d = handle?.video.duration || handle?.media.duration || 0;
      return Number.isFinite(d) && d > 0 ? d : 0;
    }
    function syncControls() {
      const video = handle?.video;
      const failed = feedbacks.get(selectedMediaEl)?.state.failed || (!!video && failedVideos.has(video));
      const playing = !!video && !video.paused && !video.ended;
      bar.el.hidden = !video;          // a still has no playhead; the clip brings it back
      el.classList.toggle("is-unplayable", failed);
      el.classList.toggle("is-paused", active && !!video && video.paused && !failed);
      bar.setEnabled(!failed);
      bar.setPlaying(playing);
      bar.setSpeed(playback.speed || 1);
    }

    /* ------------------------------------------------------------- media -- */
    function syncFeedback() {
      for (const [target, feedback] of feedbacks) feedback.setActive(active && target === selectedMediaEl);
    }
    function addFeedback(target, imageMedia = null) {
      const feedback = mediaFeedback.create(target, {
        image: !!imageMedia, fallback: imageMedia ? media.poster(imageMedia, 1200) : "",
        failureClass: "cell-unplayable", actionsClass: "cell-unplayable-actions",
        retry: () => env.onRetry?.(post), next: () => env.onNext?.(),
        open: () => env.onOpenX?.(post), openLabel: `Open on ${model.platformLabel(post)}`,
        hide: () => env.onHide?.(post),
        onChange(state) {
          if (!active || target !== selectedMediaEl) return;
          el.classList.toggle("has-media-feedback", state.phase !== "idle");
          if (target.tagName === "VIDEO") { if (state.failed) failedVideos.add(target); else failedVideos.delete(target); }
          syncControls();
        },
      });
      feedbacks.set(target, feedback); stage.appendChild(feedback.el);
      return feedback;
    }
    function videoNode(m, { primary = true } = {}) {
      /* Reuse a decoder that is already attached to this clip.
         A swipe back to a post you just watched used to build a new <video>, re-negotiate
         the codec and wait for a first frame — for a clip the GPU had decoded seconds
         earlier. `take` returns that element warm (readyState >= 2 means a frame can be
         presented immediately). The element is owned by the pool, so it is moved into this
         cell's DOM rather than cloned, and it is NOT detached on destroy: `destroy` hands
         it back with pool.keep().
         Any video with a stable media id may pool, carousel slides included — keep() and
         take() must agree on that, or carousel elements would occupy pool slots that
         nothing ever reclaims. */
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
      /* Decoded off the main thread, and demonstrably at a lower priority than the clip that
         is on screen. `loading="lazy"` would be wrong here even though a neighbour's poster
         is off screen: the window keeps one post ahead warm on purpose, and a lazy poster
         would defer exactly until the swipe reveals it — a black frame at the moment of
         arrival. So: `async` decode, `low` fetch priority while the cell is a neighbour, and
         activate() raises it (see `raisePoster`). */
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
          stage.appendChild(h("button.cell-quiet", { type: "button", title: "Open on Reddit for sound", onclick: (e) => { e.stopPropagation(); env.onOpenX?.(post); } },
            icons.icon("mute", 14), h("span", "Audio unavailable — playing without sound")));
        }
      });
      if (primary) { handle = hd; selectedMediaEl = video; }
      addFeedback(video);
      /* the pool needs to know which clip this element is bound to when it is handed back */
      pointerOwners.set(video, m.id);
      return { video, hd, poster };
    }
    function imageNode(m, primary = true) {
      const img = h("img.cell-img", { src: media.full(m), alt: m.alt || "", draggable: false, decoding: "async" });
      if (primary) { selectedMediaEl = img; bindZoom(img); }
      addFeedback(img, m);
      return img;
    }
    /* A still in the feed is inspectable exactly like one in the Viewer: pinch,
       double-tap, pan, ⌘-wheel. While zoomed, the feed's swipe stands down so
       inspecting a screenshot never flips to the next post. */
    function bindZoom(img) {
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
    function unbindZoom() {
      if (!zoomCtl) return;
      zoomCtl.destroy();
      zoomCtl = null;
      el.classList.remove("is-zoomed");
    }
    function backdrop(m) { const src = media.poster(m, 300); return h("div.cell-bg", { style: { backgroundImage: `url("${src}")` } }); }

    const fitBox = (m) => h("div.cell-fit", { style: { "--ar": (m.aspect || 1).toFixed(4) } });
    /* A failed poster needs a visible fallback; it does not prove the post was deleted. */
    function probePoster(url) { if (!url) return; const probe = new Image(); probe.onerror = () => el.classList.add("is-posterless"); probe.src = url; }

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
        const slide = h("div.carousel-slide", { dataset: { index: i } });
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
      stage.appendChild(h("button.carousel-arrow.carousel-prev", { "aria-label": "Previous image", onclick: (e) => { e.stopPropagation(); api.carousel.prev(); } }, icons.icon("chevronLeft", 24)));
      stage.appendChild(h("button.carousel-arrow.carousel-next", { "aria-label": "Next image", onclick: (e) => { e.stopPropagation(); api.carousel.next(); } }, icons.icon("chevronRight", 24)));
      if (slides.some((s) => s.hd)) { stage.appendChild(h("div.cell-pauseglyph", icons.icon("play", 44, { filled: true }))); }
      scroller.addEventListener("scroll", () => { clearTimeout(scrollT); scrollT = setTimeout(() => setSlide(Math.round(scroller.scrollLeft / scroller.clientWidth), false), 80); }, { passive: true });
      function setSlide(i, scroll = true) {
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
        if (slides[i].media.kind === "photo" && slides[i].target?.tagName === "IMG") bindZoom(slides[i].target);
        else unbindZoom();
        el.classList.remove("has-media-feedback");
        syncFeedback();
        bar.setTime(handle?.video.currentTime || 0, duration());
        bar.setBuffer(0);
        syncControls(); fit(env.fitMode());
        if (active && handle) { feedbacks.get(selectedMediaEl)?.begin(); handle.activate(); }
      }
      carousel = { next: () => { if (slideIndex < slides.length - 1) setSlide(slideIndex + 1); else env.onCarouselEnd?.(); }, prev: () => { if (slideIndex > 0) setSlide(slideIndex - 1); else env.onCarouselStart?.(); }, get index() { return slideIndex; }, get length() { return slides.length; } };
    }

    /* ----------------------------------------------------------- overlay -- */
    const m0 = post.media[0];
    stage.appendChild(h("div.cell-gradient"));
    if (post.media.some((m) => m.kind !== "photo")) el.append(bar.el);
    syncControls();
    /* the shared bar owns the drawing; the cell only says what time it is */
    const updateProgress = (t, d) => { if (!destroyed) bar.setTime(t, d); };

    /* -------------------------------------------------------------- fit -- */
    /* The shape actually delivered by the decoder, which is not always the shape the
       metadata claimed. Curated JSON routinely omits width/height or carries a stale
       aspect, and a wrong ratio is exactly what produced the crop/letterbox bug in the
       other direction. A `<video>` reports videoWidth/videoHeight once metadata arrives
       (before first paint, so the first frame is already fitted correctly), and again if
       the stream swaps to another rendition mid-playback.
       A ratio is only trusted when the file is meaningfully wider or taller than the
       stored one; a one-pixel rounding difference is not news. */
    const measured = new Map();          // media id → aspect read from the stream
    function measuredAspect(video) {
      const w = Number(video?.videoWidth) || 0, h = Number(video?.videoHeight) || 0;
      return w > 0 && h > 0 ? w / h : 0;
    }
    function noteShape(v, m) {
      if (!m?.id) return;
      const aspect = measuredAspect(v);
      if (!aspect) return;
      /* Compare against the shape in force, not the stored one. Comparing with the stored
         value would latch: after one override, a later rendition that agrees with the
         original metadata could never clear it. */
      if (Math.abs(aspect - Fit.aspectOf(shapeOf(m))) < 0.02) return;
      measured.set(m.id, aspect);
      /* Re-resolve now that we know: the cell may be on screen, so this is the only
         moment the correction can reach the user's eyes. */
      fit(env.fitMode());
    }
    function shapeOf(m) {
      const mine = m?.id ? measured.get(m.id) : 0;
      return mine ? { ...m, width: 0, height: 0, aspect: mine } : m;
    }
    function fit(mode) {
      const m = isCarousel ? slides[slideIndex].media : m0;
      const shape = shapeOf(m);
      /* what the preference means for *this* item — one rule, shared with the Viewer */
      el.dataset.fit = Fit.resolve(mode, shape);
      /* The exposed shape, the same two signals the Viewer publishes: a category for CSS
         and the numeric ratio for anything that wants to size against it. Without this the
         measured ratio would be unobservable — and under `auto` every shape except portrait
         resolves to the same object-fit, so `data-fit` alone cannot report it. */
      const aspect = Fit.aspectOf(shape);
      /* same thresholds as the Viewer, so one clip is categorised the same in both */
      el.dataset.aspect = !(aspect > 0) ? "unknown" : aspect < 0.85 ? "portrait" : aspect > 1.15 ? "landscape" : "square";
      el.style.setProperty("--ar", aspect.toFixed(4));
    }

    /* ---------------------------------------------------------- lifecycle -- */
    function activate() {
      if (destroyed) return;
      active = true;
      /* the poster under the active clip is the frame the user is looking at until the
         decoder presents: it should not sit behind the neighbour's in the queue */
      raisePoster();
      el.inert = false; el.removeAttribute("aria-hidden");
      el.classList.add("is-active");
      fit(env.fitMode());
      syncFeedback();
      if (handle) { feedbacks.get(selectedMediaEl)?.begin(); handle.activate(); }
      else if (m0?.kind === "photo" || (isCarousel && !slides[slideIndex].hd)) {
        env.markSeen?.(post);
        const secs = Number(prefs.get("imageSeconds")) || 0;
        if (secs > 0) imageTimer = setTimeout(() => env.onEnded?.(), secs * 1000);
      }
      syncControls();
    }
    /* Only the primary poster matters: an album's slides are not shown until paged, and
       raising a dozen of them would be the opposite of the point. */
    function raisePoster() {
      const p = el.querySelector(".cell-frame-poster");
      if (p) p.setAttribute("fetchpriority", "high");
    }
    function deactivate() {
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
    /** Warm a neighbour.
     *
     * Fetching the bytes is only half of it — the old version did that and nothing else
     * (README.md §2, performance rules, explains why: attaching metadata to every off-screen cell used to
     * start HLS setup and compete with the clip that is playing). The missing half is that
     * the FIRST FRAME was still negotiated after the swipe. So: attach the source here,
     * stop at readyState 2, and stay paused. The decoder is then warm, which is what makes
     * the swipe a compositor move.
     */
    function prepare() {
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
    function destroy() {
      if (destroyed) return; destroyed = true;
      deactivate();
      offPlayback(); clearTimeout(scrollT); bar.destroy();
      for (const cleanup of frameCleanups) cleanup();
      for (const feedback of feedbacks.values()) feedback.destroy(); feedbacks.clear();
      unbindZoom();
      /* Hand decoders back warm instead of destroying them.
         This is the other half of the pool: the element keeps its decoder, its buffered
         ranges and (crucially) its negotiated codec, so coming back to this post skips
         element creation, source attach, codec negotiation and decoder init entirely.
         Only elements the pool accepts are kept — everything else takes the old path. */
      const keepWarm = (v) => {
        if (!v) return false;
        const mediaId = pointerOwners.get(v);
        if (!mediaId) return false;
        if (!videoPool.keep(mediaId, v)) return false;
        pointerOwners.delete(v);
        /* Leave the node in the document but out of the cell: a detached <video> can be
           collected, and iPadOS has historically refused to decode off-document media.
           A paused, hidden element in a pool host is both alive and invisible. */
        v.classList.remove("cell-video");
        v.classList.add("pool-video");
        v.removeAttribute("style");
        poolHost().appendChild(v);
        return true;
      };
      const pooled = keepWarm(handle?.video);
      if (handle && !pooled) handle.destroy();
      else if (handle) handle.poolDetach?.();
      for (const s of slides) {
        /* On a carousel `handle` IS the visible slide's `hd`; it is already settled above,
           and touching it again would be a second poolDetach() on a handle whose
           `destroyed` flag is set. Correct, but pointless. */
        if (!s.hd || s.hd === handle) continue;
        if (keepWarm(s.hd.video)) s.hd.poolDetach?.();
        else s.hd.destroy();
      }
      el.remove();
    }
    /* A single hidden host for pooled elements: present in the document (so the decoder is
       never collected) but out of flow, invisible and inert. */
    function poolHost() {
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
      togglePlay() { if (handle) { handle.toggle(); } },
      /* the still under the fingers, if this cell shows one */
      get zoomed() { return !!zoomCtl?.zoomed(); },
      get zoomScale() { return zoomCtl ? zoomCtl.state().scale : 1; },
      zoomBy(factor) { if (zoomCtl) { if (factor) zoomCtl.zoomBy(factor); else zoomCtl.reset(); } },
      zoomToggle() { zoomCtl?.toggle(); },
      zoomReset() { zoomCtl?.reset(); },
      seekBy(s) { handle?.seekBy(s); },
      seekTo(t) { handle?.seek(t); },
      setRate(r) { if (handle) handle.video.playbackRate = r; },
    };
    return api;
  }
  return { createCell };
});
