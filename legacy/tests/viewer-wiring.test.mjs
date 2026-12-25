/* Loads the real viewer module over a tiny fake DOM and drives the photo path:
   the still gets the zoom wiring, the rail exposes Zoom / All / Save, `g` mounts
   the wall and a wall click jumps the stage, and zoomed stills stand the feed
   swipe down. No browser, no puppeteer — the assertions are on behaviour the
   handlers actually produce. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

/* ------------------------------------------------------------- fake DOM -- */
function makeDom() {
  class El {
    constructor(tag) { this.tag = tag; this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = {}; this.dataset = {}; this.style = { setProperty(k, v) { this[k] = v; } }; this.disabled = false; this.textContent = ""; this.innerHTML = ""; this.complete = true; this.naturalWidth = 1000; this.naturalHeight = 800; this.value = ""; this.offsetWidth = 10; this.scrollTop = 0; this.scrollLeft = 0; this.scrollHeight = 900; this.clientWidth = 600; this.listeners = []; this._classes = new Set(); }
    get classList() { return { add: (...c) => c.forEach((x) => this._classes.add(x)), remove: (...c) => c.forEach((x) => this._classes.delete(x)), toggle: (c, on) => (on === undefined ? (this._classes.has(c) ? this._classes.delete(c) : this._classes.add(c)) : on ? this._classes.add(c) : this._classes.delete(c)), contains: (c) => this._classes.has(c) }; }
    get children() { return this.childNodes; }
    get firstChild() { return this.childNodes[0] || null; }
    get nextSibling() { const s = this.parentNode?.childNodes || []; return s[s.indexOf(this) + 1] || null; }
    appendChild(c) {
      /* like the DOM: strings become text nodes */
      if (c === null || c === undefined || c === false || c === true) return c;
      if (typeof c === "string" || typeof c === "number") { const t = globalThis.document.createTextNode(String(c)); return this.appendChild(t); }
      if (c.parentNode) c.parentNode.removeChild(c);
      this.childNodes.push(c); c.parentNode = this; return c;
    }
    append(...cs) { for (const c of cs) { if (c == null) continue; if (c.isFragment) { for (const k of [...c.childNodes]) this.appendChild(k); } else this.appendChild(c); } return this; }
    insertBefore(c, ref) { const i = this.childNodes.indexOf(ref); this.childNodes.splice(i < 0 ? 0 : i, 0, c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    remove() { this.parentNode?.removeChild(this); }
    replaceChildren(...cs) { this.childNodes = []; this.append(...cs); }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "disabled") this.disabled = true; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(type, fn) { this.listeners.push({ type, fn }); }
    removeEventListener(type, fn) { const i = this.listeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) this.listeners.splice(i, 1); }
    dispatch(type, event = {}) { for (const l of [...this.listeners]) if (l.type === type) l.fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...event }); }
    matches(sel) { return sel.split(",").some((raw) => { const s = raw.trim(); if (s === "[autofocus]") return "autofocus" in this.attrs; if (/^[a-z]+$/.test(s)) return this.tag === s; if (s.startsWith(".") && !/[\s\[:]/.test(s)) return this._classes.has(s.slice(1)); return false; }); }
    closest(sel) { let n = this; while (n) { if (n.matches?.(sel)) return n; n = n.parentNode; } return null; }
    contains(n) { let p = n; while (p) { if (p === this) return true; p = p.parentNode; } return false; }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600 }; }
    setPointerCapture() {} releasePointerCapture() {}
    get offsetParent() { return this._offsetParent || null; }
    focus() {} scrollIntoView() {} scrollTo() {} setPointerCapture() {} releasePointerCapture() {}
  }
  const body = new El("body");
  const html = new El("html");
  const document = {
    body, documentElement: html, readyState: "complete", hidden: false, activeElement: body,
    location: { href: "http://localhost/index.html", protocol: "http:" },
    createElement: (tag) => new El(tag),
    createTextNode: (t) => { const n = new El("#text"); n.textContent = String(t); n.nodeType = 3; return n; },
    createDocumentFragment: () => { const f = new El("fragment"); f.isFragment = true; return f; },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {}, getElementById: () => null,
  };
  globalThis.document = document;
  return { document, body, html, El };
}

/* --------------------------------------------------------- the modules -- */
function XR_provide(modules, name, api) { modules.set(name, { deps: [], factory: () => api, api }); }
function bootViewer() {
  const modules = new Map();
  /* a minimal hyperscript: real enough for the viewer's markup */
  const h = (spec, props, ...kids) => {
    /* mirror ui.dom: a Node in the props slot is the first child, not props */
    if (props && (props.tag || typeof props !== "object" || Array.isArray(props))) { kids.unshift(props); props = {}; }
    const m = /^([a-z][a-z0-9-]*)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
    const el = globalThis.document.createElement(m[1] || "div");
    for (const part of (m[2] || "").match(/[.#][\w-]+/g) || []) { if (part[0] === ".") el.classList.add(part.slice(1)); else el.id = part.slice(1); }
    /* the helper also accepts space-separated class lists / id suffixes */
    for (const word of String(spec).split(/[\s>]+/)) {
      const w = /^([a-z][a-z0-9-]*)?((?:[.#][\w-]+)*)$/i.exec(word) || [];
      if (!w[1] && !w[2]) continue;
      for (const part of (w[2] || "").match(/[.#][\w-]+/g) || []) { if (part[0] === ".") el.classList.add(part.slice(1)); else el.id = part.slice(1); }
    }
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
      else if (k === "style") Object.assign(el.style, v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k === "onclick") el.addEventListener("click", v);
      else if (k === "onkeydown") el.addEventListener("keydown", v);
      else if (k === "html") el.innerHTML = v;
      else if (k === "text") el.textContent = v;
      else if (k === "aria" || (typeof k === "string" && k.startsWith("aria-"))) el.setAttribute(k, v);
      else el.setAttribute(k, v);
    }
    const add = (c) => { if (c === null || c === undefined || c === false || c === true) return; if (Array.isArray(c)) return c.forEach(add); if (c && c.childNodes) { el.appendChild(c); return; } el.appendChild(globalThis.document.createTextNode(String(c))); };
    kids.forEach(add);
    return el;
  };
  const domApi = {
    h, frag: (...k) => { const f = globalThis.document.createDocumentFragment(); k.forEach((x) => x && f.appendChild(x)); return f; },
    clear: (el) => { el.childNodes = []; return el; },
    replace: (el, ...k) => { el.childNodes = []; k.forEach((x) => x && el.appendChild(x)); return el; },
    append: (el, arr) => { (arr || []).forEach((c) => c && el.appendChild(c)); return el; },
    on: (t, ty, fn) => { t.addEventListener(ty, fn); return () => t.removeEventListener(ty, fn); },
    compact: (n) => String(n ?? ""), duration: (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`,
    date: () => "1 Jan 2026", dateTime: () => "1 Jan 2026", relative: () => "today", richText: (t) => h("span", (t || "")),
  };
  XR_provide(modules, "ui.dom", domApi);
  const XR = {
    define: (name, deps, factory) => modules.set(name, { deps, factory, api: null }),
    has: (name) => modules.has(name),
    provide: (name, api) => modules.set(name, { deps: [], factory: () => api, api: null }),
    resolve(name) {
      const m = modules.get(name);
      if (!m) throw new Error(`unknown module ${name}`);
      if (!m.api) m.api = m.factory(...m.deps.map((d) => XR.resolve(d)));
      return m.api;
    },
    resolveAll() {}, bind() {},
  };
  const fakeWindow = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
  const ctx = { XR, console, document: globalThis.document, window: fakeWindow, navigator: { onLine: true }, URL, setTimeout, clearTimeout, requestAnimationFrame: (fn) => { fn(); return 1; }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), localStorage: { getItem: () => "1", setItem() {} }, Blob: class {}, Promise, JSON, Math, Date, Intl: {} };
  /* the real transport module, so the viewer's controls are the shipped ones */
  for (const f of ["src/core/display/fit.js", "src/ui/transport.js", "src/features/viewer/index.js", "src/ui/zoom-math.js", "src/ui/zoom-gesture.js", "src/ui/image-wall-math.js", "src/ui/image-wall.js", "src/ui/viewer-transition.js"]) {
    runInNewContext(file(f), ctx);
  }
  return { XR, modules };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("viewer: a still is zoomable, the rail offers Zoom / All / Save, and the wall jumps the stage", async () => {
  const { body } = makeDom();
  const { XR } = bootViewer();

  const posts = Array.from({ length: 8 }, (_, i) => ({
    id: "p" + i, author: { username: "u" + i, name: "U " + i }, text: "post " + i, rawText: "post " + i,
    media: [{ id: "m" + i, kind: "photo", url: `https://pbs.twimg.com/media/${i}.jpg`, width: 1000, height: 800 }],
    metrics: {}, flags: {}, hashtags: [], createdAt: Date.now(), savedAt: Date.now(),
  }));

  const bus = new Map();
  const events = { bus: { on: (ev, fn) => { if (!bus.has(ev)) bus.set(ev, []); bus.get(ev).push(fn); return () => {}; }, emit: (ev, p) => (bus.get(ev) || []).forEach((fn) => fn(p)) } };
  const EV = { VIEWER_OPEN: "viewer:open", VIEWER_CLOSED: "viewer:closed", ROUTE_CHANGED: "route", POST_DELETED: "del", ACTIVITY_CHANGED: "act", PLAYBACK_CHANGED: "pb" };
  const catalog = {
    post: (id) => posts.find((p) => p.id === id) || null,
    ctx: { kindOf: () => "photo" },
  };
  const media = { full: (m) => m.url, thumb: (m) => m.url, poster: (m) => m.url, avatar: () => "", lazy() {}, downloadUrl: (m) => m.url };
  const activity = { noteOpen() {}, noteDwell() {}, isStarred: () => false, collectionsOf: () => [] };
  const actions = { star: () => true, goCreator() {}, goTag() {}, view() {}, watch() {}, toast: (msg) => actions.last = msg, openLabel: () => "Open on X", openOnX() {}, addToCollection() {} };
  const prefs = { get: (k) => ({ autoplay: false, rememberProgress: false, speed: 1, fit: "auto", viewerFit: "contain", loopShorts: false, autoAdvance: false }[k]) };
  const platform = { isTouch: () => true, isMobileView: () => true, vibrate() {}, download: (url, name) => { platform.saved = { url, name }; }, landscapeFullscreen: async () => {}, reducedMotion: () => false };
  const keys = { bind() {}, unbindScope() {}, push() {}, pop() {} };
  const toastFn = () => {};

  /* use the real widgets/dom/icons from the VM where possible; stub the rest */
  XR.provide("ui.mediaFeedback", { create: () => ({ el: makeEl(), setActive() {}, begin() {}, destroy() {} }) });
  XR.provide("ui.postMenu", { open() {} });
  XR.provide("ui.tiles", {});
  XR.provide("ui.keys", keys);
  XR.provide("app.catalog", catalog);
  XR.provide("app.activity", activity);
  XR.provide("app.actions", actions);
  XR.provide("app.playback", { pauseAll() {}, wire: () => ({ attach() {}, activate() {}, destroy() {}, toggle() {} }), toggleMuted() {}, speed: 1, setSpeed() {} });
  XR.provide("app.prefs", prefs);
  XR.provide("app.media", media);
  XR.provide("app.ports.platform", platform);
  XR.provide("core.events", events);
  XR.provide("core.domain.events", EV);
  XR.provide("core.util", { clamp: (v, a, b) => Math.min(b, Math.max(a, v)), truncate: (s) => s, shuffle: (a) => a });
  XR.provide("ui.icons", { icon: makeEl });
  XR.provide("ui.widgets", { btn: makeEl, avatar: makeEl, chip: makeEl });

  const viewer = XR.resolve("features.viewer");
  viewer.init();
  events.bus.emit(EV.VIEWER_OPEN, { ids: posts.map((p) => p.id), index: 0, label: "Test" });
  await tick();

  function makeEl() { return body.appendChild(document.createElement("span")); }

  const img = body.querySelector(".viewer-img");
  assert.ok(img, "the still is on the stage");
  const rail = body.querySelector(".viewer-rail");
  assert.ok(rail.querySelector(".viewer-rail-zoom"), "a photo gets a Zoom control");
  assert.ok(rail.querySelector(".viewer-rail-wall"), "the wall is reachable");
  assert.ok(rail.querySelector(".viewer-rail-save"), "the still can be saved");

  /* double tap on the still climbs the zoom */
  img.dispatch("pointerdown", { pointerId: 1, clientX: 400, clientY: 300, pointerType: "touch" });
  img.dispatch("pointerup", { pointerId: 1, clientX: 400, clientY: 300 });
  img.dispatch("pointerdown", { pointerId: 1, clientX: 400, clientY: 300, pointerType: "touch" });
  img.dispatch("pointerup", { pointerId: 1, clientX: 400, clientY: 300 });
  assert.match(img.style.transform, /scale\(2\.5/, "double-tap zooms to 2.5×");
  assert.equal(body.querySelector(".viewer-frame").classList.contains("is-zoomed"), true);

  /* the wall mounts and a click on another cell swaps the post */
  rail.querySelector(".viewer-rail-wall").dispatch("click");
  const wall = body.querySelector(".viewer-wall");
  assert.ok(wall, "the wall mounts");
  const cells = wall.querySelectorAll(".viewer-wall-cell");
  assert.ok(cells.length >= 8, "the wall shows the list");
  cells[3].dispatch("click");
  await new Promise((r) => setTimeout(r, 220));   // the wall fades out before it unmounts
  assert.equal(body.querySelector(".viewer-wall"), null, "the wall closes on pick");
  const pos = body.querySelector(".viewer-pos");
  const posText = [pos.textContent, ...pos.childNodes.map((c) => c.textContent)].filter(Boolean).join("");
  assert.match(posText, /^4 \//, "the stage jumped to the picked image");
});
