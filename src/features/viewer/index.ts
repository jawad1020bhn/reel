/* features.viewer — the theatre overlay: modern Reels & Netflix style media player.
   Dynamically adapts to any media aspect ratio (portrait 9:16, landscape 16:9, square 1:1)
   with ZERO unwanted cropping or zooming. Information and actions float gracefully
   without eating valuable screen estate.
   Opened from anywhere through EV.VIEWER_OPEN { ids, index, label }. */
XR.define("features.viewer", ["ui.dom", "ui.icons", "ui.widgets", "ui.mediaFeedback", "ui.postMenu", "ui.tiles", "ui.keys", "ui.transport", "ui.imageWall", "ui.zoomGesture", "app.catalog", "app.activity", "app.actions", "app.playback", "app.prefs", "app.media", "app.ports.platform", "core.events", "core.domain.events", "core.display.fit", "core.util", "ui.zoomMath", "ui.viewerTransition"],
  function (dom: DomModule, icons: IconsModule, W: WidgetsModule, mediaFeedback: MediaFeedbackModule, postMenu: PostMenuModule, tiles: TilesModule, keys: KeysModule, transport: TransportModule, imageWall: ImageWallModule, zoomGesture: ZoomGestureModule, catalog: CatalogModule, activity: ActivityModule, actions: ActionsModule, playback: PlaybackModule, prefs: PrefsModule, media: MediaModule, platform: PlatformPort, events: { bus: EventBus }, EV: EventsModule, Fit: FitModule, util: UtilModule, Z: ZoomMathModule, viewerTransition: ViewerTransitionModule) {
    "use strict";
    const h = dom.h;
    interface ViewerState {
      el: HTMLElement | null;
      ids: string[];
      index: number;
      label: string;
      handle: PlaybackHandle | null;
      feedback: MediaFeedbackHandle | null;
      mediaIndex: number;
      controls: TransportHandle | null;   // the mounted ui.transport (null for a still)
      fit: string;                        // the shared fit preference: auto | contain | cover
      showInfo: boolean;
      captionExpanded: boolean;
      offs: (() => void)[];
      tiles: TileHandle[];
      els: Record<string, HTMLElement>;
      wheelTimer: number;
      visit: ViewerVisit | null;
      zoom: ZoomState;                    // still being inspected: scale/pan of the current photo
      zoomEl: HTMLImageElement | null;    // the <img> that owns the current transform
      zoomCtl: (() => void) | null;       // detach the gesture listeners of that <img>
      zoomApi: ZoomGestureHandle | null;  // the bound ui.zoomGesture for that <img>
      hintSeen: boolean;
      wall: ImageWallHandle | null;       // mounted image wall (null = closed)
      wallEl: HTMLElement | null;
    }
    interface ViewerVisit { id: string; creator: string; held: number; since: number }
    const S: ViewerState = {
      el: null,
      ids: [],
      index: 0,
      label: "",
      handle: null,
      feedback: null,
      mediaIndex: 0,
      controls: null,
      fit: "auto",
      showInfo: false,
      captionExpanded: false,
      offs: [],
      tiles: [],
      els: {},
      wheelTimer: 0,
      visit: null,
      zoom: Z.reset(),
      zoomEl: null,
      zoomCtl: null,
      zoomApi: null,
      hintSeen: false,
      wall: null,
      wallEl: null,
    };

    /* -------------------------------------------------------- attention -- */
    /* Photos and albums are opened here, not in the Watch feed, so this is the only place
       their attention can be measured. One visit = one post on the stage; a stopwatch runs
       while the tab is visible and is banked when the post changes or the viewer closes.
       A quick next/next/next through an album therefore reads as skips, exactly like the
       feed — which is what makes the smart shuffle learn about stills at all. */
    function startVisitClock(): void {
      const v = S.visit;
      if (!v || v.since || document.hidden) return;
      v.since = Date.now();
    }
    function stopVisitClock(): void {
      const v = S.visit;
      if (!v || !v.since) return;
      v.held += Date.now() - v.since;
      v.since = 0;
    }
    function beginVisit(post: Post | null): void {
      endVisit();
      const m = post?.media?.[S.mediaIndex] || post?.media?.[0];
      const waiting = !!m && m.kind !== "photo" && prefs.get("autoplay") === false;
      S.visit = post ? { id: post.id, creator: post.author?.username || "", held: 0, since: 0 } : null;
      /* stills are attention by time alone; a clip only counts once it is actually playing
         (the play listener starts the clock) */
      if (!waiting) startVisitClock();
    }
    function endVisit(): void {
      const v = S.visit;
      S.visit = null;
      if (!v) return;
      stopVisitClock();
      if (v.held < 120) return;                      // never really on screen
      activity.noteDwell(v.id, v.held, { ratio: 0, creator: v.creator });
    }

    const SPEEDS = [1, 1.25, 1.5, 2];
    /* "Pinch or double-tap to zoom" is shown once per session, never again. */
    const HINT_KEY = "viewer.zoom.hint.v1";
    const hintSeen = (): boolean => { try { return localStorage.getItem(HINT_KEY) === "1"; } catch { return true; } };
    const markHintSeen = (): void => { try { localStorage.setItem(HINT_KEY, "1"); } catch { /* private mode */ } };

    function open({ ids, index = 0, label = "" }: ViewerOpenArgs): void {
      if (!ids || !ids.length) return;
      if (S.el) close(false);
      S.ids = ids;
      S.index = util.clamp(index, 0, ids.length - 1);
      S.label = label;
      S.mediaIndex = 0;
      /* one preference, not a viewer-only key: the same value Settings and the
         Watch feed use, normalised once. The old read of `viewerFit` never found
         anything, so the Viewer was stuck on contain and forgot its Fit choice. */
      S.fit = Fit.normalize(prefs.get("fit"));
      S.showInfo = false;
      S.captionExpanded = false;
      S.zoom = Z.reset();
      S.zoomEl = null;

      playback.pauseAll();

      S.el = h("div.viewer", { role: "dialog", "aria-modal": "true", "aria-label": "Media viewer", tabindex: "-1" },
        h("div.viewer-backdrop", { onclick: () => close() }),
        h("div.viewer-ambient"),

        /* Top bar (fit lives in the rail / keyboard) */
        h("header.viewer-top",
          h("div.viewer-top-left",
            h("button.viewer-close.btn.btn-icon", { title: "Close (Esc)", "aria-label": "Close viewer", onclick: () => close() }, icons.icon("x", 22)),
            h("span.viewer-pos.badge.badge-dark"))),

        /* Vertical feed arrows (desktop ≥900px only — mobile/touch feeds use swipes, see viewer.css) */
        h("div.viewer-vnav",
          h("button.viewer-vnav-btn.viewer-vnav-up.btn.btn-icon", { title: "Previous post (↑)", "aria-label": "Previous post", onclick: () => step(-1) }, icons.icon("chevronUp", 24)),
          h("button.viewer-vnav-btn.viewer-vnav-down.btn.btn-icon", { title: "Next post (↓)", "aria-label": "Next post", onclick: () => step(1) }, icons.icon("chevronDown", 24))),

        /* Central Theatre Stage */
        h("div.viewer-stage",
          h("div.viewer-frame",
            h("div.viewer-fill", { "aria-hidden": "true" }),
            h("div.viewer-media-box"),
            h("div.viewer-overlay",
              h("div.viewer-gradient"),
              h("div.viewer-controls")),
            h("div.viewer-strip"),
            h("div.viewer-info-card")),
          h("aside.viewer-rail")));

      /* Shared-element open: the tile that was tapped is already named `media`, so naming
         the picture box the same makes the browser morph one box into the other. The mount
         happens inside the transition's callback, and the viewer is interactive as soon as
         the DOM is in place — the morph is decoration over live content, not a blocker.
         Without an origin (a keyboard open, a deep link, a browser without the API) this is
         the plain append it always was. */
      const mount = (): void => {
        document.body.appendChild(S.el as HTMLElement);
        document.documentElement.classList.add("has-viewer");
      };
      /* The destination is the picture box, named the same as the tapped tile. */
      viewerTransition.setStage(S.el.querySelector(".viewer-media-box"));
      /* The viewer paints at opacity 0 and fades in. A morph snapshots the "after" state,
         so it would capture an invisible stage and the picture would arrive as a blank
         rectangle. When a morph is going to run, make the shell opaque FIRST and let the
         stage's own snapshot carry the entrance. */
      if (viewerTransition.canMorph()) S.el.classList.add("vt-morphed");
      viewerTransition.run(mount).then((morphed) => {
        if (!S.el) return;
        if (morphed) S.el.classList.add("in");
        else { S.el.classList.remove("vt-morphed"); requestAnimationFrame(() => S.el && S.el.classList.add("in")); }
      }).catch((err) => {
        /* The mount itself failed (the transition is only decoration around it). Leave the
           app in a state it can recover from rather than a half-open viewer. */
        console.error("[viewer] open failed", err);
        if (S.el && !S.el.isConnected) { S.el = null; document.documentElement.classList.remove("has-viewer"); }
      });

      bindKeys();
      bindGestures();

      S.offs = [
        events.bus.on(EV.ACTIVITY_CHANGED, () => { refreshRail(); for (const t of S.tiles) t.update(); }),
        events.bus.on(EV.ROUTE_CHANGED, () => close(false)),
        events.bus.on(EV.POST_DELETED, ({ id }) => { if (S.ids.includes(id)) close(false); }),
        events.bus.on(EV.PLAYBACK_CHANGED, () => syncPlaybackState()),
        /* the tab being hidden is not attention */
        dom.on(document, "visibilitychange", () => { if (document.hidden) stopVisitClock(); else startVisitClock(); }),
      ];
      render();
    }

    function close(animate = true): void {
      if (!S.el) return;
      resetZoom();
      closeWall();
      endVisit();
      for (const off of S.offs) off();
      S.offs = [];
      keys.pop("viewer");
      keys.unbindScope("viewer");
      teardownStage();
      const el = S.el;
      S.el = null;
      document.documentElement.classList.remove("has-viewer");
      if (animate) {
        /* Shrink back into the tile this was opened from, when that tile is still on
           screen. If it scrolled away or the route changed, the origin is gone and the
           plain fade is the honest exit. */
        const stage = el.querySelector(".viewer-media-box");
        viewerTransition.setStage(stage);
        viewerTransition.run(() => { el.classList.remove("in"); el.remove(); }).then((morphed) => {
          if (!morphed) { el.classList.remove("in"); setTimeout(() => el.remove(), 180); }
          else if (el.isConnected) el.remove();
        }).catch(() => { /* already gone; the element is detached and the classes are cleared */ });
      } else {
        viewerTransition.release();
        el.remove();
      }
      events.bus.emit(EV.VIEWER_CLOSED, {});
    }

    const current = (): Post | null => catalog.post(S.ids[S.index]) || null;

    function step(d: number): void {
      const n = S.index + d;
      if (n < 0 || n >= S.ids.length) return;
      /* Same pulse the feed gives a landed swipe: the two surfaces are the same gesture in
         two places, so they should feel the same. Fires only on a real move, never on the
         edge that returns early above. */
      platform.vibrate?.(8);
      S.index = n;
      S.mediaIndex = 0;
      S.captionExpanded = false;
      render();
    }

    function stepMedia(d: number): void {
      const p = current();
      if (!p || p.media.length <= 1) return;
      platform.vibrate?.(6);
      S.mediaIndex = (S.mediaIndex + d + p.media.length) % p.media.length;
      render();
    }

    function toggleFit(): void {
      const m = current()?.media[S.mediaIndex];
      const aspect = Number(m?.aspect) || (m?.width && m?.height ? m.width / m.height : 1);
      if (platform.isMobileView() && m?.kind !== "photo" && aspect > 1.05 && S.handle?.video) {
        void platform.landscapeFullscreen(S.el as HTMLElement, S.handle.video);
      }
      S.fit = Fit.cycle(S.fit);
      prefs.set({ fit: S.fit as Prefs["fit"] });   // survives the close, and reaches Watch
      if (S.el) {
        const frame = S.el.querySelector(".viewer-frame") as HTMLElement | null;
        if (frame) frame.dataset.fit = Fit.resolve(S.fit, current()?.media[S.mediaIndex]);
      }
    }

    function toggleInfo(): void {
      S.showInfo = !S.showInfo;
      if (S.el) {
        const card = S.el.querySelector(".viewer-info-card");
        const btn = S.el.querySelector(".viewer-rail-info");
        if (card) card.classList.toggle("on", S.showInfo);
        if (btn) btn.classList.toggle("on", S.showInfo);
      }
    }

    /* The player controls are ui.transport — the same bar the Watch feed mounts —
       with the viewer's skin and the viewer's meaning for each control: mute is
       available here, the speed chip cycles instead of opening a menu. */
    function renderControls(host: HTMLElement, video: HTMLVideoElement, m: Media): void {
      const bar = transport.makeTransport({
        kind: "viewer", cls: "viewer-controls-bar",
        speed: playback.speed || 1,
        unmuted: !playback.muted,
        getCurrentTime: () => video.currentTime || 0,
        getDuration: () => video.duration || m.duration || 0,
        onTogglePlay: () => { if (S.handle) S.handle.toggle(); },
        onSeek: (at) => { try { video.currentTime = at; } catch { /* not yet seekable */ } },
        onSpeed: () => cycleSpeed(),
        onToggleMute: () => playback.toggleMuted(),
      });
      S.controls = bar;

      const metadata = () => updateControlsProgress(video.currentTime, video.duration || m.duration);
      video.addEventListener("loadedmetadata", metadata);
      video.addEventListener("durationchange", metadata);
      video.addEventListener("progress", () => {
        if (video.buffered.length && Number.isFinite(video.duration) && video.duration > 0) {
          bar.setBuffer(video.buffered.end(video.buffered.length - 1) / video.duration);
        }
      });

      /* a paused clip is not attention; playing is */
      video.addEventListener("play", () => { bar.setPlaying(true); startVisitClock(); });
      video.addEventListener("pause", () => { bar.setPlaying(false); stopVisitClock(); });

      dom.clear(host);
      host.appendChild(bar.el);
      bar.setPlaying(!video.paused);
      metadata();
    }

    /* The bar owns the drawing; the viewer only says what time it is. */
    function updateControlsProgress(cur: number, dur: number): void {
      S.controls?.setTime(cur, dur);
    }

    function cycleSpeed(): void {
      const cur = playback.speed || 1;
      /* PLAYBACK_CHANGED fires for every setSpeed (including the Watch feed's),
         so a speed this viewer's own list does not contain cannot stall the
         cycle on the last entry */
      const idx = SPEEDS.indexOf(cur);
      const next = idx >= 0 ? SPEEDS[(idx + 1) % SPEEDS.length] : SPEEDS.find((r) => r > cur) ?? SPEEDS[0];
      playback.setSpeed(next);
      S.controls?.setSpeed(next);
    }

    function syncPlaybackState(): void {
      S.controls?.setSpeed(playback.speed || 1);
      S.controls?.setMuted(!!playback.muted);
    }

    function teardownStage(): void {
      resetZoom();
      closeWall();
      S.controls = null;          // the bar went with the stage
      S.feedback?.destroy(); S.feedback = null;
      if (S.handle) {
        try { S.handle.destroy(); } catch { /* ignore */ }
        S.handle = null;
      }
      for (const t of S.tiles) t.destroy();
      S.tiles = [];
    }

    function render(): void {
      const post = current();
      if (!post) return close();
      /* a different post took the stage: bank the previous visit and time this one */
      if (S.visit?.id !== post.id) beginVisit(post);
      teardownStage();

      const root = S.el as HTMLElement;
      const frame = root.querySelector(".viewer-frame") as HTMLElement | null;
      if (!frame) return;              // detached/partial stage: nothing to render
      frame.classList.remove("is-unplayable");
      const mediaBox = root.querySelector(".viewer-media-box") as HTMLElement;
      const ambient = root.querySelector(".viewer-ambient") as HTMLElement;
      const controlsBox = root.querySelector(".viewer-controls") as HTMLElement;
      const stripBox = root.querySelector(".viewer-strip") as HTMLElement;
      const infoCard = root.querySelector(".viewer-info-card") as HTMLElement;
      const rail = root.querySelector(".viewer-rail") as HTMLElement;
      const posBadge = root.querySelector(".viewer-pos") as HTMLElement;

      dom.clear(mediaBox);
      dom.clear(controlsBox);
      dom.clear(stripBox);
      dom.clear(infoCard);
      dom.clear(rail);

      /* Update top counters & nav buttons */
      posBadge.replaceChildren(
        `${S.index + 1} / ${S.ids.length}`,
        S.label ? h("span.viewer-pos-label", " · " + S.label) : "");
      (root.querySelector(".viewer-vnav-up") as HTMLButtonElement).disabled = S.index === 0;
      (root.querySelector(".viewer-vnav-down") as HTMLButtonElement).disabled = S.index >= S.ids.length - 1;

      const m = post.media[S.mediaIndex] || post.media[0];

      /* Dynamic Aspect Ratio Calculation: adapts to every media size */
      let aspect = 1;
      if (m) {
        if (m.width && m.height && m.height > 0) {
          aspect = m.width / m.height;
        } else if (m.aspect && m.aspect > 0) {
          aspect = m.aspect;
        } else {
          aspect = m.kind === "photo" ? 1 : 0.5625;
        }
      }

      const isPortrait = aspect < 0.85;
      const isLandscape = aspect > 1.15;
      const aspectCategory = isPortrait ? "portrait" : (isLandscape ? "landscape" : "square");

      frame.dataset.aspect = aspectCategory;
      frame.dataset.fit = Fit.resolve(S.fit, m);
      frame.dataset.kind = m ? m.kind : "text";
      frame.style.setProperty("--ar", aspect.toFixed(4));

      /* Letterbox areas get a scaled, dimmed copy of the same frame so the
         stage never reads as a black hole around contain-fitted media. */
      let fill = frame.querySelector(".viewer-fill") as HTMLElement | null;
      if (!fill) { fill = h("div.viewer-fill", { "aria-hidden": "true" }); frame.insertBefore(fill, frame.firstChild); }
      fill.style.backgroundImage = m ? `url("${media.poster(m, 600)}")` : "none";

      /* Subtle ambient glow behind the player (not in foreground) */
      if (m) {
        ambient.style.backgroundImage = `url("${media.poster(m, 300)}")`;
        ambient.style.display = "block";
      } else {
        ambient.style.display = "none";
      }

      function showFeedback(target: HTMLImageElement | HTMLVideoElement, image = false): void {
        const p = post as Post;
        S.feedback = mediaFeedback.create(target, {
          image, fallback: image ? media.poster(m, 1200) : "",
          retry: () => render(),
          next: S.mediaIndex < p.media.length - 1 ? () => stepMedia(1) : S.index < S.ids.length - 1 ? () => step(1) : undefined,
          open: () => actions.openOnX(p), openLabel: actions.openLabel(p),
          onChange: ({ failed }) => (frame as HTMLElement).classList.toggle("is-unplayable", failed),
        });
        const fb = S.feedback as MediaFeedbackHandle;
        mediaBox.appendChild(fb.el);
        fb.setActive(true);
      }

      /* Render Media */
      if (m) {
        if (m.kind === "photo") {
          const img = h("img.viewer-img", {
            src: media.full(m),
            alt: m.alt || "",
            draggable: false,
            /* a single click is handled by bindZoom (double-tap = zoom, one tap =
               fit), so no inline click handler fights it */
          });
          mediaBox.appendChild(img);
          showFeedback(img, true);
          bindZoom(img, post);
        } else {
          /* Video / GIF */
          const video = h("video.viewer-video", {
            playsInline: true,
            disablePictureInPicture: true,
            preload: "auto",
            poster: media.poster(m, 1200),
          });
          video.setAttribute("playsinline", "");

          const glyph = h("div.viewer-playglyph", icons.icon("play", 48, { filled: true }));
          mediaBox.appendChild(video);
          mediaBox.appendChild(glyph);

          const triggerGlyph = (play: boolean): void => {
            glyph.innerHTML = "";
            glyph.appendChild(icons.icon(play ? "play" : "pause", 48, { filled: true }));
            glyph.classList.remove("pop");
            void glyph.offsetWidth; // re-flow
            glyph.classList.add("pop");
          };

          video.addEventListener("click", () => {
            if (!S.handle) return;
            const willPlay = video.paused;
            triggerGlyph(willPlay);
            S.handle.toggle();
          });

          S.handle = playback.wire(video, m, {
            post: post as Post,
            preload: "auto",
            loop: m.kind === "gif" || (prefs.get("loopShorts") && m.duration > 0 && m.duration <= 60),
            onEnded: () => {
              if (prefs.get("autoAdvance") && S.index < S.ids.length - 1 && (post as Post).media.length === 1) {
                step(1);
              }
            },
            onProgress: (cur, dur) => updateControlsProgress(cur, dur),
          });

          showFeedback(video);

          if (prefs.get("autoplay")) {
            (S.feedback as MediaFeedbackHandle).begin();
            S.handle.activate();
          } else {
            S.handle.attach();
          }

          /* Video Scrubber & Playback Controls */
          renderControls(controlsBox, video, m);
        }

        /* Carousel arrows for multi-media posts */
        if (post.media.length > 1) {
          mediaBox.appendChild(
            h("button.viewer-frame-arrow.viewer-frame-prev", {
              title: "Previous media",
              "aria-label": "Previous image",
              onclick: (e: MouseEvent) => { e.stopPropagation(); stepMedia(-1); },
            }, icons.icon("chevronLeft", 22))
          );
          mediaBox.appendChild(
            h("button.viewer-frame-arrow.viewer-frame-next", {
              title: "Next media",
              "aria-label": "Next image",
              onclick: (e: MouseEvent) => { e.stopPropagation(); stepMedia(1); },
            }, icons.icon("chevronRight", 22))
          );
        }
      } else {
        mediaBox.appendChild(h("div.viewer-textonly", h("p", post.text)));
      }

      /* Multi-Media Strip (Carousel Thumbnails) */
      if (post.media.length > 1) {
        stripBox.style.display = "flex";
        dom.append(stripBox, [
          h("button.viewer-strip-nav.viewer-strip-prev", {
            title: "Previous image", "aria-label": "Previous image",
            disabled: S.mediaIndex === 0,
            onclick: (e: MouseEvent) => { e.stopPropagation(); stepMedia(-1); },
          }, icons.icon("chevronLeft", 16)),
          h("div.viewer-strip-thumbs", post.media.map((mm, i) =>
            h("button.viewer-thumb", {
              class: i === S.mediaIndex ? "on" : "",
              title: `Media ${i + 1}`,
              "aria-label": `Image ${i + 1} of ${post.media.length}`,
              "aria-current": i === S.mediaIndex ? "true" : "false",
              onclick: (e: MouseEvent) => {
                e.stopPropagation();
                S.mediaIndex = i;
                render();
              },
            },
            h("img", { src: media.thumb(mm, 120), alt: "" }),
            mm.kind !== "photo" ? icons.icon("play", 12, { filled: true }) : null))),
          h("button.viewer-strip-nav.viewer-strip-next", {
            title: "Next image", "aria-label": "Next image",
            disabled: S.mediaIndex === post.media.length - 1,
            onclick: (e: MouseEvent) => { e.stopPropagation(); stepMedia(1); },
          }, icons.icon("chevronRight", 16)),
          h("span.badge.badge-dark.viewer-strip-badge", `${S.mediaIndex + 1} / ${post.media.length}`),
        ]);
        /* an album of 9 keeps the active thumb on screen */
        requestAnimationFrame(() => {
          const on = stripBox.querySelector(".viewer-thumb.on");
          on?.scrollIntoView({ block: "nearest", inline: "center" });
        });
      } else {
        stripBox.style.display = "none";
      }


      /* Info Popover Card (details on demand) */
      renderInfoCard(infoCard, post, m);

      /* Floating Action Rail (Right) */
      renderRail(rail, post, m);

      activity.noteOpen(post);
    }

    /* ------------------------------------------------------------ zoom -- */
    /* A still is displayed object-fit inside .viewer-media-box. When someone
       pinches, double-taps, or uses +/-/0, the <img> gets a translate+scale
       transform (ui.zoomGesture, shared with the Watch feed); panning is clamped
       to the image, and every gesture/shortcut that would normally move the post
       stands down while zoomed, so inspecting a screenshot never flips the feed. */
    /* The binder paints the transform; this keeps the viewer's own furniture
       (frame class, rail label) in step with it. */
    function paintZoom(): void {
      const on = Z.isZoomed(S.zoom);
      const frame = S.el?.querySelector(".viewer-frame");
      frame?.classList.toggle("is-zoomed", on);
      const btn = S.el?.querySelector(".viewer-rail-zoom");
      if (btn) {
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        const label = btn.querySelector(".viewer-rail-label");
        if (label) label.textContent = on ? Z.percent(S.zoom) + "%" : "Zoom";
      }
    }
    function setZoom(next: ZoomState): void {
      if (S.zoomApi) S.zoomApi.set(next); else { S.zoom = Z.reset(); paintZoom(); }
    }
    function resetZoom(): void {
      if (S.zoomCtl) { S.zoomCtl(); S.zoomCtl = null; }
      S.zoomApi = null;
      if (S.zoomEl) { S.zoomEl.style.transform = ""; S.zoomEl.classList.remove("is-zoomed"); }
      S.zoomEl = null;
      S.zoom = Z.reset();
      S.el?.querySelector(".viewer-frame")?.classList.remove("is-zoomed");
    }
    const isZoomed = (): boolean => Z.isZoomed(S.zoom);

    function zoomBy(factor: number): void { if (S.zoomApi) S.zoomApi.zoomBy(factor); }
    function toggleZoom(): void { if (S.zoomApi) S.zoomApi.toggle(); }

    /** Attach pinch / double-tap / pan / wheel to one still. The gestures are the
        shared binder — Watch's photo cells use the same one, so a screenshot
        behaves the same whether it was opened in the feed or the Viewer. */
    function bindZoom(img: HTMLImageElement, post: Post): void {
      resetZoom();
      const ctl = zoomGesture.bindZoomGesture({
        img,
        surface: img.parentElement || S.el,
        onZoomChange: (state) => { S.zoom = state; paintZoom(); },
        /* a single tap still toggles fit — never while inspecting a zoom */
        onTap: () => { if (!isZoomed()) toggleFit(); },
        isZoomedOut: () => !S.el,
      });
      S.zoomCtl = () => ctl.destroy();
      S.zoomApi = ctl;
      S.zoom = ctl.state();
      S.zoomEl = img;

      /* A one-time hint teaches the gesture. */
      if (!hintSeen() && !S.hintSeen && platform.isTouch()) {
        S.hintSeen = true;
        const hint = h("div.viewer-zoom-hint", { role: "status" }, icons.icon("maximize", 14), h("span", "Pinch or double-tap to zoom"));
        S.el?.querySelector(".viewer-frame")?.appendChild(hint);
        setTimeout(() => { hint.classList.add("is-done"); setTimeout(() => hint.remove(), 400); }, 4200);
        markHintSeen();
      }
      paintZoom();
    }

    /* Floating Rail (TikTok / Reels Style Actions) */
    function renderRail(host: HTMLElement | null, post: Post, m: Media | undefined): void {
      if (!host) return;
      const starred = activity.isStarred(post.id);

      const creatorBtn = h("button.viewer-rail-btn.viewer-rail-creator", {
        title: "View profile",
        "aria-label": `Open @${post.author.username}'s profile`,
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          close();
          actions.goCreator(post.author.username);
        },
      },
        W.avatar(media.avatar(post, 46), post.author.name, 46),
        h("span.viewer-rail-label", "@" + post.author.username));

      const starBtn = h("button.viewer-rail-btn.viewer-rail-star", {
        class: starred ? "is-active" : "",
        title: "Star (s)",
        "aria-label": "Star this post",
        "aria-pressed": starred ? "true" : "false",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          const on = actions.star(post);
          starBtn.classList.toggle("is-active", on);
          starBtn.setAttribute("aria-pressed", on ? "true" : "false");
        },
      }, icons.icon("star", 24, { filled: starred }), h("span.viewer-rail-label", "Star"));

      const watchBtn = h("button.viewer-rail-btn.viewer-rail-watch", {
        title: "Watch in feed (w)",
        "aria-label": "Open this post in Watch",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          close(false);
          actions.watch(S.ids, S.index, { label: S.label });
        },
      }, icons.icon("play", 24, { filled: true }), h("span.viewer-rail-label", "Watch"));

      const fitBtn = h("button.viewer-rail-btn.viewer-rail-fit", {
        title: "Fit mode (x)",
        "aria-label": "Toggle fit mode",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          toggleFit();
        },
      }, icons.icon("fit", 22), h("span.viewer-rail-label", "Fit"));

      const infoBtn = h("button.viewer-rail-btn.viewer-rail-info", {
        class: S.showInfo ? "on" : "",
        title: "Caption & details (i)",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          toggleInfo();
        },
      }, icons.icon("info", 22), h("span.viewer-rail-label", "Info"));

      const moreBtn = h("button.viewer-rail-btn.viewer-rail-more", {
        title: "More",
        "aria-label": "More actions",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          postMenu.open(post, e.currentTarget as Element, {
            ids: S.ids,
            index: S.index,
            label: S.label,
            noOpen: true,
            mediaIndex: S.mediaIndex,
          });
        },
      }, icons.icon("more", 22), h("span.viewer-rail-label", "More"));

      const still = m && m.kind === "photo";
      const zoomBtn = still ? h("button.viewer-rail-btn.viewer-rail-zoom", {
        class: Z.isZoomed(S.zoom) ? "is-active" : "",
        title: "Zoom (double-tap, + / -)",
        "aria-label": "Zoom image",
        "aria-pressed": Z.isZoomed(S.zoom) ? "true" : "false",
        onclick: (e: MouseEvent) => { e.stopPropagation(); toggleZoom(); },
      }, icons.icon("maximize", 22), h("span.viewer-rail-label", Z.isZoomed(S.zoom) ? Z.percent(S.zoom) + "%" : "Zoom")) : null;

      const wallBtn = h("button.viewer-rail-btn.viewer-rail-wall", {
        title: "All images (g)",
        "aria-label": "Show all images in this list",
        onclick: (e: MouseEvent) => { e.stopPropagation(); openWall(); },
      }, icons.icon("grid", 22), h("span.viewer-rail-label", "All"));

      const saveBtn = h("button.viewer-rail-btn.viewer-rail-save", {
        title: "Save image (d)",
        "aria-label": "Save this image",
        onclick: (e: MouseEvent) => { e.stopPropagation(); saveCurrent(); },
      }, icons.icon("download", 22), h("span.viewer-rail-label", "Save"));

      dom.append(host, [creatorBtn, starBtn, zoomBtn, wallBtn, saveBtn, watchBtn, fitBtn, infoBtn, moreBtn]);
    }

    function refreshRail(): void {
      if (!S.el) return;
      const post = current();
      if (!post) return;
      const starBtn = S.el.querySelector(".viewer-rail-star");
      if (starBtn) {
        const on = activity.isStarred(post.id);
        starBtn.classList.toggle("is-active", on);
        starBtn.setAttribute("aria-pressed", on ? "true" : "false");
        starBtn.innerHTML = "";
        starBtn.appendChild(icons.icon("star", 24, { filled: on }));
        starBtn.appendChild(h("span.viewer-rail-label", "Star"));
      }
    }

    /* Info Popover Card — caption + details, displayed only on demand */
    function renderInfoCard(host: HTMLElement | null, post: Post, m: Media | undefined): void {
      if (!host) return;
      host.classList.toggle("on", S.showInfo);

      const colls = activity.collectionsOf(post.id);

      const caption = post.text ? (() => {
        const textWrap = h("div.viewer-caption", { class: S.captionExpanded ? "expanded" : "clamp" });
        textWrap.appendChild(dom.richText(post.rawText || post.text, {
          onTag: (t) => { close(); actions.goTag(t); },
          onUser: (u) => { close(); actions.goCreator(u); },
        }));
        if (post.text.length > 120 && !S.captionExpanded) {
          const moreBtn = h("button.viewer-caption-more", {
            onclick: (e: MouseEvent) => {
              e.stopPropagation();
              S.captionExpanded = true;
              textWrap.classList.remove("clamp");
              textWrap.classList.add("expanded");
              moreBtn.remove();
            },
          }, " more");
          textWrap.appendChild(moreBtn);
        }
        return textWrap;
      })() : null;

      const quote = post.quoted ? h("blockquote.viewer-quote",
        h("b", post.quoted.author_name || "@" + post.quoted.author_username),
        h("span.muted", " @" + post.quoted.author_username),
        h("p", post.quoted.text || ""),
        post.quoted.url ? h("a.link.small", { href: post.quoted.url, target: "_blank", rel: "noopener" }, "quoted post") : null) : null;

      const tags = post.hashtags && post.hashtags.length ? h("div.viewer-tags", post.hashtags.slice(0, 5).map((t) =>
        W.chip({
          label: "#" + t,
          onClick: (e) => { e.stopPropagation(); close(); actions.goTag(t); },
        }))) : null;

      dom.append(host, [
        h("div.viewer-info-head",
          h("b", "Caption & details"),
          h("button.btn.btn-icon.viewer-info-close", {
            title: "Close info",
            "aria-label": "Close details",
            onclick: () => toggleInfo(),
          }, icons.icon("x", 16))),

        caption,
        quote,
        tags,

        h("div.viewer-info-metrics",
          h("span", icons.icon("heart", 14), dom.compact(post.metrics.likes)),
          h("span", icons.icon("repeat", 14), dom.compact(post.metrics.reposts)),
          h("span", icons.icon("reply", 14), dom.compact(post.metrics.replies)),
          post.metrics.views ? h("span", icons.icon("eye", 14), dom.compact(post.metrics.views)) : null),

        h("dl.viewer-info-facts",
          h("div", h("dt", "Posted"), h("dd", dom.dateTime(post.createdAt))),
          h("div", h("dt", "Saved"), h("dd", dom.dateTime(post.savedAt))),
          m && m.kind !== "photo" ? h("div", h("dt", "Length"), h("dd", dom.duration(m.duration))) : null,
          m && m.width ? h("div", h("dt", "Size"), h("dd", `${m.width}×${m.height}`)) : null,
          post.flags.repostedBy ? h("div", h("dt", "Reposted by"), h("dd", "@" + post.flags.repostedBy)) : null,
          colls.length ? h("div", h("dt", "Collections"), h("dd", colls.map((c) => c.name).join(", "))) : null),
      ]);
    }

    /* ------------------------------------------------------------ wall -- */
    /* `g` shows the current list as a grid — the shared ui.imageWall, the same
       grid Watch opens from a photo in the feed. Only a bounded window around the
       current post is mounted, each cell is a lazy thumb, a click jumps the stage. */
    function openWall(): void {
      if (S.wallEl || !S.ids.length) return;
      /* opening the wall leaves inspection: reset first, then show the grid */
      if (isZoomed()) setZoom(Z.reset());
      S.wall = imageWall.openImageWall({
        ids: S.ids, index: S.index, label: S.label, host: S.el as HTMLElement,
        media, catalog, render: { icon: icons.icon },
        onPick: (i) => { S.index = i; S.mediaIndex = 0; S.captionExpanded = false; render(); },
        onClose: () => { S.wallEl = null; S.wall = null; },
      });
      S.wallEl = S.wall?.el || null;
    }
    function closeWall(): void {
      if (!S.wall) return;
      const wall = S.wall;
      S.wall = null; S.wallEl = null;
      wall.close();
    }
    const wallOpen = (): boolean => !!S.wallEl;

    /** Save the still on screen. Browsers block cross-origin forced downloads,
        so platform.download falls back to opening the file in a tab. */
    function saveCurrent(): void {
      const p = current();
      const m = p?.media?.[S.mediaIndex] || p?.media?.[0];
      if (!p || !m) return;
      const url = m.kind === "photo" ? media.full(m) : media.downloadUrl(m);
      if (!url) { actions.toast("Nothing to save for this post", "info"); return; }
      const ext = (String(url).split("?")[0].match(/\.(jpe?g|png|webp|gif|mp4)$/i) || [".jpg"])[0].toLowerCase();
      const name = `saves-${p.author?.username || "post"}-${p.id.slice(-6)}${ext}`;
      platform.download(url, name);
      actions.toast("Saving image…", "success");
    }

    /* Vertical feed gestures — the frame follows the finger (rubber-band),
       release springs back, or sweeps to the next / previous post. Touch only. */
    function bindGestures(): void {
      if (!S.el) return;
      const el = S.el;
      const clearInline = (f: HTMLElement): void => { f.style.transition = ""; f.style.transform = ""; f.style.opacity = ""; };
      const frame = el.querySelector(".viewer-frame") as HTMLElement;
      let startX = 0, startY = 0, startT = 0, active = false;
      let axis: "x" | "y" | null = null;

      el.addEventListener("touchstart", (e) => {
        /* inspecting a zoomed still (or the wall) owns the touch */
        if (isZoomed() || wallOpen() || e.touches.length !== 1) { active = false; return; }
        /* native scrolling stays native */
        if ((e.target as Element).closest(".viewer-info-card.on, .viewer-caption.expanded, .transport")) { active = false; return; }
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startT = Date.now();
        active = true;
        axis = null;
      }, { passive: true });

      el.addEventListener("touchmove", (e) => {
        if (!active || e.touches.length !== 1) return;
        const x = e.touches[0].clientX, y = e.touches[0].clientY;
        const dx = x - startX, dy0 = y - startY;
        if (!axis) {
          if (Math.abs(dx) < 10 && Math.abs(dy0) < 10) return;
          /* vertical = next/previous post; horizontal = next/previous image in an
             album. A post with a single image keeps horizontal free for the OS. */
          const album = (current()?.media.length || 1) > 1;
          axis = Math.abs(dy0) > Math.abs(dx) * 1.2 ? "y" : album ? "x" : null;
          if (!axis) { active = false; return; }
        }
        if (axis === "x") {
          /* follow the finger on the album, same elastic feel as the feed */
          frame.style.transition = "none";
          frame.style.transform = `translate3d(${(dx * 0.6).toFixed(1)}px, 0, 0)`;
          return;
        }
        let dy = dy0;
        /* elastic resistance beyond the ends of the list */
        if ((dy > 0 && S.index === 0) || (dy < 0 && S.index >= S.ids.length - 1)) dy *= 0.25;
        frame.style.transition = "none";
        frame.style.transform = `translate3d(0, ${(dy * 0.75).toFixed(1)}px, 0) scale(${(1 - Math.min(0.04, Math.abs(dy) / 4000)).toFixed(3)})`;
        frame.style.opacity = (1 - Math.min(0.45, Math.abs(dy) / 1100)).toFixed(2);
      }, { passive: true });

      const springBack = () => {
        frame.style.transition = "transform 260ms cubic-bezier(.2,.8,.2,1), opacity 220ms ease";
        frame.style.transform = "";
        frame.style.opacity = "";
        setTimeout(() => clearInline(frame), 300);
      };

      el.addEventListener("touchend", (e) => {
        if (!active) return;
        active = false;
        if (!axis) return;
        const moved = axis;
        axis = null;
        if (moved === "x") {
          const dx = e.changedTouches[0].clientX - startX;
          const speed = Math.abs(dx) / Math.max(1, Date.now() - startT);
          const going = Math.abs(dx) > 60 || speed > 0.5;
          frame.style.transition = "transform 200ms cubic-bezier(.2,.8,.2,1)";
          frame.style.transform = "";
          setTimeout(() => clearInline(frame), 220);
          if (going) stepMedia(dx < 0 ? 1 : -1);
          return;
        }
        const dy = e.changedTouches[0].clientY - startY;
        const speed = Math.abs(dy) / Math.max(1, Date.now() - startT);
        const going = Math.abs(dy) > 80 || speed > 0.55;
        const dir = dy < 0 ? 1 : -1; /* swipe up = next, swipe down = previous */
        const atEdge = (dir > 0 && S.index >= S.ids.length - 1) || (dir < 0 && S.index === 0);
        /* At the very first post there is nothing above: a downward pull closes
           the viewer, the way a full-screen surface is expected to behave. */
        if (dy > 0 && S.index === 0 && going) {
          frame.style.transition = "transform 220ms cubic-bezier(.2,.8,.2,1), opacity 180ms ease";
          frame.style.transform = `translate3d(0, ${Math.max(120, dy)}px, 0) scale(0.96)`;
          frame.style.opacity = "0";
          setTimeout(() => { if (S.el) close(); }, 190);
          return;
        }
        if (!going || atEdge) {
          springBack();
          return;
        }
        /* sweep out → render next → sweep in from the opposite side */
        frame.style.transition = "transform 180ms cubic-bezier(.3,.1,.7,.4), opacity 160ms ease";
        frame.style.transform = `translate3d(0, ${(dy > 0 ? 24 : -24)}%, 0) scale(0.94)`;
        frame.style.opacity = "0";
        setTimeout(() => {
          step(dir);
          if (!S.el) return;
          const next = S.el.querySelector(".viewer-frame") as HTMLElement;
          next.style.transition = "none";
          next.style.transform = `translate3d(0, ${(dy > 0 ? -16 : 16)}%, 0) scale(0.97)`;
          next.style.opacity = "0.3";
          requestAnimationFrame(() => {
            next.style.transition = "transform 240ms cubic-bezier(.2,.8,.2,1), opacity 220ms ease";
            next.style.transform = "";
            next.style.opacity = "";
            setTimeout(() => clearInline(next), 260);
          });
        }, 180);
      }, { passive: true });

      /* A system gesture (notification shade, call, navigation) cancels the touch
         stream. Settle the frame instead of leaving it mid-transform. */
      el.addEventListener("touchcancel", () => {
        if (!active) return;
        active = false;
        axis = null;
        springBack();
      }, { passive: true });

      /* Mouse wheel on desktop — vertical only, one post per notch */
      el.addEventListener("wheel", (e) => {
        if (isZoomed() || wallOpen() || e.ctrlKey || e.metaKey) return;
        if ((e.target as Element).closest(".viewer-info-card, .viewer-caption.expanded, .viewer-strip, .viewer-wall")) return;
        const now = Date.now();
        if (now - S.wheelTimer < 320) return;
        if (Math.abs(e.deltaY) > 35) {
          S.wheelTimer = now;
          step(e.deltaY > 0 ? 1 : -1);
        }
      }, { passive: true });
    }

    function bindKeys(): void {
      const b = (k: string, fn: (e: KeyboardEvent) => void, desc: string): (() => void) => keys.bind("viewer", k, fn, { desc });
      b("escape", () => {
        if (wallOpen()) closeWall();
        else if (isZoomed()) setZoom(Z.reset());
        else if (S.showInfo) toggleInfo();
        else close();
      }, "Close viewer");
      /* while a still is zoomed, arrows nudge the view instead of changing post */
      const nudge = (dx: number, dy: number): boolean => {
        if (wallOpen()) return true;           // the wall owns the arrows
        if (!isZoomed() || !S.zoomApi) return false;
        S.zoomApi.pan(dx, dy);                 // the binder owns the geometry, not this file
        return true;
      };
      b("arrowright", () => { if (!nudge(-90, 0)) stepMedia(1); }, "Next media in album");
      b("arrowleft", () => { if (!nudge(90, 0)) stepMedia(-1); }, "Previous media in album");
      b("j", () => step(1), "");
      b("k", () => step(-1), "");
      b("arrowdown", () => { if (!nudge(0, -90)) step(1); }, "");
      b("arrowup", () => { if (!nudge(0, 90)) step(-1); }, "");
      b("plus", () => zoomBy(1.5), "Zoom in");
      b("equal", () => zoomBy(1.5), "Zoom in");
      b("minus", () => zoomBy(1 / 1.5), "Zoom out");
      b("0", () => setZoom(Z.reset()), "Reset zoom");
      b("g", () => (wallOpen() ? closeWall() : openWall()), "All images");
      b("d", () => saveCurrent(), "Save image");
      b("s", () => { const p = current(); if (p) actions.star(p); }, "Star");
      b("c", () => { const p = current(); if (p) actions.addToCollection(p.id); }, "Add to collection");
      b("o", () => { const p = current(); if (p) actions.openOnX(p); }, "Open original post");
      b("w", () => { close(false); actions.watch(S.ids, S.index, { label: S.label }); }, "Watch from here");
      b("space", () => { if (S.handle) S.handle.toggle(); }, "Play / pause");
      b("m", () => playback.toggleMuted(), "Mute / unmute");
      b("x", () => toggleFit(), "Toggle fit mode");
      b("i", () => toggleInfo(), "Toggle details");
      b("tab", (e) => {
        const p = current();
        if (p && p.media.length > 1) {
          /* inside an album, Tab walks the album; past the last still it moves on */
          if (e) e.preventDefault();
          const last = S.mediaIndex >= p.media.length - 1;
          if (!last || isZoomed()) stepMedia(1);
          else { setZoom(Z.reset()); step(1); }
        }
      }, "Next image in post");
      keys.push("viewer");
    }

    return {
      id: "viewer",
      title: "Viewer",
      icon: "maximize",
      route: null,
      nav: false,
      order: 900,
      init(): void { events.bus.on(EV.VIEWER_OPEN, open); },
      open,
      close,
      commands: (): FeatureCommand[] => [],
    };
  });
