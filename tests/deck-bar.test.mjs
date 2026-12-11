/* ui.deckBar — the feed's place in the list. The arithmetic is what can silently
   go wrong (an off-by-one at the ends, a wrap that should not exist), so it is
   tested directly, then the drag is driven over a fake strip. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const file = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

class El {
  constructor(tag) {
    this.tag = tag; this.childNodes = []; this.parentNode = null; this.attrs = {}; this.style = { setProperty: (k, v) => { this[k] = v; } };
    this.listeners = []; this._classes = new Set(); this.textContent = ""; this._w = 1000;
  }
  get classList() { return { add: (...c) => c.forEach((x) => this._classes.add(x)), remove: (...c) => c.forEach((x) => this._classes.delete(x)), toggle: (c, on) => (on ? this._classes.add(c) : this._classes.delete(c)), contains: (c) => this._classes.has(c) }; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); return c; }
  remove() { this.parentNode?.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, f) { this.listeners.push({ t, f }); }
  dispatch(t, e = {}) { for (const l of [...this.listeners]) if (l.t === t) l.f({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, setPointerCapture() {}, releasePointerCapture() {}, ...e }); }
  querySelectorAll() { const out = []; const walk = (n) => { for (const c of n.childNodes) { out.push(c); walk(c); } }; walk(this); return out.filter((c) => c._classes.has("deck-mark")); }
  getBoundingClientRect() { return { left: 0, width: this._w, top: 0, height: 18 }; }
}

function load() {
  const modules = new Map();
  const XR = { define: (n, d, f) => modules.set(n, { n, d, f }), provide: (n, api) => modules.set(n, { n, d: [], f: () => api }), resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; } };
  const document = { createElement: (t) => new El(t), createElementNS: (ns, t) => new El(t), createTextNode: (t) => { const n = new El("#text"); n.textContent = String(t); return n; } };
  const ctx = { XR, console, document, window: {}, Node: El, Math, JSON, Date };
  for (const f of ["src/core/util/index.js", "src/ui/dom.js", "src/ui/deck-bar.js"]) runInNewContext(file(f), ctx);
  return XR.resolve("ui.deckBar");
}

test("deck: a position maps to exactly one post, and the ends never wrap", () => {
  const D = load();
  assert.equal(D.indexAt(0, 10), 0, "the far left is the first post");
  assert.equal(D.indexAt(1, 10), 9, "the far right is the last post");
  assert.equal(D.indexAt(0.5, 10), 5, "the middle lands on the middle");
  assert.equal(D.indexAt(-0.4, 10), 0, "dragging off the left end holds the first");
  assert.equal(D.indexAt(1.7, 10), 9, "dragging off the right end holds the last");
  assert.equal(D.indexAt(0.5, 1), 0, "a list of one has one place");
  assert.equal(D.indexAt(0.9, 0), 0, "an empty list does not divide by zero");
});

test("deck: the inverse agrees with the mapping", () => {
  const D = load();
  assert.equal(D.ratioOf(0, 10), 0);
  assert.equal(D.ratioOf(9, 10), 1);
  assert.equal(D.ratioOf(4, 9), 0.5);
  assert.equal(D.ratioOf(50, 10), 1, "an index past the end clamps");
  assert.equal(D.ratioOf(3, 1), 0, "a single post is always at the start");
  for (const n of [2, 7, 40]) {
    for (let i = 0; i < n; i++) assert.equal(D.indexAt(D.ratioOf(i, n), n), i, `round-trip on a list of ${n}`);
  }
});

test("deck: marks stay countable, and a drag previews then commits once", () => {
  const D = load();
  assert.equal(D.markCount(40), 40);
  assert.equal(D.markCount(5000), D.MAX_MARKS, "a 5,000-post deck draws a rail, not 5,000 nodes");

  const previews = [], commits = [];
  const bar = D.createDeckBar({ count: 10, index: 0, onPreview: (i) => previews.push(i), onScrub: (i, meta) => { if (meta?.commit) commits.push(i); } });
  assert.equal(bar.el.getAttribute("aria-valuenow"), "1");
  bar.el.dispatch("pointerdown", { clientX: 0, pointerId: 1 });
  bar.el.dispatch("pointermove", { clientX: 500, pointerId: 1 });
  bar.el.dispatch("pointermove", { clientX: 999, pointerId: 1 });
  assert.deepEqual(previews, [0, 5, 9], "the finger previews each post it crosses");
  assert.deepEqual(commits, [], "nothing moves until the finger lifts");
  bar.el.dispatch("pointerup", { clientX: 999, pointerId: 1 });
  assert.deepEqual(commits, [9], "lifting commits exactly once, at the released post");
  assert.equal(bar.index, 9);
});

test("deck: arrows move one post and commit, Home/End jump", () => {
  const D = load();
  const commits = [];
  const bar = D.createDeckBar({ count: 6, index: 2, onScrub: (i, m) => { if (m?.commit) commits.push(i); } });
  bar.el.dispatch("keydown", { key: "ArrowRight" });
  bar.el.dispatch("keydown", { key: "ArrowRight" });
  bar.el.dispatch("keydown", { key: "End" });
  bar.el.dispatch("keydown", { key: "ArrowRight" });   // already at the end
  bar.el.dispatch("keydown", { key: "Home" });
  assert.deepEqual(commits, [3, 4, 5, 5, 0], "one jump per key press, clamped at both ends");
});

test("deck: a one-post list is inert", () => {
  const D = load();
  const commits = [];
  const bar = D.createDeckBar({ count: 1, index: 0, onScrub: (i) => commits.push(i) });
  bar.el.dispatch("pointerdown", { clientX: 500, pointerId: 1 });
  bar.el.dispatch("pointerup", { clientX: 500, pointerId: 1 });
  assert.deepEqual(commits, [], "there is nowhere to scrub to");
  assert.equal(bar.el.classList.contains("is-empty"), true);
});

test("deck: a position report mid-drag does not steal the drag", () => {
  const D = load();
  const bar = D.createDeckBar({ count: 10, index: 0, onScrub() {}, onPreview() {} });
  bar.el.dispatch("pointerdown", { clientX: 500, pointerId: 1 });
  bar.el.dispatch("pointermove", { clientX: 900, pointerId: 1 });
  const under = bar.index;
  assert.ok(under > 0, "the finger moved the thumb");
  /* the list keeps reporting its own index while the bar is busy */
  bar.setIndex(0);
  assert.equal(bar.index, under, "the finger wins until it lifts");
  bar.el.dispatch("pointerup", { clientX: 900, pointerId: 1 });
  bar.setIndex(3);
  assert.equal(bar.index, 3, "and the list is back in charge after release");
});

test("deck: a cancelled drag puts the thumb back and commits nothing", () => {
  const D = load();
  const commits = [], cancels = [];
  const bar = D.createDeckBar({ count: 10, index: 4, onScrub: (i, m) => { if (m?.commit) commits.push(i); }, onCancel: () => cancels.push(1) });
  bar.el.dispatch("pointerdown", { clientX: 100, pointerId: 1 });
  bar.el.dispatch("pointermove", { clientX: 900, pointerId: 1 });
  bar.el.dispatch("pointercancel", { clientX: 900, pointerId: 1 });
  assert.deepEqual(commits, [], "a cancelled drag moves nothing");
  assert.equal(cancels.length, 1, "and tells the feed to drop its preview");
  assert.equal(bar.index, 4, "the thumb is back on the post that is actually showing");
});
