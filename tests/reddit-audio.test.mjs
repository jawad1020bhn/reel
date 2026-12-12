/* app.playback: the synced audio track for Reddit CMAF videos. The playable video
   files are silent; a hidden <audio> element carries the sound and is driven by the
   same handle the features already use. These tests run the real playback service
   against a fake engine, resolver, document and media elements. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

/* Node has EventTarget/CustomEvent; a fake media element only needs what wire() touches. */
class FakeMedia extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.src = "";
    this.muted = false;
    this.playbackRate = 1;
    this.preload = "";
    this.loop = false;
    this.poster = "";
    this.currentTime = 0;
    this.paused = true;
    this.plays = 0;
    this.pauses = 0;
    this.loads = 0;
  }
  setAttribute() { /* not interesting here */ }
  removeAttribute(name) { if (name === "src") this.src = ""; }
  play() { this.paused = false; this.plays++; this.dispatchEvent(new Event("play")); return Promise.resolve(); }
  pause() { this.pauses++; this.paused = true; this.dispatchEvent(new Event("pause")); }
  load() { this.loads++; }
  remove() { /* not interesting here */ }
}

function setup({ ready = null } = {}) {
  const { XR, load } = createXR();
  load("src/core/util/index.js");
  load("src/core/events.js");
  load("src/core/domain/events.js");
  const created = [];
  const fakeDocument = {
    createElement: (tag) => { const el = new FakeMedia(tag); created.push(el); return el; },
    body: { appendChild() { /* the fake element lives in `created`, not the DOM */ } },
  };
  load("src/application/services/playback.js", { document: fakeDocument });

  let currentSource = null;
  XR.provide("app.ports.playerEngine", {
    attach: () => ({ ready }),
    detach: () => {},
    currentSource: () => currentSource,
  });
  let candidates = [];
  XR.provide("app.ports.mediaResolver", { audio: () => candidates.slice(), poster: () => "" });
  /* warm cache is inert here: these tests are about the audio ladder, not prefetching */
  XR.provide("app.ports.mediaPrefetch", { blobUrl: () => "", warm: async () => null, prefetch: async () => null, warmAhead() {}, stats: () => ({}), clear() {}, setEnabled() {} });
  XR.provide("app.activity", { progressEntry: () => null, noteOpen: () => {}, saveProgress: () => {}, clearProgress: () => {} });
  const values = { startMuted: false, speed: 1, loopShorts: false, rememberProgress: false, localMediaDir: "" };
  XR.provide("app.prefs", { get: (k) => values[k], set: () => {}, onChange: () => () => {} });
  return {
    playback: XR.resolve("app.playback"),
    created,
    set candidates(list) { candidates = list; },
    onHls: () => { currentSource = { url: "https://v.redd.it/x/HLSPlaylist.m3u8", type: "hls" }; },
  };
}

const videoMedia = (audio) => ({
  id: "t3_x:0", postId: "t3_x", index: 0, kind: "video", thumb: "", poster: "",
  sources: [{ url: "https://v.redd.it/x/CMAF_720.mp4", type: "video/mp4", bitrate: 720000 }],
  hls: "https://v.redd.it/x/HLSPlaylist.m3u8", hlsFirst: false,
  audio, width: 1280, height: 720, aspect: 16 / 9, duration: 41, alt: "",
});

test("a silent-file video defers its synced audio request until play, then tries local first", async () => {
  const s = setup();
  s.candidates = [
    { url: "media/t3_x_1-audio.mp4", type: "audio/mp4", local: true },
    { url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" },
  ];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  assert.ok(audio, "an audio element was created");
  assert.equal(audio.src, "", "off-screen cells do not request audio");
  assert.equal(audio.preload, "none");
  await video.play();
  assert.equal(audio.src, "media/t3_x_1-audio.mp4", "the downloaded local file is tried first");
});

test("playing the video starts the audio track at the same position", async () => {
  const s = setup();
  s.candidates = [{ url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" }];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  video.currentTime = 3.2;
  await video.play();
  assert.equal(audio.plays, 1);
  assert.equal(audio.currentTime, 3.2);
  video.pause();
  assert.equal(audio.paused, true, "pausing the video pauses the track");
});

test("a failing audio candidate falls through to the next; exhaustion is reported, playback continues", async () => {
  const s = setup();
  s.candidates = [
    { url: "media/t3_x_1-audio.mp4", type: "audio/mp4", local: true },
    { url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" },
  ];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  const told = [];
  video.addEventListener("xr:audio-unavailable", (e) => told.push(e.detail));
  await video.play();

  audio.dispatchEvent(new Event("error"));   // the local file is missing
  assert.equal(audio.src, "https://v.redd.it/x/CMAF_AUDIO_64.mp4", "the remote track takes over");
  assert.equal(audio.plays, 2, "the track restarted");
  assert.deepEqual(told, [], "no complaint while a candidate remains");

  audio.dispatchEvent(new Event("error"));   // the remote track is blocked too
  assert.equal(told.length, 1, "the feature is told the sound is gone");
  assert.equal(told[0].url, "https://v.redd.it/x/CMAF_AUDIO_64.mp4");
  assert.equal(audio.paused, true);
  assert.equal(video.paused, false, "the video itself keeps playing, muted");
});

test("global mute and speed drive the audio track too", async () => {
  const s = setup();
  s.candidates = [{ url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" }];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  await video.play();
  s.playback.setMuted(true);
  assert.equal(audio.muted, true);
  s.playback.setSpeed(2);
  assert.equal(audio.playbackRate, 2);
  s.playback.setMuted(false);
  assert.equal(audio.muted, false);
});

test("when the ladder falls back to the HLS master, the side track steps aside (that stream has sound)", async () => {
  const s = setup();
  s.candidates = [{ url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" }];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  const told = [];
  video.addEventListener("xr:audio-unavailable", (e) => told.push(e));
  s.onHls();
  await video.play();
  assert.equal(audio.src, "", "the side track was cleared");
  assert.deepEqual(told, [], "no complaint: the HLS stream carries its own sound");
});

test("an X video (no audio field) wires no audio element at all", () => {
  const s = setup();
  s.candidates = [];
  const video = new FakeMedia("video");
  playback_wire(s, video, videoMedia(""));
  assert.equal(s.created.filter((el) => el.tag === "audio").length, 0);
});

test("destroy tears the track down with the video", async () => {
  const s = setup();
  s.candidates = [{ url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" }];
  const video = new FakeMedia("video");
  const handle = playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const audio = s.created.find((el) => el.tag === "audio");
  await video.play();
  handle.destroy();
  assert.equal(audio.paused, true);
  const playsBefore = audio.plays;
  await video.play();
  assert.equal(audio.plays, playsBefore, "no audio resurrects after destroy");
});

function playback_wire(s, video, media) {
  return s.playback.wire(video, media, {});
}

test('a swipe away while the engine attaches never starts a stale video', async () => {
  let resolve;
  const ready = new Promise(r => { resolve = r; });
  const s = setup({ ready });
  const video = new FakeMedia('video');
  const handle = playback_wire(s, video, videoMedia(''));
  const pending = handle.play();
  assert.equal(handle.play(), pending, 'repeated activation joins pending play');
  handle.deactivate();
  assert.equal(video.paused, true);
  resolve(true);
  await pending;
  assert.equal(video.plays, 0);
  handle.destroy();
});

test('an old pending play cannot pause a newly reactivated video', async () => {
  let resolve;
  const ready = new Promise(r => { resolve = r; });
  const s = setup({ ready });
  const video = new FakeMedia('video');
  const handle = playback_wire(s, video, videoMedia(''));
  const first = handle.play();
  handle.pause();
  const second = handle.play();
  resolve(true);
  await Promise.all([first, second]);
  assert.equal(video.plays, 1);
  assert.equal(video.paused, false);
  handle.destroy();
});

test('pause is immediate and a late autoplay rejection cannot retry muted playback', async () => {
  const s = setup();
  const video = new FakeMedia('video');
  let reject;
  video.play = () => { video.paused = false; video.plays++; return new Promise((_, r) => { reject = r; }); };
  const handle = playback_wire(s, video, videoMedia(''));
  const pending = handle.play();
  handle.pause();
  assert.equal(video.paused, true, 'does not wait for play() to settle');
  reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
  await pending;
  assert.equal(video.plays, 1);
  assert.equal(s.playback.muted, false, 'stale attempts do not change global audio state');
  handle.destroy();
});

test('destroying during engine attachment prevents video and side-track playback', async () => {
  let resolve;
  const s = setup({ ready: new Promise(r => { resolve = r; }) });
  s.candidates = [{ url: 'https://v.redd.it/test/audio.mp4' }];
  const video = new FakeMedia('video');
  const handle = playback_wire(s, video, videoMedia('audio'));
  const pending = handle.play();
  handle.destroy();
  resolve(true);
  await pending;
  assert.equal(video.plays, 0);
  assert.equal(s.created.find(el => el.tag === 'audio').plays, 0);
});

test('toggling while an engine is loading cancels pending playback intent', async () => {
  let resolve;
  const s = setup({ ready: new Promise(r => { resolve = r; }) });
  const video = new FakeMedia('video');
  const handle = playback_wire(s, video, videoMedia(''));
  const pending = handle.toggle();
  assert.equal(video.paused, true, 'native video is still waiting for the engine');
  handle.toggle();
  resolve(true);
  await pending;
  assert.equal(video.plays, 0, 'second toggle cancels instead of joining the pending play');
  await handle.toggle();
  assert.equal(video.plays, 1, 'a later toggle can still play normally');
  handle.destroy();
});

test("a pooled element does not accumulate audio listeners across reuses", () => {
  /* The audio ladder binds five listeners to the <video> element. destroy() unbinds them,
     but poolDetach() — the exit that KEEPS the element alive — originally did not. A pooled
     element is reused many times, so each reuse would stack another set: the track gets
     paused, seeked and re-synced several times per event, and the symptom is audio drift
     that only appears minutes in. Count the listeners rather than trusting the call order. */
  const s = setup();
  s.candidates = [{ url: "https://v.redd.it/x/CMAF_AUDIO_64.mp4", type: "audio/mp4" }];
  const video = new FakeMedia("video");
  /* Node's EventTarget has no listenerCount, so count the bindings as they happen. */
  const bound = new Map();
  const add = video.addEventListener.bind(video), remove = video.removeEventListener.bind(video);
  video.addEventListener = (t, fn, o) => { bound.set(t, (bound.get(t) || 0) + 1); return add(t, fn, o); };
  video.removeEventListener = (t, fn, o) => { if (bound.get(t)) bound.set(t, bound.get(t) - 1); return remove(t, fn, o); };
  const h = playback_wire(s, video, videoMedia("https://v.redd.it/x/CMAF_AUDIO_64.mp4"));
  const count = () => ["play", "pause", "ended", "seeked", "timeupdate"].reduce((n, t) => n + (bound.get(t) || 0), 0);
  const before = count();
  assert.ok(before > 0, "the audio ladder is bound in the first place");
  h.poolDetach();
  assert.equal(count(), 0, "poolDetach must unbind every video listener it owns");
});
