/* ui.imageWall — "see the whole list at a glance". The grid was written for the
   Viewer; Watch needs exactly the same thing (press `g` on a photo in the feed),
   so the markup, the bounded window and the keyboard model live here and each
   screen only says what a pick means.

   openImageWall({
     ids, index, label, host,
     media: { thumb(m, w) },          // image source + lazy loader
     catalog: { post(id) },
     render: { icon(name, size, opts) },
     onPick(index)                    // the caller jumps its own stage
   }) → { el, close(), isOpen(), build(from) }

   Only a window of `SIZE` posts around the current index is mounted, so opening
   the wall on a 2,500-post list never builds 2,500 nodes on a phone. */
XR.define("ui.imageWall", ["ui.dom", "ui.icons", "ui.imageWallMath"], function (dom, icons, Wall) {
  "use strict";
  const h = dom.h;
  const SIZE = 60;

  function openImageWall(opts) {
    const { ids, index, label, host, media, catalog } = opts;
    if (!ids || !ids.length || !host) return null;
    const paint = (name, size, o) => (opts.render?.icon || icons.icon)(name, size, o);

    const el = h("div.viewer-wall", { role: "dialog", "aria-modal": "true", "aria-label": "All images in this list", tabindex: "-1" });
    const grid = h("div.viewer-wall-grid");
    const head = h("header.viewer-wall-head",
      h("b.viewer-wall-title", "All images"),
      h("span.viewer-wall-count.muted", `${ids.length} in “${label || "this list"}”`),
      h("button.btn.btn-icon.viewer-wall-close", { title: "Close wall (Esc)", "aria-label": "Close wall", onclick: () => close() }, paint("x", 18)));
    const more = h("div.viewer-wall-more",
      h("button.btn", { onclick: () => build(Math.max(0, from - SIZE)) }, "Earlier"),
      h("button.btn", { onclick: () => build(Math.min(ids.length - SIZE, from + SIZE)) }, "Later"));

    let from = Wall.window(ids.length, index, SIZE).from;
    let live = true;

    function build(next) {
      from = Math.max(0, Math.min(Number(next) || 0, Math.max(0, ids.length - SIZE)));
      dom.clear(grid);
      const to = Math.min(ids.length, from + SIZE);
      for (let i = from; i < to; i++) {
        const p = catalog.post(ids[i]);
        if (!p) continue;
        const m = p.media[0];
        const src = m ? media.thumb(m, 200) : "";
        const img = h("img", { alt: "", loading: "lazy", decoding: "async", src });
        if (m) media.lazy?.(img, src);
        grid.appendChild(h("button.viewer-wall-cell", {
          class: i === index ? "on" : "",
          title: `${i + 1} · @${p.author?.username || ""}`,
          "aria-label": `Image ${i + 1} of ${ids.length}${p.author ? ", by @" + p.author.username : ""}`,
          "aria-current": i === index ? "true" : "false",
          onclick: () => { close(); if (i !== index) opts.onPick?.(i); },
        }, img,
          m && m.kind !== "photo" ? h("span.viewer-wall-kind", paint("play", 12, { filled: true })) : null,
          p.media.length > 1 ? h("span.viewer-wall-badge", String(p.media.length)) : null));
      }
      el.classList.toggle("has-prev", from > 0);
      el.classList.toggle("has-next", from + SIZE < ids.length);
    }

    el.append(head, grid, more);
    host.appendChild(el);
    build(from);
    /* bring the current cell into view without scrolling the stage under it */
    requestAnimationFrame(() => {
      if (!live) return;
      el.classList.add("in");
      const on = el.querySelector(".viewer-wall-cell.on");
      on?.scrollIntoView?.({ block: "center", inline: "center" });
      (on || el.querySelector(".viewer-wall-close"))?.focus?.({ preventScroll: true });
    });

    function close() {
      if (!live) return;
      live = false;
      el.classList.remove("in");
      setTimeout(() => el.remove(), 160);
      opts.onClose?.();
    }

    return { el, build, close, isOpen: () => live, get from() { return from; } };
  }

  return { openImageWall, SIZE };
});
