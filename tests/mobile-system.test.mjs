/* The things a phone expects from a player, pinned so they are not lost again.
   README.md §5 lists M-14 (wake lock), M-15 (lock-screen keys) and M-17 (Share) as
   gaps; by the time of this plan all three were implemented but none was tested,
   because none of them had ever been exercised. This file is that exercise. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const watch = () => read("src/features/watch/index.js");

test("M-15: every hardware key a lock screen offers reaches the feed", () => {
  /* The action map moved to core.media.actions so that bind and unbind are one
     list (sibling test: tests/media-actions.test.mjs). The intent is unchanged:
     every key the lock screen can send must be handled. */
  const actions = read("src/core/media/actions.js");
  for (const action of ["play", "pause", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto"]) {
    assert.ok(actions.includes(`["${action}"`), `${action} must be handled`);
  }
  /* ...and Watch must give each of them something to do. A registered handler with
     no command behind it is a dead button on the lock screen. */
  const src = watch();
  assert.match(src, /msActions\.mount\(ms,/);
  for (const cmd of ["play:", "pause:", "prev:", "next:", "seekBy:", "seekTo:"]) {
    assert.ok(src.includes(cmd), `watch must supply the ${cmd.replace(":", "")} command`);
  }
  assert.match(src, /MediaMetadata/, "the lock screen needs a title, not a blank card");
  assert.match(src, /setPositionState/, "the lock screen scrubber needs a position");
  assert.match(src, /msActions\.unmount\(ms, S\.msBound\)/,
    "teardown must null what was bound, not a hand-written second list");
});

test("M-14: the wake lock is taken while playing and given back on hide", () => {
  const src = watch();
  assert.match(src, /wakeLock\.request\("screen"\)/);
  assert.match(src, /visibilitychange/, "a hidden page must hand the lock back");
  assert.match(src, /setWake\(false\)/, "and there must be a path that releases it");
});

test("Android/system Back closes expanded search before changing routes", () => {
  const layout = read("src/shell/layout.js");
  assert.match(layout, /backEntry = overlay\.register\(\(\) => closeSearch\(\{ instant: true, restore: false \}\)\)/);
  assert.match(layout, /if \(backEntry\) \{\s*overlay\.release\(backEntry\);\s*backEntry = null;/);
});

test("M-17: Share is offered where the platform has it, and copies otherwise", () => {
  assert.match(read("src/ui/post-menu.js"), /canShare\(\)[\s\S]{0,80}Share…/, "the post menu offers Share");
  const actions = read("src/application/services/actions.js");
  assert.match(actions, /navigator|platform\.share/, "share goes through the platform port");
  assert.match(actions, /Link copied/, "and falls back to the clipboard when it is refused");
});

test("M-14/15: the player reports the clip that is actually playing", () => {
  const src = watch();
  assert.match(src, /function syncMediaSession\(\)/, "metadata is re-synced, not set once");
  assert.match(src, /playbackState/, "the lock screen shows play/pause correctly");
});
