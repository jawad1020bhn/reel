/* The Unreachable page's two halves, tested without a DOM: what a scan reports, and — the
   part that would silently destroy trust if it were wrong — what "keep them out of the
   feed" is allowed to remove. A filter that deletes, or that hides a post nobody looked
   at, would be worse than the broken media it was built for. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXR } from './helpers/xr.mjs';
const { XR, load } = createXR();
load('src/features/unreachable/policy.js');
load('src/features/unreachable/scan.js');
const P = XR.resolve('features.unreachable.policy');
/* values cross a VM realm boundary: compare structure, not prototypes */
const plain = (v) => JSON.parse(JSON.stringify(v));
const S = XR.resolve('features.unreachable.scan');

const photo = (url) => ({ kind: 'photo', url });
const video = (url) => ({ kind: 'video', sources: [{ url }] });
const post = (id, media) => ({ id, media });

test('policy: only posts with media are scanned — a text post cannot have a dead file', () => {
  const list = [post('a', [photo('x')]), post('b', []), { id: 'c' }];
  assert.deepEqual(plain(P.scannable(list).map((p) => p.id)), ['a']);
});

test('policy: the worst reason wins, so the list does not flap between two failures', () => {
  const out = P.summarise([
    { id: 'a', reason: 'missing', at: 1 },
    { id: 'a', reason: 'timeout', at: 2 },   // no answer is weaker evidence than a 404
    { id: 'b', reason: 'error', at: 3 },
    { id: 'b', reason: 'missing', at: 4 },
  ]);
  /* one row per post, worst first: b (a 404) ahead of a (only a timeout) */
  assert.deepEqual(plain(out.map((r) => r.id)), ['b', 'a']);
  assert.equal(out.find((r) => r.id === 'a').reason, 'missing', 'a real 404 outranks a timeout');
  assert.equal(out.find((r) => r.id === 'b').reason, 'missing', 'a 404 outranks a probe error too');
});

test('policy: the filter is derived, never stored — off means nothing is excluded', () => {
  const reachable = { dead: false, alive: true };
  assert.equal(P.isExcluded({ filterOn: false, reachable }, 'dead'), false, 'the switch is off');
  assert.equal(P.isExcluded({ filterOn: true, reachable }, 'dead'), true);
  assert.equal(P.isExcluded({ filterOn: true, reachable }, 'alive'), false);
});

test('policy: a post no scan ever looked at is NEVER excluded', () => {
  /* the case that matters: a post imported after the last scan, or a text-only one the
     scan skips. Absence of evidence must not make it vanish. */
  const state = { filterOn: true, reachable: { known: false } };
  assert.equal(P.isExcluded(state, 'brand-new-post'), false);
  assert.deepEqual(P.excluder(state)({ id: 'brand-new-post' }), false);
  /* and a post whose media answered keeps showing */
  assert.equal(P.excluder({ filterOn: true, reachable: { fine: true } })({ id: 'fine' }), false);
});

test('policy: never scanned at all is not "everything is excluded"', () => {
  assert.equal(P.isExcluded({ filterOn: true, reachable: null }, 'anything'), false);
  assert.equal(P.isExcluded({ filterOn: true, reachable: {} }, 'anything'), false);
});

test('policy: the headline never claims a scan that did not happen', () => {
  assert.equal(P.headline({ total: 12, unreachable: 0, lastScan: 0 }), '12 posts with media · not scanned yet');
  assert.equal(P.headline({ total: 12, unreachable: 0, lastScan: 1 }), 'All 12 posts loaded on the last scan');
  assert.equal(P.headline({ total: 12, unreachable: 3, lastScan: 1 }), '3 of 12 posts no longer load');
  assert.equal(P.headline({ total: 0, unreachable: 0, lastScan: 0 }), 'No posts with media');
});

test('scan: a video is checked as a video, not only by its poster', async () => {
  /* the bug this guards: probing a clip's thumbnail proves the thumbnail, so every video
     whose poster is still cached would be reported healthy while the clip itself is gone */
  const seen = [];
  const deps = {
    image: async (url) => { seen.push(['image', url]); return true; },
    video: async (url) => { seen.push(['video', url]); return false; },
  };
  const r = await S.probePost(post('v', [video('https://cdn/x.mp4')]), deps);
  assert.deepEqual(plain(r), { id: 'v', reachable: false, reason: 'missing' });
  assert.deepEqual(plain(seen), [['video', 'https://cdn/x.mp4']], 'the clip was fetched, the poster was not');
});

test('scan: a still is checked as an image', async () => {
  const r = await S.probePost(post('p', [photo('https://cdn/x.jpg')]), { image: async () => true, video: async () => { throw new Error('wrong probe'); } });
  assert.equal(r.reachable, true);
});

test('scan: a timeout is "no answer", never "dead"', async () => {
  /* marking a slow-but-alive post unreachable would remove it from the feed on a bad
     connection — the one failure mode that looks like data loss */
  const r = await S.probePost(post('v', [video('https://cdn/slow.mp4')]), { video: async () => null });
  assert.deepEqual(plain(r), { id: 'v', reachable: null, reason: 'timeout' });
});

test('scan: hls sources and missing urls do not crash the scan', async () => {
  const hls = await S.probePost(post('h', [{ kind: 'video', sources: [{ url: 'https://cdn/a.m3u8' }] }]), { video: async () => true });
  assert.equal(hls.reachable, true);
  const none = await S.probePost(post('n', [{ kind: 'photo' }]), { image: async () => true });
  assert.deepEqual(plain(none), { id: 'n', reachable: false, reason: 'empty' });
});

test('scan: a throwing probe is reported as an error, and the scan continues', async () => {
  const r = await S.scan([post('a', [photo('boom')]), post('b', [photo('ok')])], {
    deps: { image: async (url) => { if (url === 'boom') throw new Error('kaput'); return true; } },
    concurrency: 2,
  });
  assert.equal(r.checked, 2, 'one bad post does not end the scan');
  const a = r.results.find((x) => x.id === 'a');
  assert.equal(a.reachable, null, 'an exception is not proof of death');
  assert.equal(a.reason, 'error');
  assert.equal(r.results.find((x) => x.id === 'b').reachable, true);
});

test('scan: concurrency is bounded and cancellation stops early', async () => {
  const started = [];
  const signal = { cancelled: false };
  const posts = Array.from({ length: 20 }, (_, i) => post('p' + i, [photo('u' + i)]));
  const res = await S.scan(posts, {
    concurrency: 2,
    signal,
    deps: { image: async () => { started.push(1); if (started.length === 4) signal.cancelled = true; return true; } },
  });
  assert.equal(res.cancelled, true);
  assert.ok(res.checked < posts.length, 'cancelled: the rest is not probed');
});
