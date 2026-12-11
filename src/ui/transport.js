/* ui.transport — the one playback transport bar, shared by Watch and the Viewer.
   Watch and the Viewer had grown two copies of the same control (a 44px touch
   band, one seek per frame, buffer band, time codes, speed chip) with two sets of
   classes and two stylesheets. This owns the markup and the drag/seek logic; the
   callers own the skin (a `kind` class) and what "seek"/"speed" mean.

   makeTransport({ kind, cls, getCurrentTime, getDuration, onSeek, onScrub, onTogglePlay,
                   onSpeed, onToggleMute, speed, speedLabel, unmuted, menu }) →
     { el, seek, scrub, buffer, fill, time, playBtn, speedBtn, muteBtn,
       setTime(t, d), setBuffer(frac), setPlaying(bool), setSpeed(n), setMuted(bool),
       setEnabled(bool), flush(), abort(), destroy() } */
XR.define("ui.transport", ["ui.dom", "ui.icons", "ui.widgets", "core.util"], function (dom, icons, W, util) {
  "use strict";
  const h = dom.h;

  function makeTransport(opts = {}) {
    const {
      kind = "", cls = "", getCurrentTime = () => 0, getDuration = () => 0, menu = false,
      onSeek = () => {}, onScrub = null, onToggleMute = null,
      speedLabel = (n) => (n === 1 ? "1×" : n + "×"),
    } = opts;

    const playBtn = h("button.btn.btn-icon.transport-play", {
      type: "button", title: "Play / pause (Space)", "aria-label": "Play video",
    }, icons.icon("play", 18, { filled: true }));

    const buffer = h("div.transport-buffer");
    const fill = h("div.transport-fill");
    /* A native range keeps keyboard, screen-reader and touch semantics. */
    const seek = h("input.transport-seek", { type: "range", min: 0, max: 100, step: 0.1, value: 0, disabled: true, "aria-label": "Seek video" });
    const scrub = h("div.transport-scrub", { class: kind ? `${kind}-scrub` : "" }, buffer, fill, seek);
    const cur = h("span.transport-cur", "0:00");
    const durLabel = h("span.transport-dur", "0:00");
    const sep = h("span.transport-sep", " / ");
    const time = h("span.transport-time", cur, sep, durLabel);
    const speedText = h("span.transport-speed-text", speedLabel(opts.speed || 1));
    const speedBtn = h("button.btn.btn-icon.transport-speed", {
      type: "button", title: "Playback speed", "aria-label": `Playback speed, ${speedLabel(opts.speed || 1)}`,
      /* a menu opens on this button in Watch, a cycle in the Viewer — say which */
      "aria-haspopup": menu ? "menu" : null,
      onclick: (e) => { e.stopPropagation(); opts.onSpeed?.(speedBtn); },
    }, speedText);
    const muteBtn = onToggleMute ? h("button.btn.btn-icon.transport-mute", {
      type: "button", title: "Mute / unmute (m)", "aria-label": "Mute",
      onclick: (e) => { e.stopPropagation(); onToggleMute(); },
    }, icons.icon(opts.unmuted ? "volume" : "mute", 18)) : null;

    /* One seek per animation frame. Seeking on every `input` makes the browser
       abandon one range request and start another — the classic scrub freeze. */
    const seeker = util.seekCoalescer((t) => onSeek(t));
    let scrubbing = false, enabled = true;

    const currentDuration = () => {
      const d = Number(getDuration() || 0);
      return Number.isFinite(d) && d > 0 ? d : 0;
    };

    function setTime(t, d) {
      const total = Number.isFinite(d) && d > 0 ? d : currentDuration();
      const now = Number.isFinite(t) && t > 0 ? t : 0;
      seek.disabled = !enabled || !(total > 0);
      if (total > 0) {
        seek.value = String(util.clamp(now / total * 100, 0, 100));
        seek.setAttribute("aria-valuetext", `${dom.duration(now)} of ${dom.duration(total)}`);
      }
      cur.textContent = dom.duration(now);
      durLabel.textContent = dom.duration(total);
      if (total > 0) fill.style.width = util.clamp(now / total * 100, 0, 100) + "%";
    }
    /* A clip that failed to load keeps its bar, but a dead range would still look
       seekable: the caller turns the control off instead of hiding it. */
    function setEnabled(on) { enabled = !!on; if (!enabled) seek.disabled = true; }
    function setBuffer(frac) {
      const f = util.clamp(Number(frac) || 0, 0, 1);
      buffer.style.width = (f * 100).toFixed(2) + "%";
    }
    function setPlaying(playing) {
      playBtn.replaceChildren?.(icons.icon(playing ? "pause" : "play", 18, { filled: true }));
      playBtn.setAttribute("aria-label", playing ? "Pause video" : "Play video");
    }
    function setSpeed(n) {
      speedText.textContent = speedLabel(n);
      speedBtn.setAttribute("aria-label", `Playback speed, ${speedLabel(n)}`);
    }
    function setMuted(muted) {
      if (!muteBtn) return;
      muteBtn.replaceChildren?.(icons.icon(muted ? "mute" : "volume", 18));
      muteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    }

    function beginScrub(e) {
      if (e && e.button !== undefined && e.button !== 0) return;
      if (!currentDuration()) return;
      if (e) e.stopPropagation();
      scrubbing = true;
      scrub.classList.add("is-scrubbing");
      onScrub?.(true);
    }
    function endScrub() {
      const was = scrubbing;
      scrubbing = false;
      scrub.classList.remove("is-scrubbing");
      /* Flush even when no pointerdown was seen (a keyboard drag fires `change`
         on its own): a pending position must never be dropped on release. */
      seeker.flush();                       // the position the user let go of wins
      if (was) onScrub?.(false);
    }

    seek.addEventListener("pointerdown", beginScrub);
    seek.addEventListener("input", () => {
      const total = currentDuration();
      if (!total) return;
      const at = Number(seek.value) / 100 * total;
      setTime(at, total);
      seeker.request(at);
    });
    for (const type of ["change", "pointerup", "pointercancel", "lostpointercapture"]) {
      seek.addEventListener(type, endScrub);
    }
    seek.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return;       // Esc belongs to the surface, not the bar
      e.stopPropagation();
      const total = currentDuration();
      const delta = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key];
      if (!total || (delta === undefined && e.key !== "Home" && e.key !== "End")) return;
      e.preventDefault();
      const at = e.key === "Home" ? 0 : e.key === "End" ? total : util.clamp(Number(getCurrentTime() || 0) + delta, 0, total);
      onSeek(at);
      setTime(at, total);
    });

    playBtn.addEventListener("click", (e) => { e.stopPropagation(); opts.onTogglePlay?.(); });

    const parts = [playBtn, scrub, time, speedBtn];
    if (muteBtn) parts.push(muteBtn);
    const el = h("div.transport", { class: [kind ? `transport-${kind}` : "", cls].filter(Boolean).join(" ") }, parts);

    /* One bar, two arrangements. Desktop keeps the single row; a phone stacks the
       seek line above its controls (the Instagram-Reels shape). The owner decides
       which, because only the owner knows the viewport: the class travels, and the
       skin says what the stack looks like (styles/features/watch.css). */
    function stack(on) {
      el.classList.toggle("is-stacked", !!on);
      return bar;
    }

    const bar = {
      el, seek, scrub, buffer, fill, time, speedBtn, muteBtn, playBtn,
      stack,
      setTime, setBuffer, setPlaying, setSpeed, setMuted, setEnabled,
      flush: () => seeker.flush(),
      /* The owner is tearing the bar down mid-drag: land the pending position but
         reset the drag state, so a stale `is-scrubbing` cannot outlive the surface. */
      abort() {
        scrubbing = false;
        scrub.classList.remove("is-scrubbing");
        seeker.flush();
      },
      get scrubbing() { return scrubbing; },
      destroy() { seeker.cancel(); },
    };
    return bar;
  }

  return { makeTransport };
});
