import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXR } from './helpers/xr.mjs';
const { XR, load } = createXR();
load('src/features/viewer/wall.js');
const W = XR.resolve('features.viewer.wall');
/* the module runs in a fresh VM realm: compare fields, not object identity */
const win = (n, i, size) => { const w = W.window(n, i, size); return [w.from, w.to, w.total, w.hasPrev, w.hasNext]; };
const mv = (i, k, c, n) => W.move(i, k, c, n);

test('the wall mounts a bounded window centred on the current post', () => {
  assert.deepEqual(win(12, 4, 60), [0, 12, 12, false, false]);
  assert.deepEqual(win(2500, 1200, 60), [1170, 1230, 2500, true, true]);
});

test('the window slides at both ends instead of shrinking', () => {
  assert.deepEqual(win(2500, 0, 60), [0, 60, 2500, false, true]);
  assert.deepEqual(win(2500, 2499, 60), [2440, 2500, 2500, true, false]);
  assert.deepEqual(win(0, 0, 60), [0, 0, 0, false, false]);
});

test('columns keep tiles between the min and max size', () => {
  assert.equal(W.columns(390), 3);      // phone: ~130px cells
  assert.equal(W.columns(1440), 9);     // desktop: 160px cells
  assert.equal(W.columns(0), 3);        // unknown width
  for (const w of [320, 390, 768, 1024, 1440, 2560]) {
    const cell = w / W.columns(w);
    assert.ok(cell >= 92, `${w}px cells too small`);
    assert.ok(cell <= 220, `${w}px cells too large`);
  }
});

test('arrow keys move by a row, clamped at both ends', () => {
  assert.equal(mv(5, 'ArrowRight', 3, 100), 6);
  assert.equal(mv(5, 'ArrowDown', 3, 100), 8);
  assert.equal(mv(5, 'ArrowLeft', 3, 100), 4);
  assert.equal(mv(0, 'ArrowLeft', 3, 100), 0, 'clamped, never wrapped');
  assert.equal(mv(98, 'ArrowDown', 3, 100), 99);
  assert.equal(mv(99, 'ArrowRight', 3, 100), 99);
  assert.equal(mv(5, 'Enter', 3, 100), 5, 'keys the grid does not own change nothing');
});
