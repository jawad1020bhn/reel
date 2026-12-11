/* features.watch.cell — renders one post as a full-screen cell for the Watch feed.
   createCell(post, env) → { el, post, activate(), deactivate(), destroy(), fit(mode), carousel: {next, prev}|null, seekBy(s), togglePlay(), handle }
   env: { playback, media, prefs, catalog, label, onEnded(), onVideoEnded(), onProgress(t,d), onTap(), onOpenCreator(u), onTag(t), onUnplayable(), fitMode(), onZoomChange(zoomed, el) } */
XR.define("features.watch.cell", ["ui.dom", "ui.icons", "ui.widgets", "ui.menu", "ui.mediaFeedback", "ui.transport", "ui.deckBar", "ui.zoomGesture", "core.display.fit", "core.util", "core.events", "core.domain.events", "core.domain.model"], function (dom, icons, W, menu, mediaFeedback, transport, deckBar, zoomGesture, Fit, util, events, EV, model) {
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
    /* The feed's place in the list, under the playhead. Only the list context
       knows the count and what a jump costs, so the cell takes them from env and
       reports a scrub; the host does the moving. */
    const deck = env.deck ? deckBar.createDeckBar({
      count: env.deck.count?.() || 0,
      index: env.deck.index?.() || 0,
      labeller: (i) => env.deck.label?.(i) || `Post ${i + 1}`,
      onPreview: (i) => env.deck.preview?.(i),
      onCancel: () => env.deck.cancel?.(),
      onScrub: (i, meta) => env.deck.apply?.(i, meta),
    }) : null;
    if (deck) { bar.el.classList.add("has-deck"); bar.el.appendChild(deck.el); }
    /* Phone shape: the timeline above one quiet row of controls, the deck list on
       the bottom edge. The breakpoint matches .cell-bar in styles/features/watch.css. */
    const phone = typeof matchMedia === "function" && matchMedia("(max-width: 899px)");
    bar.stack(!!phone && phone.matches);
    const onPhoneChange = () => bar.stack(!!phone && phone.matches);
    phone?.addEventListener?.("change", onPhoneChange);
    frameCleanups.push(() => phone?.removeEventListener?.("change", onPhoneChange));
    /* What this clip belongs to, carried by the bar itself so the label rides with
       the controls it describes (CSS reads it via .transport::before). */
    if (env.label) {
      bar.el.querySelector(".transport")?.setAttribute("data-kicker", env.label);
      bar.el.classList.add("has-kicker");
    }
    const offPlayback = events.bus.on(EV.PLAYBACK_CHANGED, syncControls);

    function duration() {
      const d = handle?.video.duration || handle?.media.duration || 0;
      return Number.isFinite(d) && d > 0 ? d : 0;
    }
    function syncControls() {
      const video = handle?.video;
      const failed = feedbacks.get(selectedMediaEl)?.state.failed || (!!video && failedVideos.has(video));
      const playing = !!video && !video.paused && !video.ended;
      /* a still has no playhead; the clip brings it back — unless the deck strip
         is riding in the bar, which is about the list, not the media */
      bar.el.hidden = !video && !deck;
      bar.el.classList.toggle("is-photo", !video);
      el.classList.toggle("is-unplayable", failed);
      el.classList.toggle("is-paused", active && !!video && video.paused && !failed);
      bar.setEnabled(!failed);
      bar.setPlaying(playing);
      bar.setSpeed(playback.speed || 1);
      if (deck) { deck.setCount(env.deck.count?.() || 0); deck.setIndex(env.deck.index?.() || 0); }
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
      const video = h("video.cell-video", { preload: "none", disablePictureInPicture: true, controlsList: "nodownload" });
      const hd = playback.wire(video, m, {
        preload: "metadata",
        loop: prefs.get("loopShorts") && m.duration > 0 && m.duration <= 60 && !(isCarousel),
        onEnded: () => { if (!video.loop) env.onVideoEnded?.(); },
        onProgress: (t, d) => { if (handle !== hd) return; if (!scrubbing) updateProgress(t, d); env.onProgress?.(t, d); },
      });
      // Keep a separate still until a frame has actually reached the compositor.
      // Native posters may disappear as soon as play() starts, before pixels arrive.
      const poster = h("img.cell-frame-poster", { src: media.poster(m, 900), alt: "", "aria-hidden": "true", draggable: false });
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
    /* Bar visible for anything that can play, or when the feed is showing this
       post's place in the list (the deck strip lives inside the bar). */
    if (post.media.some((m) => m.kind !== "photo") || deck) el.append(bar.el);
    syncControls();
    /* the shared bar owns the drawing; the cell only says what time it is */
    const updateProgress = (t, d) => { if (!destroyed) bar.setTime(t, d); };

    /* -------------------------------------------------------------- fit -- */
    function fit(mode) {
      const m = isCarousel ? slides[slideIndex].media : m0;
      /* what the preference means for *this* item — one rule, shared with the Viewer */
      el.dataset.fit = Fit.resolve(mode, m);
    }

    /* ---------------------------------------------------------- lifecycle -- */
    function activate() {
      if (destroyed) return;
      active = true;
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
    function deactivate() {
      active = false;
      zoomCtl?.reset();
      syncFeedback(); el.classList.remove("has-media-feedback");
      el.inert = true; el.setAttribute("aria-hidden", "true");
      bar.abort(); scrubbing = false; resumeAfterSeek = false; el.classList.remove("is-scrubbing");
      el.classList.remove("is-active", "is-paused");
      clearTimeout(imageTimer);
      if (handle) handle.deactivate();
      for (const s of slides) s.hd?.deactivate();
      syncControls();
    }
    /** Warm neighbours through the bounded queue, without also fetching metadata/HLS. */
    function prepare() { // preload neighbour
      if (!prefs.get("preload")) return;
      env.warm?.(post);
    }
    function destroy() {
      if (destroyed) return; destroyed = true;
      deactivate();
      offPlayback(); clearTimeout(scrollT); deck?.destroy(); bar.destroy();
      for (const cleanup of frameCleanups) cleanup();
      for (const feedback of feedbacks.values()) feedback.destroy(); feedbacks.clear();
      unbindZoom();
      if (handle) handle.destroy();
      for (const s of slides) s.hd?.destroy();
      el.remove();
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
      syncControls,
      setRate(r) { if (handle) handle.video.playbackRate = r; },
    };
    return api;
  }
  return { createCell };
});
