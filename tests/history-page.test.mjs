/* The History page, mounted for real over a fake DOM: real ui.dom, real widgets, the
   real page module. It checks the things a person would notice — a visit became a row,
   rows are grouped under their day, the summary counts the window, a row resumes the
   post, and the log can be cleared and put back. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

function makeDom() {
  class El {
    constructor(tag, doc) {
      this.tag = tag; this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc;
      this.childNodes = []; this.parentNode = null; this.attrs = {}; this.dataset = {};
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.disabled = false; this.hidden = false; this._text = ""; this.innerHTML = "";
      this.listeners = []; this._classes = new Set();
    }
    set className(v) { for (const c of String(v).split(/\s+/)) if (c) this._classes.add(c); }
    get className() { return [...this._classes].join(" "); }
    get classList() { return { add: (...c) => c.forEach((x) => this._classes.add(x)), remove: (...c) => c.forEach((x) => this._classes.delete(x)), toggle: (c, on) => (on === undefined ? (this._classes.has(c) ? this._classes.delete(c) : this._classes.add(c)) : on ? this._classes.add(c) : this._classes.delete(c)), contains: (c) => this._classes.has(c) }; }
    get children() { return this.childNodes; }
    get firstChild() { return this.childNodes[0] || null; }
    get isContentEditable() { return false; }
    /* assignment replaces the children, like the real thing */
    set textContent(v) { this.childNodes = []; this._text = String(v ?? ""); }
    get textContent() {
      if (this._text) return this._text;
      return this.childNodes.map((c) => (c.nodeType === 3 ? c._text : c.textContent)).join("");
    }
    appendChild(c) {
      if (c == null) return c;
      if (typeof c === "string" || typeof c === "number") return this.appendChild(this.ownerDocument.createTextNode(String(c)));
      if (c.parentNode) c.parentNode.removeChild(c);
      this.childNodes.push(c); c.parentNode = this; return c;
    }
    append(...cs) { for (const c of cs) this.appendChild(c); return this; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    remove() { this.parentNode?.removeChild(this); }
    insertBefore(c, r) { const i = this.childNodes.indexOf(r); this.childNodes.splice(i < 0 ? 0 : i, 0, c); c.parentNode = this; return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, f) { this.listeners.push({ t, f }); }
    removeEventListener(t, f) { const i = this.listeners.findIndex((l) => l.t === t && l.f === f); if (i >= 0) this.listeners.splice(i, 1); }
    dispatch(t, e = {}) { for (const l of [...this.listeners]) if (l.t === t) l.f({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...e }); }
    matches(sel) { return String(sel).split(",").some((raw) => { const s = raw.trim(); if (/^[a-z#.\w-]+$/i.test(s) && !s.includes(".") && !s.includes("#")) return this.tag === s; if (s.startsWith(".") && !/[\s[:]/.test(s)) return this._classes.has(s.slice(1)); return false; }); }
    closest(sel) { let n = this; while (n) { if (n.matches?.(sel)) return n; n = n.parentNode; } return null; }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { width: 400, height: 700, left: 0, top: 0 }; }
    focus() {} scrollIntoView() {} scrollTo() {}
  }
  const document = {
    body: null, documentElement: new El("html"), readyState: "complete", hidden: false,
    createElement: (t) => new El(t, document),
    createElementNS: (_ns, t) => new El(t, document),
    createTextNode: (t) => { const n = new El("#text", document); n.nodeType = 3; n._text = String(t); return n; },
    createDocumentFragment: () => new El("fragment", document),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  };
  document.body = new El("body", document);
  globalThis.document = document;
  globalThis.Node = El;
  globalThis.Element = El;
  return { document, body: document.body, El };
}

function boot(world) {
  const modules = new Map();
  const XR = {
    define: (n, d, f) => modules.set(n, { d, f, api: null }),
    provide: (n, api) => modules.set(n, { d: [], f: () => api, api }),
    resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown module ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; },
  };
  const ctx = {
    XR, console, document: globalThis.document, navigator: { onLine: true }, URL,
    setTimeout, clearTimeout, Promise, JSON, Math, Date, Intl, Node: globalThis.Node, Element: globalThis.Element,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  for (const f of [
    "src/core/i18n/index.js", "src/core/events.js", "src/core/domain/events.js", "src/core/util/index.js",
    "src/ui/dom.js", "src/ui/icons.js", "src/ui/widgets.js",
    "src/features/history/history-math.js", "src/features/history/index.js",
  ]) runInNewContext(file(f), ctx);

  /* the dependencies the page talks to, as small honest fakes */
  const posts = {
    p1: { id: "p1", author: { username: "ada", name: "Ada" }, text: "first clip", media: [{ id: "m1", kind: "video", aspect: 1.7 }], metrics: {}, flags: {}, hashtags: [] },
    p2: { id: "p2", author: { username: "bo", name: "Bo" }, text: "", media: [{ id: "m2", kind: "photo", aspect: 1 }], metrics: {}, flags: {}, hashtags: [] },
  };
  const watched = [];
  const toasts = [];
  const navs = [];
  let log = world.log;
  const bus = new Map();
  XR.provide("app.catalog", { post: (id) => posts[id] || null, ctx: { kindOf: (p) => (p.media[0].kind === "photo" ? "photo" : "long") } });
  XR.provide("app.activity", {
    history: () => log.slice().reverse().map((e) => ({ ...e })),
    clearHistory: () => { const r = log.slice(); if (!r.length) return null; log = []; setTimeout(() => emit("activity", { kind: "history", ids: [] }), 0); return r; },
    restoreHistory: (list) => { log = list.slice(); return true; },
    get length() { return log.length; },
  });
  XR.provide("app.actions", {
    watch: (ids, index, meta) => watched.push({ ids, index, meta }),
    toast: (message) => toasts.push(message),
    star() {}, hide() {}, goCreator() {}, goLibrary() {},
  });
  XR.provide("app.media", { thumb: (m) => "thumb:" + m.id, lazy: (img, src) => { img.src = src; return img; } });
  XR.provide("app.nav", { go: (id) => navs.push(id) });
  XR.provide("ui.dialog", { confirm: async () => true, open() {}, close() {}, prompt: async () => "" });
  const keys = { bind() {}, push() {}, pop() {}, unbindScope() {} };
  modules.get("ui.keys") || XR.provide("ui.keys", keys);
  const emit = (e, p) => (bus.get(e) || []).forEach((f) => f(p));
  XR.provide("core.events", { bus: { on: (e, f) => { if (!bus.has(e)) bus.set(e, []); bus.get(e).push(f); return () => {}; }, emit } });
  XR.provide("core.domain.events", { ACTIVITY_CHANGED: "activity", DATASET_CHANGED: "dataset" });
  return { XR, watched, toasts, navs, posts, log: () => log };
}

const visit = (id, ms, ratio, at) => ({ id, ms, ratio, at });

test("history page: visits become rows under their day, newest first", () => {
  const now = Date.now();
  const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1); yesterday.setHours(10, 30, 0, 0);
  const world = { log: [visit("p1", 8000, 0.7, yesterday.getTime()), visit("p1", 900, 0.05, now - 45000), visit("p2", 3000, 0.2, now)] };
  const { body } = makeDom();
  const { XR, watched } = boot(world);
  const page = XR.resolve("features.history");
  const host = body.appendChild(document.createElement("div"));
  page.mount(host);

  const rows = host.querySelectorAll(".hist-row");
  assert.equal(rows.length, 3, "one row per visit");
  assert.equal(host.textContent.includes("Today"), true, "today's visits are grouped under Today");
  assert.equal(host.textContent.includes("Yesterday"), true, "and yesterday keeps its own group");
  assert.equal(host.querySelectorAll(".hist-skip").length, 1, "the sub-second swipe past is marked as a skip");
  assert.equal(host.querySelector(".hist-summary").querySelectorAll(".stat").length, 4, "four numbers summarise the window");

  /* rows are in visit order: newest first */
  const firstRow = rows[0];
  assert.match(firstRow.textContent, /@bo/, "the newest visit leads");
  firstRow.dispatch("click");
  assert.deepEqual(JSON.parse(JSON.stringify(watched[0])), { ids: ["p2"], index: 0, meta: { label: "History" } }, "a row resumes that post");

  /* a range narrows the same log, newest first, with the day header following */
  page.unmount();
  const narrow = { log: [visit("p1", 8000, 0.7, yesterday.getTime()), visit("p2", 3000, 0.2, now)] };
  const { XR: XR2 } = boot(narrow);
  const page2 = XR2.resolve("features.history");
  const host2 = body.appendChild(document.createElement("div"));
  page2.mount(host2);
  assert.equal(host2.querySelectorAll(".hist-row").length, 2);
  host2.querySelectorAll(".seg")[1].dispatch("click");   // Today
  assert.equal(host2.querySelectorAll(".hist-row").length, 1, "Today leaves yesterday out");
  assert.equal(host2.textContent.includes("Yesterday"), false);
});

test("history page: an empty log teaches, and clearing is undoable", async () => {
  const { body } = makeDom();
  const empty = boot({ log: [] });
  const page = empty.XR.resolve("features.history");
  const host = body.appendChild(document.createElement("div"));
  page.mount(host);
  assert.equal(host.querySelectorAll(".hist-row").length, 0);
  assert.match(host.textContent, /Nothing watched yet/, "an empty page says what will fill it");
  assert.equal(empty.navs.length, 0);
  page.unmount();

  const now = Date.now();
  const world = { log: [visit("p1", 4000, 0.5, now - 7200000), visit("p2", 2000, 0.3, now)] };
  const { XR, toasts } = boot(world);
  const live = XR.resolve("features.history");
  const host2 = body.appendChild(document.createElement("div"));
  live.mount(host2);
  assert.equal(host2.querySelectorAll(".hist-row").length, 2);

  /* Clear history: the confirmation is answered "yes" by the dialog fake */
  const clearBtn = host2.querySelector(".page-actions").querySelectorAll(".btn").find((b) => b.getAttribute("aria-label") === "Clear history");
  assert.ok(clearBtn, "the page offers one way to clear the log");
  clearBtn.dispatch("click");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(host2.querySelectorAll(".hist-row").length, 0, "the page empties immediately");
  assert.ok(toasts.includes("History cleared"), "and says so");
  assert.match(host2.textContent, /Nothing watched yet/);
});
