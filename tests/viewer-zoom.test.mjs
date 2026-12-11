import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXR } from './helpers/xr.mjs';
const { XR, load } = createXR();
load('src/features/viewer/zoom.js');
const z = XR.resolve('features.viewer.zoom');

/* values from the skill module run in a fresh VM realm, so their prototypes do not
   match this realm's — compare fields, not object identity */
const eq = (a, b) => { assert.equal(a.scale, b.scale); assert.equal(a.x, b.x); assert.equal(a.y, b.y); };
const box = (w, h, nw, nh) => ({ w, h, drawnW: z.fitted(w, h, nw, nh).w, drawnH: z.fitted(w, h, nw, nh).h });

test('object-fit geometry letterboxes a landscape still inside a portrait frame', () => {
  const f = z.fitted(400, 800, 1600, 900);
  assert.equal(f.w, 400);
  assert.equal(f.h, 225);
  const p = z.fitted(400, 800, 900, 1600);   // portrait still in a 400×800 box: 1:2 is wider
  assert.equal(p.w, 400);
  assert.equal(p.h, 711.1111111111111);
});

test('a still that is already fully visible cannot be panned at fit scale', () => {
  const b = box(400, 800, 1600, 900);
  assert.equal(z.limits(b.w, b.h, b.drawnW, b.drawnH, 1).x, 0);
  assert.equal(z.limits(b.w, b.h, b.drawnW, b.drawnH, 1).y, 0);
  eq(z.pan({ scale: 1, x: 0, y: 0 }, 120, -80, b), { scale: 1, x: 0, y: 0 });
});

test('pan stops at the image edge and rubber-bands past it', () => {
  const b = box(400, 800, 1600, 900);
  const zoomed = { scale: 2, x: 0, y: 0 };
  const lim = z.limits(b.w, b.h, b.drawnW, b.drawnH, 2);
  assert.equal(lim.x, 200);                       // 400×225 drawn at 2x inside 400×800
  assert.equal(lim.y, 0);
  assert.equal(z.pan(zoomed, -90, 0, b).x, -90);   // inside the range: 1:1
  const past = z.pan(zoomed, -400, 0, b).x;        // beyond the edge: resisted, not 1:1
  assert.ok(past < -200 && past > -400);
  assert.equal(z.clampPan(z.pan(zoomed, -400, 0, b), b).x, -200);  // release settles on the edge
  assert.equal(z.pan(zoomed, 0, 500, b).y, 0);     // no vertical room in a letterboxed still
});

test('zoom keeps the pixel under the pointer still', () => {
  const b = box(400, 800, 400, 800);
  const start = { scale: 1, x: 0, y: 0 };
  const px = 100, py = -200;
  const out = z.zoomAt(start, 2, px, py, b);
  // the screen point under the fingers is still the same pixel after scaling
  assert.equal(out.scale, 2);
  assert.ok(Math.abs(out.x + out.scale * px - px) < 1e-9);
  assert.ok(Math.abs(out.y + out.scale * py - py) < 1e-9);
});

test('scale is clamped to the allowed range and settled below the snap threshold', () => {
  const b = box(400, 800, 400, 800);
  assert.equal(z.zoomAt({ scale: 1, x: 0, y: 0 }, 99, 0, 0, b).scale, z.MAX);
  assert.equal(z.zoomAt({ scale: 1, x: 0, y: 0 }, 0.1, 0, 0, b).scale, z.MIN);
  eq(z.settle({ scale: 1.02, x: 30, y: 30 }, b), { scale: 1, x: 0, y: 0 });
  eq(z.settle({ scale: 2, x: 9999, y: 0 }, b), { scale: 2, x: 200, y: 0 });
});

test('double-tap climbs 1 → 2.5 → 5 → 1', () => {
  const b = box(400, 800, 400, 800);
  const s1 = z.toggleClimb({ scale: 1, x: 0, y: 0 }, 0, 0, b);
  assert.equal(s1.scale, 2.5);
  const s2 = z.toggleClimb(s1, 0, 0, b);
  assert.equal(s2.scale, 5);
  const s3 = z.toggleClimb(s2, 0, 0, b);
  eq(s3, { scale: 1, x: 0, y: 0 });
});

test('taps are only taps when short and still; transforms are stable strings', () => {
  assert.equal(z.isTap(120, 3), true);
  assert.equal(z.isTap(500, 3), false);
  assert.equal(z.isTap(120, 40), false);
  assert.equal(z.transform({ scale: 2, x: -10.1234, y: 5 }), 'translate3d(-10.1px, 5.0px, 0) scale(2.000)');
  assert.equal(z.percent({ scale: 2.5 }), 250);
  assert.equal(z.isZoomed({ scale: 1 }), false);
  assert.equal(z.isZoomed({ scale: 1.5 }), true);
});
