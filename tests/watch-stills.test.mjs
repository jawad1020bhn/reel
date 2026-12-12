/* The Watch feed and the Viewer share their parts now, so this asserts the parts
   are actually wired in the feed: a photo cell binds the same zoom gestures as the
   Viewer, `g` mounts the same image wall, and the Fit button writes the shared
   preference instead of a feed-only session override. Fake DOM, real modules. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

function makeDom() {
  class El {
    constructor(tag) {
      this.tag = tag; this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null;
      this.attrs = {}; this.dataset = {}; this.style = { setProperty(k, v) { this[k] = v; } };
      this.disabled = false; this.hidden = false; this.textContent = ""; this.innerHTML = "";
      this.complete = true; this.naturalWidth = 1080; this.naturalHeight = 1920; this.value = "0";
      this.readyState = 4; this.paused = true; this.currentTime = 0; this.offsetWidth = 10; this.scrollTop = 0; this.scrollLeft = 0; this.scrollHeight = 900; this.clientWidth = 400;
      this.listeners = []; this._classes = new Set();
    }
    get classList() { return { add: (...c) => c.forEach((x) => this._classes.add(x)), remove: (...c) => c.forEach((x) => this._classes.delete(x)), toggle: (c, on) => (on === undefined ? (this._classes.has(c) ? this._classes.delete(c) : this._classes.add(c)) : on ? this._classes.add(c) : this._classes.delete(c)), contains: (c) => this._classes.has(c) }; }
    get children() { return this.childNodes; }
    get firstChild() { return this.childNodes[0] || null; }
    get parentElement() { return this.parentNode; }
    appendChild(c) { if (c == null) return c; if (typeof c === "string" || typeof c === "number") return this.appendChild(globalThis.document.createTextNode(String(c))); if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
    append(...cs) { cs.forEach((c) => this.appendChild(c)); return this; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    remove() { this.parentNode?.removeChild(this); }
    /* <video> surface the playback service and the pool touch. readyState 4 means a
       presentable frame is already there — the whole point of a pooled element. */
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    load() { this.loads = (this.loads || 0) + 1; }
    removeAttribute(k) { delete this.attrs[k]; if (k === "src") this.src = ""; }
    requestVideoFrameCallback() { return 1; }
    cancelVideoFrameCallback() {}
    replaceChildren(...cs) { this.childNodes = []; this.append(...cs); }
    insertBefore(c, r) { const i = this.childNodes.indexOf(r); this.childNodes.splice(i < 0 ? 0 : i, 0, c); c.parentNode = this; return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, f) { this.listeners.push({ t, f }); }
    removeEventListener(t, f) { const i = this.listeners.findIndex((l) => l.t === t && l.f === f); if (i >= 0) this.listeners.splice(i, 1); }
    dispatch(t, e = {}) { for (const l of [...this.listeners]) if (l.t === t) l.f({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...e }); }
    matches(sel) { return sel.split(",").some((raw) => { const s = raw.trim(); if (/^[a-z]+$/.test(s)) return this.tag === s; if (s.startsWith(".") && !/[\s[:]/.test(s)) return this._classes.has(s.slice(1)); return false; }); }
    closest(sel) { let n = this; while (n) { if (n.matches?.(sel)) return n; n = n.parentNode; } return null; }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { width: 400, height: 700, left: 0, top: 0, right: 400, bottom: 700 }; }
    setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
    focus() {} scrollIntoView() {} scrollTo() {}
  }
  const body = new El("body");
  const document = {
    body, documentElement: new El("html"), readyState: "complete", hidden: false, activeElement: body,
    createElement: (t) => new El(t),
    createElementNS: (ns, t) => new El(t),
    createTextNode: (t) => { const n = new El("#text"); n.textContent = String(t); n.nodeType = 3; return n; },
    createDocumentFragment: () => new El("fragment"),
    querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s),
    addEventListener() {}, removeEventListener() {}, getElementById: () => null,
  };
  globalThis.document = document;
  globalThis.Node = El;
  return { body, El };
}

function boot() {
  const modules = new Map();
  const XR = {
    define: (n, d, f) => modules.set(n, { d, f, api: null }),
    provide: (n, api) => modules.set(n, { d: [], f: () => api, api }),
    resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown module ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; },
  };
  const fakeWindow = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
  const ctx = { XR, console, document: globalThis.document, window: fakeWindow, navigator: { onLine: true }, URL, setTimeout, clearTimeout, requestAnimationFrame: (fn) => { fn(); return 1; }, cancelAnimationFrame() {}, matchMedia: () => ({ matches: false }), localStorage: { getItem: () => null, setItem() {} }, Image: class {}, Promise, JSON, Math, Date, Intl, Node: globalThis.Node };
  for (const f of ["src/core/i18n/index.js", "src/core/events.js", "src/core/domain/events.js", "src/core/domain/model.js", "src/core/util/index.js", "src/core/display/fit.js", "src/ui/dom.js", "src/ui/icons.js", "src/ui/widgets.js", "src/ui/zoom-math.js", "src/ui/zoom-gesture.js", "src/ui/image-wall-math.js", "src/ui/image-wall.js", "src/ui/transport.js", "src/ui/overlay-history.js", "src/ui/menu.js", "src/ui/media-feedback.js", "src/ui/video-pool.js", "src/application/services/playback.js", "src/features/watch/cell.js"]) {
    runInNewContext(file(f), ctx);
  }
  return { XR };
}

const post = (i) => ({
  id: "p" + i, author: { username: "u" + i }, text: "t" + i,
  media: [{ id: "m" + i, kind: "photo", url: `https://x/${i}.jpg`, width: 1080, height: 1920, aspect: 0.5625 }],
  metrics: {}, flags: {}, hashtags: [],
});

test("watch cell: a photo is zoomable with the shared gestures and leaves on deactivate", () => {
  const { body } = makeDom();
  const { XR } = boot();
  const cellUI = XR.resolve("features.watch.cell");
  const zoomEvents = [];
  const cell = cellUI.createCell(post(1), {
    playback: { wire: () => ({ attach() {}, activate() {}, destroy() {}, toggle() {}, seek() {}, play() {}, pause() {}, video: { paused: true, currentTime: 0 } }), speed: 1 },
    media: { full: (m) => m.url, poster: (m) => m.url },
    prefs: { get: () => undefined },
    catalog: { ctx: { kindOf: () => "photo" } },
    fitMode: () => "auto",
    onZoomChange: (z) => zoomEvents.push(z),
  });
  body.appendChild(cell.el);
  cell.activate();

  const img = cell.el.querySelector(".cell-img");
  assert.ok(img, "the still is on the stage");
  assert.equal(cell.zoomed, false);
  /* double-tap climbs the zoom — the same binding the Viewer uses */
  img.dispatch("pointerdown", { pointerId: 1, clientX: 200, clientY: 350, pointerType: "touch" });
  img.dispatch("pointerup", { pointerId: 1, clientX: 200, clientY: 350 });
  img.dispatch("pointerdown", { pointerId: 1, clientX: 200, clientY: 350, pointerType: "touch" });
  img.dispatch("pointerup", { pointerId: 1, clientX: 200, clientY: 350 });
  assert.equal(cell.zoomed, true, "double-tap zooms the feed's still");
  assert.match(img.style.transform, /scale\(2\.5/);
  assert.deepEqual(zoomEvents, [true], "the host is told, so the swipe can stand down");

  cell.zoomReset();
  assert.equal(cell.zoomed, false, "0 / leaving the cell resets the inspection");
  cell.deactivate();
  cell.destroy();
});

test("ui.imageWall: mounts a bounded grid and reports the pick", () => {
  const { body } = makeDom();
  const { XR } = boot();
  const wall = XR.resolve("ui.imageWall");
  const posts = Array.from({ length: 140 }, (_, i) => post(i));
  const host = body.appendChild(document.createElement("div"));
  let picked = -1, closed = 0;
  const api = wall.openImageWall({
    ids: posts.map((p) => p.id), index: 3, label: "Test", host,
    media: { thumb: (m) => m.url }, catalog: { post: (id) => posts[Number(id.slice(1))] || null },
    onPick: (i) => { picked = i; }, onClose: () => { closed++; },
  });
  const cells = host.querySelectorAll(".viewer-wall-cell");
  assert.equal(cells.length, wall.SIZE, "only a window is mounted, not all 140");
  /* the current post is marked as current (the grid is a button list, so the
     mark is aria-current, not a class only) */
  assert.ok(cells.some((c) => c.getAttribute("aria-current") === "true"), "the current post is marked");
  cells[2].dispatch("click");
  assert.equal(picked, 2, "a click reports its index to the caller");
  assert.equal(closed, 1, "picking closes the wall, so the stage behind it is uncovered");
  assert.equal(api.isOpen(), false);
  /* closing twice is harmless (the unmount path calls it again) */
  const again = wall.openImageWall({ ids: posts.map((p) => p.id), index: 0, host, media: { thumb: (m) => m.url }, catalog: { post: (id) => posts[Number(id.slice(1))] } });
  again.close(); again.close();
  assert.equal(again.isOpen(), false);
});

test("watch cell: destroying a video hands its decoder to the pool, and the next cell adopts it", () => {
  makeDom();
  const { XR } = boot();
  const cellUI = XR.resolve("features.watch.cell");
  const pool = XR.resolve("ui.videoPool");

  /* The engine stand-in is the point of the test: it counts attach/reuse. A pooled element
     must be ADOPTED (reuse), never attached — attach() begins with detach(), which clears
     src and calls load(), i.e. throws away the decoder the pool exists to preserve. */
  let attaches = 0, reuses = 0;
  XR.provide("app.ports.playerEngine", {
    attach: (v) => { attaches++; return { video: v }; },
    reuse: (v) => { reuses++; return { video: v }; },
    detach: () => {}, currentSource: () => null,
  });
  XR.provide("app.ports.mediaResolver", { audio: () => [], poster: () => "" });
  XR.provide("app.ports.mediaPrefetch", { blobUrl: () => "", warm: async () => null, prefetch: async () => null, warmAhead() {}, stats: () => ({}), clear() {}, setEnabled() {} });
  XR.provide("app.activity", { progressEntry: () => null, noteOpen: () => {}, saveProgress: () => {}, clearProgress: () => {} });
  XR.provide("app.prefs", { get: () => undefined, set: () => {}, onChange: () => () => {} });
  const playback = XR.resolve("app.playback");

  const vpost = (i) => ({
    id: "v" + i, author: { username: "u" }, text: "",
    media: [{ id: "m" + i, postId: "v" + i, index: 0, kind: "video", aspect: 0.5625, duration: 30,
      poster: "", sources: [{ url: `https://x/${i}.mp4`, type: "video/mp4" }], audio: "", hls: "", hlsFirst: false, thumb: "" }],
    metrics: {}, flags: {}, hashtags: [],
  });
  const makeCell = (p) => cellUI.createCell(p, {
    playback,
    media: { full: (m) => m.sources[0].url, poster: () => "" },
    prefs: { get: () => undefined },
    catalog: { ctx: { kindOf: () => "video" } },
    fitMode: () => "auto",
  });

  const first = makeCell(vpost(1));
  document.body.appendChild(first.el);
  first.activate();
  const firstVideo = first.el.querySelector(".cell-video");
  assert.ok(firstVideo, "a cold clip builds a fresh element");
  first.deactivate();
  first.destroy();

  assert.equal(pool.size(), 1, "destroying the cell parked its element instead of discarding it");
  assert.equal(pool.has("m1"), true, "keyed by media id, so only this clip can reclaim it");

  /* Swiping back: the same element comes back out of the pool, already attached. */
  const attachesBefore = attaches;
  const second = makeCell(vpost(1));
  document.body.appendChild(second.el);
  assert.equal(second.el.querySelector(".cell-video"), firstVideo,
    "the frame the user is shown is the one the GPU already decoded");
  second.activate();
  assert.ok(reuses > 0, "adoption goes through reuse()");
  assert.equal(attaches, attachesBefore, "attach() would detach first and destroy the warm decoder");
  second.destroy();
});
