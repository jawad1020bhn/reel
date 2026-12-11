/* Three UI guarantees that are easy to regress silently:
   - the undo / retry toast is the only way back from a destructive action, so it
     must not time out or be evicted by a burst of plain notices;
   - the notice stack is bounded, so "Starred" ×10 cannot cover the screen;
   - the image wall is a dialog: it traps the arrow keys and returns focus. */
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
      this.isConnected = true; this.listeners = []; this._classes = new Set(); this._text = "";
    }
    get classList() { return { add: (...c) => c.forEach((x) => this._classes.add(x)), remove: (...c) => c.forEach((x) => this._classes.delete(x)), toggle: (c, on) => (on ? this._classes.add(c) : this._classes.delete(c)), contains: (c) => this._classes.has(c) }; }
    get firstChild() { return this.childNodes[0] || null; }
    /* like the real node: assigned text replaces the children, read text joins them */
    get textContent() { return this.childNodes.length ? this.childNodes.map((c) => c.textContent).join("") : this._text; }
    set textContent(v) { this.childNodes = []; this._text = String(v); }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
    insertBefore(c, ref) { const i = this.childNodes.indexOf(ref); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    remove() { this.parentNode?.removeChild(this); this.isConnected = false; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    append(...cs) { cs.forEach((c) => c != null && this.appendChild(c)); return this; }
    addEventListener(t, f) { this.listeners.push({ t, f }); }
    removeEventListener(t, f) { const i = this.listeners.findIndex((l) => l.t === t && l.f === f); if (i >= 0) this.listeners.splice(i, 1); }
    dispatch(t, e = {}) { for (const l of [...this.listeners]) if (l.t === t) l.f({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...e }); }
    matches(sel) { return sel.split(",").some((raw) => { const s = raw.trim(); if (/^[a-z]+$/.test(s)) return this.tag === s; if (s.startsWith(".") && !/[\s[:]/.test(s)) return this._classes.has(s.slice(1)); return false; }); }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { width: 1200, height: 800, left: 0, top: 0 }; }
    scrollIntoView() {} focus() {}
  }
  const body = new El("body");
  const document = {
    body, documentElement: new El("html"), hidden: false, activeElement: body,
    createElement: (t) => new El(t), createElementNS: (ns, t) => new El(t),
    createTextNode: (t) => { const n = new El("#text"); n.textContent = String(t); n.nodeType = 3; return n; },
    createDocumentFragment: () => new El("fragment"),
    addEventListener() {}, removeEventListener() {}, querySelector: (s) => body.querySelector(s),
  };
  globalThis.document = document;
  globalThis.Node = El;
  return { body, El };
}

function boot(files, provide = {}) {
  const modules = new Map();
  const bus = new Map();
  const XR = {
    define: (n, d, f) => modules.set(n, { d, f, api: null }),
    provide: (n, api) => modules.set(n, { d: [], f: () => api, api }),
    resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown module ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; },
  };
  const events = { bus: { on: (ev, fn) => { if (!bus.has(ev)) bus.set(ev, []); bus.get(ev).push(fn); return () => {}; }, emit: (ev, p) => (bus.get(ev) || []).forEach((fn) => fn(p)) } };
  XR.provide("core.events", events);
  XR.provide("core.domain.events", { TOAST: "toast" });
  XR.provide("core.i18n", { t: (s) => s });
  for (const [name, api] of Object.entries(provide)) XR.provide(name, api);
  const ctx = { XR, console, document: globalThis.document, window: globalThis, Node: globalThis.Node, setTimeout, clearTimeout, requestAnimationFrame: (fn) => { fn(); return 1; }, Math, JSON, Date, Promise };
  for (const f of files) runInNewContext(file(f), ctx);
  return { XR, events };
}

test("toast: a burst of plain notices is capped, and the undo notice survives it", () => {
  const { body } = makeDom();
  const { XR, events } = boot(["src/core/util/index.js", "src/ui/dom.js", "src/ui/icons.js", "src/ui/toast.js"]);
  const toast = XR.resolve("ui.toast");
  for (let i = 0; i < 6; i++) events.bus.emit("toast", { message: "Starred " + i, kind: "success", timeout: 0 });
  const host = body.querySelector(".toast-host");
  /* a dismissed notice keeps its node for the 220ms fade; what must be capped is
     what the user can see */
  const shown = () => host.childNodes.filter((n) => !n.classList.contains("out"));
  assert.equal(shown().length, 3, "six notices collapse to a stack of three");
  assert.equal(shown()[0].textContent.includes("Starred 5"), true, "the newest is nearest the thumb");

  const undo = toast.show({ message: "Hidden from your library", action: { label: "Undo", run() {} }, timeout: 0 });
  for (let i = 0; i < 6; i++) toast.show({ message: "Starred again " + i, timeout: 0 });
  const kept = shown().some((n) => n.textContent.includes("Undo"));
  assert.equal(kept, true, "an action toast is never evicted by plain notices");
  assert.equal(shown().filter((n) => !n.textContent.includes("Undo")).length, 3, "plain notices stay capped around it");
  undo();
});

test("image wall: arrows move the cursor inside the grid and Escape closes it", () => {
  const { body } = makeDom();
  const { XR } = boot(["src/core/util/index.js", "src/ui/dom.js", "src/ui/icons.js", "src/ui/image-wall-math.js", "src/ui/image-wall.js"]);
  const wall = XR.resolve("ui.imageWall");
  const posts = Array.from({ length: 40 }, (_, i) => ({ id: "p" + i, author: { username: "u" + i }, media: [{ id: "m" + i, kind: "photo", url: "u" + i }] }));
  const host = body.appendChild(document.createElement("div"));
  let picked = -1, closed = 0;
  const api = wall.openImageWall({
    ids: posts.map((p) => p.id), index: 0, host,
    media: { thumb: (m) => m.url }, catalog: { post: (id) => posts[Number(id.slice(1))] },
    onPick: (i) => { picked = i; }, onClose: () => { closed++; },
  });
  const grid = host.querySelector(".viewer-wall-grid");
  const first = api.el.querySelector(".viewer-wall-cell");
  assert.equal(first.getAttribute("tabindex"), "0", "the current cell is the tab stop");
  api.el.dispatch("keydown", { key: "ArrowRight" });
  const stops = api.el.querySelectorAll(".viewer-wall-cell").filter((c) => c.getAttribute("tabindex") === "0");
  assert.equal(stops.length, 1, "the grid keeps a single moving tab stop");
  assert.equal(api.el.querySelectorAll(".viewer-wall-cell")[1].getAttribute("tabindex"), "0", "the arrow moved the cursor one cell");
  api.el.dispatch("keydown", { key: "ArrowDown" });       // a row down: 1200px / 4 columns
  const after = api.el.querySelectorAll(".viewer-wall-cell").findIndex((c) => c.getAttribute("tabindex") === "0");
  assert.ok(after > 1, "ArrowDown moves by a whole row, not one cell");
  /* PageUp/PageDown are the browser's scroll, not ours: no cursor move */
  const beforePage = api.el.querySelectorAll(".viewer-wall-cell").findIndex((c) => c.getAttribute("tabindex") === "0");
  let pagePrevented = false;
  api.el.dispatch("keydown", { key: "PageDown", preventDefault: () => { pagePrevented = true; } });
  const afterPage = api.el.querySelectorAll(".viewer-wall-cell").findIndex((c) => c.getAttribute("tabindex") === "0");
  assert.equal(afterPage, beforePage, "PageDown leaves the cursor where it was");
  assert.equal(pagePrevented, false, "PageDown is not swallowed — the grid scrolls a screen");
  api.el.dispatch("keydown", { key: "Escape" });
  assert.equal(closed, 1, "Escape closes the dialog");
  assert.equal(grid.isConnected && api.isOpen(), false);
  assert.equal(picked, -1, "closing is not picking");
});
