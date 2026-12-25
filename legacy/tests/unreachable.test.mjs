/* The Unreachable page's two halves, tested without a DOM: what a scan reports, and — the
   part that would silently destroy trust if it were wrong — what "keep them out of the
   feed" is allowed to remove. A filter that deletes, or that hides a post nobody looked
   at, would be worse than the broken media it was built for. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXR } from './helpers/xr.mjs';
const { XR, load } = createXR();
load('src/core/unreachable/policy.js');
load('src/core/unreachable/scan.js');
const P = XR.resolve('core.unreachable.policy');
/* values cross a VM realm boundary: compare structure, not prototypes */
const plain = (v) => JSON.parse(JSON.stringify(v));
const S = XR.resolve('core.unreachable.scan');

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

test('scan: an .m3u8 is never handed to a <video> element', async () => {
  /* Chromium fires `error` for HLS on a plain media element, while the real player plays
     it through hls.js. Probing the playlist therefore reported a perfectly good clip as
     dead. The playlist is not a probe target: with no poster it is "no answer". */
  let probed = null;
  const hls = await S.probePost(
    post('h', [{ kind: 'video', sources: [{ url: 'https://cdn/a.m3u8' }] }]),
    { video: async () => { probed = 'video'; return true; }, image: async () => { probed = 'image'; return true; } },
  );
  assert.equal(probed, null, 'neither probe ran: a playlist proves nothing either way');
  assert.equal(S.sourceUrl({ sources: [{ url: 'https://cdn/a.m3u8' }] }), '', 'sourceUrl refuses a playlist');
  assert.equal(hls.reachable, null, 'no evidence is not evidence of death');
  assert.equal(hls.reason, 'timeout');

  const none = await S.probePost(post('n', [{ kind: 'photo' }]), { image: async () => true });
  assert.deepEqual(plain(none), { id: 'n', reachable: false, reason: 'empty' });
});

test('scan: a Reddit v2 clip with an mp4 ladder and hlsFirst is not declared missing', async () => {
  /* The case that hid real posts: sources are a GUESS built from a base URL, hlsFirst is
     on, so the real player uses the playlist. Judging the guessed mp4 hid a post that
     plays. The poster decides instead. */
  const media = {
    kind: 'video', hlsFirst: true, hls: 'https://v.redd.it/x/HLSPlaylist.m3u8',
    poster: 'https://preview.redd.it/p.jpg',
    sources: [{ url: 'https://v.redd.it/x/DASH_480.mp4' }, { url: 'https://v.redd.it/x/DASH_720.mp4' }],
  };
  const alive = await S.probePost(post('a', [media]), { video: async () => false, image: async () => true });
  assert.equal(alive.reachable, true, 'hlsFirst: a dead guessed mp4 must not condemn the post');
  const gone = await S.probePost(post('b', [media]), { image: async () => false });
  assert.equal(gone.reachable, false, 'but a dead poster is a real finding');
  const silent = await S.probePost(post('c', [media]), { image: async () => null });
  assert.equal(silent.reachable, null, 'and a timeout stays a timeout');
});

test('scan: a clip with no playable url and no poster is no answer, never "missing"', async () => {
  const r = await S.probePost(post('v', [{ kind: 'video', sources: [], hls: 'https://v.redd.it/x/HLSPlaylist.m3u8' }]), {});
  assert.equal(r.reachable, null, 'nothing was probed, so nothing was proven');
  assert.equal(r.reason, 'timeout');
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

/* ---- the service: what a re-scan is allowed to do to a verdict it already holds ---- */

function service(stored = {}, scanResults = [], { cancelled = false } = {}) {
  const { XR: X, load: ld } = createXR();
  ld('src/core/events.js');
  ld('src/core/domain/events.js');
  ld('src/core/unreachable/policy.js');
  ld('src/application/services/unreachable.js');
  const prefs = { hideUnreachable: true };
  /* the real port is Promise-based in both directions; `persist()` calls .catch() */
  X.provide('app.ports.storage', {
    get: async (k) => stored[k],
    set: async (k, v) => { stored[k] = v; },
    remove: async () => {},
  });
  X.provide('app.prefs', {
    get: (k) => prefs[k],
    set: (p) => Object.assign(prefs, p),
    on: () => () => {},
  });
  /* the scan module is a pure core; feed it the results the test wants to happen */
  X.provide('core.unreachable.scan', {
    scan: async () => ({ checked: scanResults.length, results: scanResults, cancelled }),
  });
  ld('src/application/services/unreachable.js');
  const svc = X.resolve('app.unreachable');
  return svc.load().then(() => svc);
}

test('service: a re-scan timeout does not undo a proven 404', async () => {
  /* The policy module states the rule for one scan; the persistent map must obey it too,
     or pressing "Scan again" quietly lets a dead post back into the feed. */
  const svc = await service({ 'xreels.unreachable.v1': { reachable: { dead: false, alive: true }, lastScan: 1 } }, [
    { id: 'dead', reachable: null, reason: 'timeout' },   // no answer this time
    { id: 'alive', reachable: true, reason: 'ok' },
  ]);
  await svc.run({ posts: [] });
  assert.equal(svc.isExcluded('dead'), true, 'silence is not a reprieve');
  assert.equal(svc.isExcluded('alive'), false);
});

test('service: a later 404 does replace a stored "alive"', async () => {
  const svc = await service({ 'xreels.unreachable.v1': { reachable: { again: true } } }, [
    { id: 'again', reachable: false, reason: 'missing' },
  ]);
  await svc.run({ posts: [] });
  assert.equal(svc.isExcluded('again'), true, 'positive evidence in both directions still wins');
});

test('service: a cancelled scan does not claim to be a scan', async () => {
  const svc = await service({ 'xreels.unreachable.v1': { reachable: {}, lastScan: 0 } }, [
    { id: 'a', reachable: false, reason: 'missing' },
  ], { cancelled: true });
  const res = await svc.run({ posts: [] });
  assert.equal(svc.lastScan, 0, 'a partial pass must not date-stamp the library as scanned');
  assert.equal(res.cancelled, true, 'and it says so, rather than reporting a finished scan');
  /* the verdicts it did establish are still real and still stored */
  assert.equal(svc.isExcluded('a'), true);
});
