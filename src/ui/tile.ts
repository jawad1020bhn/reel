/* ui.tile — the post card used by rails and grids: artwork with an always-on scrim,
   dark meta chips, a corner tag for fresh saves, and a 500ms hover-intent that opens
   the floating preview (ui.preview) instead of scaling. See TileOptions. */
XR.define("ui.tile", ["ui.dom", "ui.icons", "ui.preview", "ui.viewerTransition"], function (dom: DomModule, icons: IconsModule, preview: PreviewModule, viewerTransition: ViewerTransitionModule) {
  "use strict";
  const h = dom.h;

  function aspectFor(post: Post, shape?: TileShape | string): number {
    if (shape === "square") return 1;
    if (shape === "portrait") return 3 / 4;
    if (shape === "poster") return 2 / 3;
    if (shape === "wide") return 16 / 9;
    const m = post.media[0];
    const a = m ? m.aspect || 1 : 1;
    return Math.min(2.2, Math.max(0.5, a));
  }

  function createTile(post: Post, ctx: TileContext, opts: TileOptions = {}): TileHandle {
    const media = post.media[0];
    const kind = ctx.kindOf(post);
    const width = opts.width || 240;
    const aspect = aspectFor(post, opts.shape || "natural");

    /* priority tiles (first row of the first shelves) skip lazy loading and fetch at high priority */
    const img = h("img.tile-img", { alt: media?.alt || "", loading: opts.priority ? "eager" : "lazy", decoding: "async", draggable: false, fetchpriority: opts.priority ? "high" : undefined });
    const reveal = (): void => { img.classList.add("is-loaded"); };
    img.addEventListener("load", reveal, { once: true });
    if (media) {
      const src = ctx.thumb(media, width);
      /* Edition 06: real srcset per slot. Lazy tiles park it in data-srcset and
         the shared loader promotes it at intersect time (app.media observer). */
      const still = ctx.still?.(media, width);
      if (still?.srcset) {
        img.sizes = still.sizes;
        if (opts.lazy && ctx.lazy) img.dataset.srcset = still.srcset; else img.srcset = still.srcset;
      }
      if (opts.lazy && ctx.lazy) ctx.lazy(img, src); else img.src = src;
      if (img.complete && img.naturalWidth > 0) reveal();
      img.addEventListener("error", () => { img.removeAttribute("srcset"); img.removeAttribute("sizes"); delete img.dataset.srcset; if (!img.dataset.fallback && media.poster && media.poster !== media.thumb) { img.dataset.fallback = "1"; img.src = ctx.thumb({ ...media, thumb: media.poster }, width); } else { reveal(); el.classList.add("tile-broken"); } }, { once: false });
    } else reveal();

    /* dark meta chips, bottom-left over the scrim */
    const badges = h("div.tile-badges");
    if (kind === "gif") badges.appendChild(h("span.badge.badge-dark", "GIF"));
    else if (media && media.kind === "video" && media.duration) badges.appendChild(h("span.badge.badge-dark", icons.icon("play", 10, { filled: true }), dom.duration(media.duration)));
    if (post.media.length > 1) badges.appendChild(h("span.badge.badge-dark", icons.icon("layers", 11), String(post.media.length)));
    const flagBadge = h("span.badge.badge-flag", { style: { display: "none" } });
    badges.appendChild(flagBadge);
    if (media && media.posterOnly) { flagBadge.style.display = ""; flagBadge.replaceChildren(icons.icon("image", 10), "poster"); flagBadge.title = "Only the poster frame is available"; }

    const tag = opts.tag ? h("span.tile-tag", opts.tag) : null;
    const star = h("span.tile-star", icons.icon("star", 13, { filled: true }));
    const progress = h("div.tile-progress", h("i"));
    const more = h("button.tile-more", { "aria-label": "More", onclick: (e: MouseEvent) => { e.stopPropagation(); opts.onMenu?.(post, e); } }, icons.icon("more", 15));
    const check = opts.onToggleSelect ? h("span.tile-check", { "aria-hidden": "true" }, icons.icon("check", 13)) : null;

    const info = opts.info === "never" ? null : h("div.tile-info",
      h("button.tile-creator", { onclick: (e: Event) => { e.stopPropagation(); opts.onCreator?.(post.author.username); } },
        post.author.avatar ? h("img.avatar.avatar-xs", { src: ctx.avatar(post, 24), alt: "", loading: "lazy" }) : h("span.avatar.avatar-xs.avatar-fallback", post.author.username[0]?.toUpperCase()),
        h("span.tile-handle", "@" + post.author.username)),
      post.metrics.likes ? h("span.tile-likes", icons.icon("heart", 11, { filled: true }), dom.compact(post.metrics.likes)) : null,
      post.text ? h("p.tile-caption", post.text) : null);

    const el = h("article.tile", {
      class: `tile-${kind} ${opts.info === "always" ? "tile-info-always" : ""}`,
      dataset: { id: post.id, index: String(opts.index ?? "") },
      "aria-label": `${post.author.name}: ${post.text ? post.text.slice(0, 80) : kind}`,
      style: { "--aspect": aspect.toFixed(3) },
    }, h("div.tile-media", h("span.tile-skel", { "aria-hidden": "true" }), img, h("div.tile-scrim"), badges, tag, star, progress, more, check, kind === "short" || kind === "long" ? h("span.tile-play", icons.icon("play", 24, { filled: true })) : null), info);

    const opener = h("button.tile-open", { type: "button", "aria-label": `${post.author.name}: ${post.text ? post.text.slice(0, 80) : kind}` });
    (el.querySelector(".tile-media") as HTMLElement).prepend(opener);
    /* Hover-only metadata is supplementary, not invisible interactive content: inert
       until pointer/keyboard focus reveals it. Compact phone rows and Always stay exposed. */
    let infoFocusFrame = 0;
    function syncInfo(): void {
      if (!info) return;
      const compact = document.documentElement.dataset.hover !== "on" || document.documentElement.dataset.touch === "on" || innerWidth < 768;
      const expanded = opts.info === "always" || compact || el.matches(":hover, :focus-within");
      info.inert = !expanded;
      info.setAttribute("aria-hidden", expanded ? "false" : "true");
    }
    el.addEventListener("pointerenter", syncInfo);
    el.addEventListener("pointerleave", syncInfo);
    el.addEventListener("focusin", syncInfo);
    el.addEventListener("focusout", () => { cancelAnimationFrame(infoFocusFrame); infoFocusFrame = requestAnimationFrame(syncInfo); });
    window.addEventListener("resize", syncInfo, { passive: true });
    syncInfo();
    const open = (e: MouseEvent): void => {
      if (opts.onToggleSelect && opts.selectActive?.()) { opts.onToggleSelect(post, e); return; }
      /* Name this tile as the Viewer's origin before the open is dispatched. The browser
         snapshots on the next frame, and the snapshot is only useful if the shared name is
         already on the box the user touched. Harmless when the open turns out to be Watch
         instead of the Viewer: ui.viewerTransition never sets a destination stage, so the
         name is released without a transition running. */
      if (!(e && (e.shiftKey || e.altKey)) && kind === "photo") viewerTransition.setOrigin(el);
      opts.onOpen?.(post, e);
    };
    el.addEventListener("click", open as EventListener);
    el.addEventListener("keydown", (e: KeyboardEvent) => { if (e.target === opener && e.key === "s" && opts.onStar) { e.preventDefault(); opts.onStar(post); } });
    /* Android fires contextmenu for the same long-press that already opened the
       sheet at 450ms. Whichever arrives first wins; the other is swallowed. */
    let lastLongPress = 0;
    el.addEventListener("contextmenu", (e: MouseEvent) => {
      if (!opts.onMenu) return;
      e.preventDefault();
      if (Date.now() - lastLongPress < 900) return;
      cancelPress();
      opts.onMenu(post, e);
    });

    /* Touch long-press (450ms): peek the post (muted video preview) everywhere
       except Library selection, where it toggles selection instead. The overflow
       button remains the menu everywhere. Cancelled by any scroll/drag; the
       click that follows the release is swallowed via `pressed`. */
    let pressTimer = 0, pressed = false, px = 0, py = 0, peekOpen = false;
    const cancelPress = () => { clearTimeout(pressTimer); pressTimer = 0; };
    const closePeek = (): void => { if (peekOpen) { peekOpen = false; preview.close(); } };
    el.addEventListener("pointerdown", (e: PointerEvent) => {
      if (e.pointerType !== "touch" || opts.selectActive?.()) return;
      if (!opts.onToggleSelect && !opts.onMenu && opts.peek !== true) return;
      px = e.clientX; py = e.clientY; pressed = false;
      cancelPress();
      pressTimer = setTimeout(() => {
        pressTimer = 0; pressed = true; lastLongPress = Date.now(); opts.vibrate?.(15);
        if (opts.onToggleSelect) { opts.onToggleSelect(post, e as unknown as MouseEvent); return; }
        if (opts.peek) {
          peekOpen = true;
          preview.open({ el, post, ctx, opts: { ...opts, onOpen: (_p: Post, ev: Event) => open(ev as MouseEvent) } });
          return;
        }
        opts.onMenu?.(post, e as unknown as MouseEvent);
      }, 450);
    }, { passive: true });
    el.addEventListener("pointermove", (e: PointerEvent) => { if (Math.abs(e.clientX - px) > 10 || Math.abs(e.clientY - py) > 10) { cancelPress(); closePeek(); } }, { passive: true });
    el.addEventListener("pointerup", () => { cancelPress(); closePeek(); }, { passive: true });
    el.addEventListener("pointercancel", () => { cancelPress(); closePeek(); }, { passive: true });
    el.addEventListener("click", (e: Event) => { if (pressed) { pressed = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    if (opts.blur) el.classList.add("tile-blur");

    /* hover-intent → the floating preview card zooms out of this tile (desktop) */
    let hoverTimer = 0;
    if (opts.hoverPreview) {
      el.addEventListener("pointerenter", (e: PointerEvent) => {
        if (e.pointerType === "touch" || opts.selectActive?.()) return;
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => {
          if (!el.isConnected) return;
          preview.open({ el, post, ctx, opts: { ...opts, width } });
        }, 500);
      });
      el.addEventListener("pointerleave", () => { clearTimeout(hoverTimer); preview.scheduleHide(); });
    }

    const api: TileHandle = {
      el, post,
      update(): void {
        el.classList.toggle("is-seen", !!(opts.seenDim && ctx.isSeen(post.id)));
        el.classList.toggle("is-starred", ctx.isStarred(post.id));
        const dead = !!(ctx.isUnavailable && ctx.isUnavailable(post.id));
        el.classList.toggle("is-unavailable", dead);
        if (dead) { flagBadge.style.display = ""; flagBadge.replaceChildren(icons.icon("alert", 10), "gone"); flagBadge.title = `This media is no longer available on ${post.platform === "reddit" ? "Reddit" : "X"}`; }
        else if (!(media && media.posterOnly)) flagBadge.style.display = "none";
        const dup = ctx.isDuplicate && ctx.isDuplicate(post.id);
        el.classList.toggle("is-dup", !!dup);
        el.classList.toggle("is-selected", opts.isSelected ? !!opts.isSelected(post) : false);
        const p = ctx.progressOf(post);
        progress.style.display = p > 0 ? "" : "none";
        (progress.firstChild as HTMLElement).style.transform = `scaleX(${Math.min(1, p).toFixed(4)})`;
      },
      destroy(): void {
        clearTimeout(hoverTimer); cancelPress(); cancelAnimationFrame(infoFocusFrame);
        window.removeEventListener("resize", syncInfo);
        if (preview.isOpenFor(post.id)) preview.close();
        if (ctx.unlazy) ctx.unlazy(img);
        el.remove();
      },
    };
    api.update();
    return api;
  }
  return { createTile, aspectFor };
});
