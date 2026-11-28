import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXR } from './helpers/xr.mjs';
const { XR, load } = createXR();
load('src/features/watch/gesture.js');
const g = XR.resolve('features.watch.gesture');

test('axis intent waits through jitter and ambiguous diagonals', () => {
  assert.equal(g.axis(5, 8), null);
  assert.equal(g.axis(30, 31), null);
  assert.equal(g.axis(12, 40), 'y');
  assert.equal(g.axis(40, 12), 'x');
});
test('release uses recent intent, requires meaningful flick travel, and cancels reversals', () => {
  assert.equal(g.release(-130, -0.2, 800), 1);
  assert.equal(g.release(130, 0.2, 800), -1);
  assert.equal(g.release(-35, -0.8, 800), 1);
  assert.equal(g.release(-12, -2, 800), 0);
  assert.equal(g.release(-130, 0.8, 800), 0);
  assert.equal(g.release(-35, 0, 800), 0, 'an old flick followed by a hold is not a new flick');
});
test('edges resist without changing ordinary travel; settling stays bounded', () => {
  assert.equal(g.offset(-100, 800, true, false), -90);
  assert.ok(g.offset(100, 800, true, false) < 22);
  assert.ok(g.offset(-100, 800, false, true) > -22);
  assert.equal(g.duration(1000, 0), 340);
  assert.equal(g.duration(100, 3), 180);
});
