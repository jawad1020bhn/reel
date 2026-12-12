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
  assert.equal(g.duration(1000, 0), 280, 'a slow release still reads as movement, and is capped by distance');
});

test('settling: a hard throw lands fast, a slow drag does not jump', () => {
  /* The old formula was remaining / velocity, so after a flick — when `remaining` is
     almost the whole viewport — the harder you threw the LONGER it took. Every native
     feed does the opposite, and that inversion is what made the swipe feel unlike one. */
  const across = 800;
  assert.ok(g.duration(across, 2.5) <= 130, 'a hard throw arrives almost at once');
  assert.ok(g.duration(across, 0) >= 220, 'a deliberate drag keeps its weight');
  /* monotonic: more speed never means a longer settle, at any distance */
  for (const dist of [60, 300, 800]) {
    const speeds = [0, 0.3, 0.8, 1.2, 1.6, 2, 3];
    for (let i = 1; i < speeds.length; i++) {
      assert.ok(g.duration(dist, speeds[i]) <= g.duration(dist, speeds[i - 1]),
        `distance ${dist}: velocity ${speeds[i]} must not settle slower than ${speeds[i - 1]}`);
    }
  }
  /* short remaining travel settles sooner than a full viewport at the same speed */
  assert.ok(g.duration(40, 0.2) < g.duration(800, 0.2), 'a nudge from the edge is quick');
  assert.ok(g.duration(50, 0) >= 80, 'but never instantaneous');
  for (const d of [10, 400, 2000]) for (const v of [0, 1, 4]) {
    assert.ok(g.duration(d, v) <= 340, 'never slower than the cap');
  }
});
test('a downward pull on the first post means leave, and never anywhere else', () => {
  /* the two ways a phone user says "out": a real pull, or a short confident flick */
  assert.equal(g.dismiss(200, 0.2, 800, true), true, 'a real pull at the top leaves');
  assert.equal(g.dismiss(120, 0.1, 800, true), false, 'a half-hearted pull does not');
  assert.equal(g.dismiss(60, 0.9, 800, true), true, 'a short flick down leaves');
  assert.equal(g.dismiss(60, 0.3, 800, true), false, 'slow 60px is not a leave');
  /* the threshold scales with the viewport, so it is a proportion and not a magic number */
  assert.equal(g.dismiss(100, 0, 400, true), true);
  assert.equal(g.dismiss(100, 0, 2000, true), false, '100px on a tall screen is not a pull');
  /* not at the top: a downward pull is the previous post */
  assert.equal(g.dismiss(400, 2, 800, false), false);
  /* an upward swipe is never a leave, at any speed */
  assert.equal(g.dismiss(-400, -3, 800, true), false);
  assert.equal(g.dismiss(0, 0, 800, true), false);
});
