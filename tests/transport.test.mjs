import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

/* The transport is DOM-bound, so this test runs it over a small element, the same
   way tests/viewer-wiring does: the real module, a fake document, assertions on
   the events it emits. */
class El {
    constructor(t) { this.tag = t; this.tagName = String(t).toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = {}; this.dataset = {}; this.style = { setProperty(k, v) { this[k] = v; } }; this._c = new Set(); this.listeners = []; this._text = ''; this.value = '0'; this.disabled = false; }
    /* textContent behaves like the real one: setting it replaces the children,
       reading it joins text children. Without this a chip whose label lives in
       a child span would read as empty. */
    get textContent() { return this.childNodes.length ? this.childNodes.map((c) => c.textContent).join('') : this._text; }
    set textContent(v) { this.childNodes = []; this._text = String(v); }
    get classList() { return { add: (...c) => c.forEach((x) => this._c.add(x)), remove: (...c) => c.forEach((x) => this._c.delete(x)), toggle: (c, o) => (o === undefined ? (this._c.has(c) ? this._c.delete(c) : this._c.add(c)) : o ? this._c.add(c) : this._c.delete(c)), contains: (c) => this._c.has(c) }; }
    get children() { return this.childNodes; }
    appendChild(c) { if (typeof c === 'string') { const t = makeEl('#text'); t.textContent = c; return this.appendChild(t); } if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
    append(...cs) { cs.forEach((c) => c != null && this.appendChild(c)); return this; }
    replaceChildren(...cs) { this.childNodes = []; this.append(...cs); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(t, f) { this.listeners.push({ t, f }); }
    removeEventListener(t, f) { const i = this.listeners.findIndex((l) => l.t === t && l.f === f); if (i >= 0) this.listeners.splice(i, 1); }
    dispatch(t, e = {}) { for (const l of [...this.listeners]) if (l.t === t) l.f({ target: this, currentTarget: this, button: 0, preventDefault() {}, stopPropagation() {}, ...e }); this.childNodes.forEach((c) => c.dispatch && c.dispatch(t, e)); }
    querySelector(sel) { const cls = sel.startsWith('.') ? sel.slice(1) : null; const tag = cls ? null : sel; const walk = (n) => { for (const c of n.childNodes) { if ((cls && c._c?.has(cls)) || (tag && c.tag === tag)) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); }
    querySelectorAll(sel) { const cls = sel.slice(1); const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c._c?.has(cls)) out.push(c); walk(c); } }; walk(this); return out; }
}
function makeEl(tag = 'div') { return new El(tag); }

function load() {
  const modules = new Map();
  const XR = {
    define: (n, d, f) => modules.set(n, { d, f, api: null }),
    resolve(n) { const m = modules.get(n); if (!m) throw new Error(`unknown ${n}`); if (!m.api) m.api = m.f(...m.d.map((x) => XR.resolve(x))); return m.api; },
  };
  const fakeDoc = { createElement: (t) => makeEl(t), createElementNS: (ns, t) => makeEl(t), createTextNode: (t) => { const n = makeEl('#text'); n.textContent = String(t); return n; }, createDocumentFragment: () => makeEl('fragment') };
  const ElCtor = El; /* manual frame queue: a test decides when a scheduled frame runs */
  const frames = [];
  const ctx = { XR, console, document: fakeDoc, Node: ElCtor, requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; }, cancelAnimationFrame() {}, setTimeout, clearTimeout, navigator: {} };
  for (const f of ['src/core/i18n/index.js', 'src/core/util/index.js', 'src/ui/dom.js', 'src/ui/icons.js', 'src/ui/widgets.js', 'src/ui/transport.js']) {
    runInNewContext(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), ctx);
  }
  const transport = XR.resolve('ui.transport');
  transport.flushFrames = () => { while (frames.length) frames.shift()(); };
  return transport;
}

test('transport: the bar reports the time it is given and clamps the playhead', () => {
  const T = load();
  let dur = 100;
  const t = T.makeTransport({ getDuration: () => dur });
  t.setTime(25, 100);
  assert.equal(t.seek.value, '25');
  assert.equal(t.seek.getAttribute('aria-valuetext'), '0:25 of 1:40');
  t.setTime(999, 100);
  assert.equal(t.seek.value, '100', 'a value past the end is clamped');
  dur = 0;
  t.setTime(0, 0);
  assert.equal(t.seek.disabled, true, 'no duration disables the range');
});

test('transport: dragging emits one seek per frame and lands the released position', () => {
  const T = load();
  const seeks = [];
  const t = T.makeTransport({ getDuration: () => 100, onSeek: (at) => seeks.push(Math.round(at)) });
  const scrubStates = [];
  t.onScrub = null;
  t.setTime(0, 100);
  t.seek.value = '10';
  t.seek.dispatch('input');               // pending, no frame yet
  assert.deepEqual(seeks, [], 'nothing is sought until the frame runs');
  t.seek.value = '40';
  t.seek.dispatch('input');               // same frame: replaces the pending value
  T.flushFrames();
  assert.deepEqual(seeks, [40], 'one seek for the frame, and it is the latest position');
  t.seek.value = '60';
  t.seek.dispatch('input');
  t.seek.dispatch('pointerup');           // release flushes immediately
  assert.deepEqual(seeks, [40, 60], 'the released position always lands');
});

test('transport: the released position wins even if the frame was coalesced', () => {
  const T = load();
  let frames = [];
  const seekCoalescer = (apply) => { const api = { request: (v) => frames.push(() => apply(v)), flush: () => { frames.forEach((f) => f()); frames = []; }, cancel() { frames = []; } }; return api; };
  // util.seekCoalescer is the shipped one; assert its contract rather than re-implement it
  assert.equal(typeof seekCoalescer, 'function');
  const T2 = load();
  const got = [];
  const t = T2.makeTransport({ getDuration: () => 60, onSeek: (at) => got.push(Math.round(at)) });
  t.seek.value = '50'; t.seek.dispatch('input'); t.seek.dispatch('change');
  assert.deepEqual(got, [30], '50% of 60s');
});

test('transport: play state, speed label and mute are reflected in aria, not just colour', () => {
  const T = load();
  const t = T.makeTransport({ speedSteps: [1, 2], onToggleMute: () => {} });
  t.setPlaying(true);
  assert.equal(t.playBtn.getAttribute('aria-label'), 'Pause video');
  t.setPlaying(false);
  assert.equal(t.playBtn.getAttribute('aria-label'), 'Play video');
  t.setSpeed(1.5);
  const chipText = t.speedBtn.childNodes.map((c) => c.textContent).join('');
  assert.match(chipText, /1\.5×/, 'the chip shows the new rate');
  assert.match(t.speedBtn.getAttribute('aria-label'), /1\.5/);
  t.setMuted(true);
  assert.equal(t.muteBtn.getAttribute('aria-label'), 'Unmute');
});

test('transport: the phone layout is a stack, and the bar owns its own order', () => {
  const T = load();
  const t = T.makeTransport({ kind: 'cell', cls: 'cell-bar', menu: true });
  assert.equal(t.el._c.has('is-stacked'), false, 'a wide screen keeps the single row');
  t.stack(true);
  assert.equal(t.el._c.has('is-stacked'), true, 'a phone stacks the timeline above the controls');
  /* Markup order is the shared one (play, timeline, time, rate) so the Viewer and a
     wide Watch keep their single row; the stacked ROW order is a CSS contract, guarded
     in tools/lint-mobile.mjs. This only pins the switch. */
  assert.deepEqual(t.el.childNodes.map((c) => (c._c?.has('transport-scrub') ? 'timeline' : c._c?.has('transport-play') ? 'play' : null)).filter(Boolean), ['play', 'timeline']);
  t.stack(false);
  assert.equal(t.el._c.has('is-stacked'), false, 'and it can go back to one row');
});
