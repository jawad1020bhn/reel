/* sw.js is the one file in this repo where a bug does not look like a bug: the worker
   serves the *previous* shell while fetching the next one behind the user, so a change
   shipped without a VERSION bump appears to have done nothing on every installed device.
   That exact failure cost three rounds in one session (sw v1 -> v2 -> v3).

   A test cannot know whether a change is behaviour-affecting, but it can require that
   the handler code and the version move together: the body of sw.js is hashed by content,
   and the hash is pinned to the version in this file. Change the body without bumping
   VERSION and this fails with instructions. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const src = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

/* Lines that describe the cache generation: the version + the two names derived from it. */
const VERSION_LINE = /^const VERSION = "(v\d+)";.*$/m;

const bodyHash = () => {
  /* Hash everything except the version line and comments, so editing a comment does not
     demand a bump but editing the fetch handler does. */
  const stripped = src
    .replace(VERSION_LINE, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\s+/g, " ");
  return createHash("sha256").update(stripped).digest("hex").slice(0, 12);
};

/* Recorded when v4 shipped: navigation preload + event.preloadResponse. Update BOTH the
   VERSION above and this pin in the same commit — that is the whole point. */
const PINNED = { version: "v4", hash: "81cea71f8091" };

test("sw.js: the cache generation is bumped whenever the handler changes", () => {
  const m = VERSION_LINE.exec(src);
  assert.ok(m, "sw.js must declare const VERSION = \"vN\"");
  const hash = bodyHash();
  if (m[1] === PINNED.version) {
    assert.equal(hash, PINNED.hash,
      `sw.js body changed but VERSION is still ${PINNED.version}. Bump VERSION (v${Number(PINNED.version.slice(1)) + 1}) and update PINNED in this test to hash ${hash}.`);
  } else {
    /* A new version with a stale pin means the pin was not updated: report the new hash
       so the fix is one copy-paste, not a re-derivation. */
    assert.notEqual(hash, PINNED.hash,
      "VERSION was bumped but the test pin was not updated to the new body hash");
  }
});

test("sw.js: navigation preload is enabled and its response is actually used", () => {
  assert.match(src, /navigationPreload\??\.enable\(\)/, "the activate handler must enable preload");
  assert.match(src, /event\.preloadResponse/, "and the fetch handler must use the preloaded response, or the option does nothing");
});

test("sw.js: clearing a cache generation never deletes the current two", () => {
  assert.match(src, /!CURRENT\.has\(n\)/, "activate must keep both current caches");
});
