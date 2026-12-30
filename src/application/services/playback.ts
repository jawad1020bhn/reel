/* app.playback — one place that knows how <video> elements should behave:
   source attachment through the PlayerEngine port, global mute/speed,
   resume positions, progress persistence, "seen" bookkeeping, and the rule
   that only one video plays at a time. Features own the DOM; this owns the policy. */
XR.define("app.playback", ["app.ports.mediaResolver", "app.activity", "app.prefs", "core.events", "core.domain.events", "core.util"],
  function (resolver: MediaResolverPort, activity: ActivityModule, prefs: PrefsModule, events: { bus: EventBus }, EV: EventsModule, util: UtilModule) {
    "use strict";

    /* The player engine and its prefetcher are resolved on first use, not at boot: only
       Watch and the Viewer ever attach a <video>, and both load those two modules with
       their own chunk. The shell only ever touches mute/speed/pauseAll, which need none
       of them. This keeps ~18K off the eager chain. */
    /* assertPort is still applied — just on first use instead of at boot, so a broken
       player module fails with the same message, only later. */
    let portsRef: { assertPort?: (name: string, impl: unknown) => unknown } | null = null;
    let portsProbed = false;
    const check = (name: "playerEngine" | "mediaPrefetch", impl: unknown): void => {
      /* The boot-time assertPort loop skips these two (their modules are lazy); the same
         check runs here on first use. A pure-VM test that provides the port directly and
         never defines app.ports simply has no ports module to ask. */
      if (!portsProbed) { portsProbed = true; try { portsRef = XR.resolve("app.ports") as { assertPort?: (name: string, impl: unknown) => unknown }; } catch { portsRef = null; } }
      if (portsRef?.assertPort) portsRef.assertPort(name, impl);
    };
    const engine = (): PlayerEnginePort => { const impl = XR.resolve("app.ports.playerEngine") as PlayerEnginePort; check("playerEngine", impl); return impl; };
    const prefetch = (): MediaPrefetchPort => { const impl = XR.resolve("app.ports.mediaPrefetch") as MediaPrefetchPort; check("mediaPrefetch", impl); return impl; };
    const state: PlaybackState = { muted: prefs.get("startMuted"), speed: prefs.get("speed") || 1, active: null, userUnmuted: false };
    const handles = new Set<PlaybackHandle>();
    const MIN_PROGRESS_SECONDS = 45;

    const emit = (): void => { events.bus.emit(EV.PLAYBACK_CHANGED, { muted: state.muted, speed: state.speed, active: state.active?.media.id || null }); };
    prefs.onChange(({ patch }) => { if ("speed" in patch) setSpeed(patch.speed!); });

    function setMuted(on: boolean): void { state.muted = !!on; if (!on) state.userUnmuted = true; for (const h of handles) { h.video.muted = state.muted; h.syncAudioTrack?.(); } emit(); }
    const toggleMuted = (): void => setMuted(!state.muted);
    function setSpeed(s: number): void { state.speed = util.clamp(Number(s) || 1, 0.25, 3); for (const h of handles) { h.video.playbackRate = state.speed; h.syncAudioTrack?.(); } emit(); }

    /** Prepare a <video> for a media item and return its handle. */
    function wire(video: HTMLVideoElement, media: Media, opts: PlaybackWireOptions = {}): PlaybackHandle {
      video.muted = state.muted;
      video.playbackRate = state.speed;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.preload = opts.preload || "metadata";
      video.loop = opts.loop ?? (prefs.get("loopShorts") && media.duration > 0 && media.duration <= 60);
      if (media.poster) video.poster = resolver.poster(media, opts.posterSize || "medium");

      let attached = false, destroyed = false, lastSave = 0, seenTimer = 0;
      let playPromise: Promise<unknown> | null = null, playSeq = 0;
      let resumeListener: (() => void) | null = null;
      let engineAttachment: PlayerAttachment | null = null;
      const h: PlaybackHandle = {
        video, media, post: opts.post || null,
        get isActive(): boolean { return state.active === h; },
        attach() {
          if (destroyed) return null;
          if (attached) return engineAttachment!
          attached = true;
          /* A pooled element is already attached. engine.attach() starts with detach(),
             so calling it again would clear src and load() — destroying the very decoder
             that made the swipe instant. Adopt the live record instead. */
          const live = engine().reuse ? engine().reuse(video) : null;
          engineAttachment = live || engine().attach(video, media, { localDir: prefs.get("localMediaDir") });
          if (live) {
            /* A reused element keeps its position, which is right when progress is
               remembered and wrong when it is not: the user asked for "start over", and a
               recycled decoder would silently open mid-clip. */
            if (opts.resume === false || !prefs.get("rememberProgress")) {
              try { video.currentTime = 0; } catch { /* not seekable yet */ }
            }
          }
          if (opts.resume !== false && prefs.get("rememberProgress")) {
            const e = activity.progressEntry(media.id);
            if (e && e.t > 3) {
              const apply = () => { if (destroyed) return; try { video.currentTime = e.t; } catch { /* not seekable yet */ } };
              if (video.readyState >= 1) apply(); else { resumeListener = apply; video.addEventListener("loadedmetadata", apply, { once: true }); }
            }
          }
          return engineAttachment;
        },
        play(): Promise<unknown> {
          if (destroyed) return Promise.resolve();
          if (playPromise) return playPromise;
          const seq = ++playSeq;
          const attachment = h.attach();
          const attemptPlay = () => {
            if (destroyed || seq !== playSeq) return Promise.resolve();
            return video.play().catch((err: DOMException | undefined) => {
              if (!destroyed && seq === playSeq && err && err.name === "NotAllowedError" && !video.muted) { // autoplay with sound blocked → retry muted
                state.muted = true; video.muted = true; emit();
                return video.play().catch(() => {});
              }
            });
          };
          const ready = attachment && attachment.ready;
          const pending = ready && typeof ready.then === "function"
            ? ready.then((canPlay) => canPlay === false ? undefined : attemptPlay())
            : attemptPlay();
          const tracked = Promise.resolve(pending).finally(() => { if (playPromise === tracked) playPromise = null; });
          playPromise = tracked;
          return tracked;
        },
        pause(): void {
          // Pause now, not after an asynchronous attach/play settles. A later
          // activation must not be paused by a stale promise from the last swipe.
          ++playSeq; playPromise = null;
          if (!destroyed) video.pause();
        },
        toggle(): Promise<unknown> | void { return video.paused && !playPromise ? h.play() : h.pause(); },
        seek(sec: number): void { try { video.currentTime = util.clamp(sec, 0, video.duration || media.duration || sec); } catch { /* ignore */ } },
        seekBy(delta: number): void { h.seek((video.currentTime || 0) + delta); },
        activate(): Promise<unknown> {
          if (state.active && state.active !== h) state.active.deactivate();
          state.active = h;
          clearTimeout(seenTimer);
          const post = h.post;
          if (post) seenTimer = setTimeout(() => activity.noteOpen(post), 1500);
          emit();
          return h.play();
        },
        deactivate(): void {
          clearTimeout(seenTimer);
          if (state.active === h) { state.active = null; emit(); }
          h.pause();
          saveNow(true);
        },
        destroy(): void {
          if (destroyed) return;
          destroyed = true;
          h.deactivate();
          handles.delete(h);
          if (resumeListener) video.removeEventListener("loadedmetadata", resumeListener);
          video.removeEventListener("timeupdate", onTime);
          video.removeEventListener("ended", onEnded);
          engine().detach(video);
        },
        /**
         * Release the handle but leave the element and its decoder intact, because
         * ui.videoPool is keeping it warm. The difference from destroy() is exactly
         * engine.detach(), whose last act is `removeAttribute("src"); load()` — that
         * discards the decoder and every buffered byte, which is the cost the pool exists
         * to avoid. Everything that would double-fire on a rebind is unbound here, so the
         * element is inert while it sits in the pool.
         */
        poolDetach(): void {
          if (destroyed) return;
          destroyed = true;
          clearTimeout(seenTimer);
          ++playSeq; playPromise = null;
          if (resumeListener) video.removeEventListener("loadedmetadata", resumeListener);
          video.removeEventListener("timeupdate", onTime);
          video.removeEventListener("ended", onEnded);
          try { video.pause(); } catch { /* already paused */ }
          killAudio(false);
          if (state.active === h) { state.active = null; emit(); }
          saveNow(true);
          handles.delete(h);
          /* NOTE: deliberately no engine.detach(video) — the source stays attached so the
             decoder survives. engine.attach() calls detach() first, so re-wiring a pooled
             element is still correct if it ever comes back through wire(). */
        },
      };
      function saveNow(force: boolean): void {
        if (!prefs.get("rememberProgress")) return;
        const d = video.duration || media.duration;
        if (!(d >= MIN_PROGRESS_SECONDS)) return;
        const now = Date.now();
        if (!force && now - lastSave < 4000) return;
        lastSave = now;
        activity.saveProgress(media.id, video.currentTime, d);
      }
      /* ---- warm-ahead: pull the rest of the clip into memory while it plays, so a seek
         anywhere inside it is a local operation. Duration and bitrate let the cache refuse
         something that could never fit before it costs a request. */
      let warmTried = false;
      function warmThis(): void {
        if (destroyed || video.paused || warmTried || !prefs.get("preload")) return;
        const src = engine().currentSource ? engine().currentSource(video) : null;
        const url = src && src.type !== "hls" ? src.url : "";
        if (!url) return;
        warmTried = true;
        const duration = video.duration || media.duration || 0;
        const bitrate = Number((media.sources || []).find((x) => x && x.url === url)?.bitrate) || 0;
        prefetch().warmAhead(video, url, { duration, bitrate });
      }
      function onTime(): void { saveNow(false); warmThis(); if (opts.onProgress) opts.onProgress(video.currentTime, video.duration || media.duration); }
      function onEnded(): void { activity.clearProgress(media.id); if (opts.onEnded) opts.onEnded(h); }

      /* ---- Reddit CMAF: the playable files are silent; a separate <audio> carries the
         sound. The element is created here and appended to <body> (muted with the video)
         — it is a track, not a node the features must know about.
         Candidates: the file the extension downloaded (local media folder), then the remote
         audio URL. When every candidate fails the video keeps playing muted, and the feature
         learns why through "xr:audio-unavailable" on the video element. */
      const audioCandidates: MediaVariant[] = media.kind === "video" && resolver.audio ? resolver.audio(media, { localDir: prefs.get("localMediaDir") }) : [];
      let audioEl: HTMLAudioElement | null = null, audioIdx = 0;
      const killAudio = (notify: boolean): void => {
        if (!audioEl) return;
        const dead = audioEl; audioEl = null;
        try { dead.pause(); dead.removeAttribute("src"); dead.load(); dead.remove(); } catch { /* ignore */ }
        if (notify) video.dispatchEvent(new CustomEvent("xr:audio-unavailable", { detail: { media: media.id, url: audioCandidates[Math.min(audioIdx, audioCandidates.length - 1)]?.url || "" } }));
      };
      function onAudioError(): void {
        if (!audioEl) return;
        audioIdx++;
        if (audioIdx >= audioCandidates.length) return killAudio(true);
        audioEl.src = audioCandidates[audioIdx].url;
        runAudio();
      }
      function runAudio(): void {
        if (!audioEl || video.paused) return;
        /* When the ladder fell all the way back to the (master) HLS stream, that stream
           carries its own sound — the side track must not double it. */
        const nowOnHls = engine().currentSource?.(video)?.type === "hls" || /\.m3u8(\?|$)/i.test(video.currentSrc || "");
        if (nowOnHls) return killAudio(false);
        if (!audioEl.src) audioEl.src = audioCandidates[audioIdx].url;
        audioEl.muted = state.muted;
        audioEl.playbackRate = state.speed;
        try { audioEl.currentTime = video.currentTime; } catch { /* not seekable yet */ }
        audioEl.play().catch(() => { /* blocked: the video handle's muted retry covers it */ });
      }
      const onAudioSeeked = (): void => { if (audioEl) { try { audioEl.currentTime = video.currentTime; } catch { /* ignore */ } } };
      const onAudioDrift = (): void => {
        if (!audioEl || video.paused || audioEl.muted) return;
        if (Math.abs((audioEl.currentTime || 0) - video.currentTime) > 0.35) onAudioSeeked();
      };
      const onAudioPause = (): void => { audioEl?.pause(); };
      if (audioCandidates.length && typeof document !== "undefined") {
        audioEl = document.createElement("audio");
        audioEl.preload = "none";
        audioEl.muted = state.muted;
        audioEl.playbackRate = state.speed;
        audioEl.loop = video.loop;
        audioEl.addEventListener("error", onAudioError);
        video.addEventListener("play", runAudio);
        video.addEventListener("pause", onAudioPause);
        video.addEventListener("ended", onAudioPause);
        video.addEventListener("seeked", onAudioSeeked);
        video.addEventListener("timeupdate", onAudioDrift);
        document.body.appendChild(audioEl); /* a detached element would play, but an attached one is visible to devtools and dies with the page */
      }
      /* The handle grows audio awareness without the features knowing. */
      h.syncAudioTrack = () => { if (audioEl) { audioEl.muted = state.muted; audioEl.playbackRate = state.speed; } };
      const plainDestroy = h.destroy;
      const plainPoolDetach = h.poolDetach;
      /* One unbind, used by both exits. The audio ladder binds five listeners to the
         video element; if a pooled element kept them, every reuse would add a second set
         (and a third, and a fourth) and the audio track would be paused, seeked and
         re-synced several times per event. */
      const unbindAudio = (): void => {
        video.removeEventListener("play", runAudio);
        video.removeEventListener("pause", onAudioPause);
        video.removeEventListener("ended", onAudioPause);
        video.removeEventListener("seeked", onAudioSeeked);
        video.removeEventListener("timeupdate", onAudioDrift);
        killAudio(false);
      };
      h.destroy = () => { unbindAudio(); plainDestroy(); };
      h.poolDetach = () => { unbindAudio(); plainPoolDetach(); };

      video.addEventListener("timeupdate", onTime);
      video.addEventListener("ended", onEnded);
      handles.add(h);
      return h;
    }

    /** Pause everything (route change, lock, tab hidden). */
    function pauseAll(): void { for (const h of handles) h.pause(); if (state.active) { state.active = null; emit(); } }
    function resumeActive(): void { if (state.active) state.active.play(); }

    return {
      wire, pauseAll, resumeActive, setMuted, toggleMuted, setSpeed, MIN_PROGRESS_SECONDS,
      get muted(): boolean { return state.muted; },
      get speed(): number { return state.speed; },
      get active(): PlaybackHandle | null { return state.active; },
    };
  });
