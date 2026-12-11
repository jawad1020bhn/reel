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

   It is a dialog, so it behaves like one: focus moves in on open and returns to
   where it was on close, arrows/PageUp/PageDown walk the grid (Wall.move), Home
   and End jump to the ends of the mounted window, Enter picks, Escape closes. A
   post that is not resolved yet (a source still loading) is painted as a
   skeleton and is not clickable, instead of leaving a hole in the grid.

   Only a window of `SIZE` posts around the current index is mounted, so opening
   the wall on a 2,500-post list never builds 2,500 nodes on a phone. */
XR.define("ui.imageWall", ["ui.dom", "ui.icons", "ui.imageWallMath"], function (dom, icons, Wall) {
  "use strict";
  const h = dom.h;
  const SIZE = 60;

  function openImageWall(opts) {
    const { ids, index, label, host, media, catalog } = opts;
    if (!ids || !ids.length || !host) return null;
    const COLUMNS = Wall.columns((host.getBoundingClientRect?.().width) || 0);
    const previousFocus = document.activeElement;
    let cursor = index;
    const paint = (name, size, o) => (opts.render?.icon || icons.icon)(name, size, o);

    const el = h("div.viewer-wall", { role: "dialog", "aria-modal": "true", "aria-label": "All images in this list", tabindex: "-1" });
    const grid = h("div.viewer-wall-grid", { role: "row", "aria-label": "Images" });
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
        if (!p) {
          /* not resolved yet: hold the slot at its real size and say so */
          grid.appendChild(h("div.viewer-wall-cell.is-pending", { role: "presentation", "aria-hidden": "true" }));
          continue;
        }
        const m = p.media[0];
        const src = m ? media.thumb(m, 200) : "";
        const img = h("img", { alt: "", loading: "lazy", decoding: "async", src });
        if (m) media.lazy?.(img, src);
        grid.appendChild(h("button.viewer-wall-cell", {
          class: i === index ? "on" : "",
          title: `${i + 1} · @${p.author?.username || ""}`,
          "aria-label": `Image ${i + 1} of ${ids.length}${p.author ? ", by @" + p.author.username : ""}`,
          "aria-current": i === index ? "true" : "false",
          /* the grid is one tab stop; arrows move the cursor inside it */
          tabindex: i === index ? "0" : "-1",
          onclick: () => pick(i),
        }, img,
          m && m.kind !== "photo" ? h("span.viewer-wall-kind", paint("play", 12, { filled: true })) : null,
          p.media.length > 1 ? h("span.viewer-wall-badge", String(p.media.length)) : null));
      }
      el.classList.toggle("has-prev", from > 0);
      el.classList.toggle("has-next", from + SIZE < ids.length);
      el.setAttribute("aria-rowcount", String(ids.length));
      cursor = Math.max(from, Math.min(index, to - 1));
      cursorAt(index);
    }

    /** Keep the marked cell visible without moving the stage under the wall. */
    function cellAt(i) { return grid.childNodes[i - from] || null; }
    function cursorAt(i) {
      cursor = Math.max(0, Math.min(ids.length - 1, i));
      for (const c of grid.childNodes) if (c.getAttribute) c.setAttribute("tabindex", "-1");
      const cell = cellAt(cursor);
      if (cell?.setAttribute) { cell.setAttribute("tabindex", "0"); cell.scrollIntoView?.({ block: "nearest" }); }
    }
    function pick(i) { close(); if (i !== index) opts.onPick?.(i); }

    function onKey(e) {
      if (!live) return;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[e.key];
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault(); e.stopPropagation();
        jumpTo(e.key === "Home" ? 0 : ids.length - 1);
        return;
      }
      if (e.key === "PageDown" || e.key === "PageUp") {
        e.preventDefault(); e.stopPropagation();
        jumpTo(cursor + (e.key === "PageDown" ? 1 : -1) * SIZE * COLUMNS);
        return;
      }
      if (step === undefined) return;
      e.preventDefault(); e.stopPropagation();
      const next = Wall.move(cursor, e.key, COLUMNS, ids.length);
      if (next < from || next >= from + SIZE) build(Math.max(0, next - Math.floor(SIZE / 2)));
      cursorAt(next);
    }
    /** Move the cursor, re-windowing when it leaves the mounted slice. */
    function jumpTo(i) {
      const at = Math.max(0, Math.min(ids.length - 1, i));
      if (at < from || at >= from + SIZE) build(Math.max(0, at - Math.floor(SIZE / 2)));
      else cursorAt(at);
    }
    el.append(head, grid, more);
    host.appendChild(el);
    build(from);
    el.addEventListener("keydown", onKey);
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
      el.removeEventListener("keydown", onKey);
      el.classList.remove("in");
      setTimeout(() => el.remove(), 160);
      /* a dialog returns focus to what opened it */
      if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
      opts.onClose?.();
    }

    return { el, build, close, isOpen: () => live, get from() { return from; } };
  }

  return { openImageWall, SIZE };
});
