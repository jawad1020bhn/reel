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
import { readFileSync, statSync } from "node:fs";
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

/* Recorded when v11 shipped: Edition 07 Floating Chrome — the overhaul changed the
   entire shell stylesheet set while VERSION stayed v10, so installed PWAs kept serving
   the Edition 05 shell from xreels-shell-v10 and the redesign appeared not to exist.
   The handler body itself is unchanged from v10 (hash cb7313e579ad) — the version bump
   alone is what moves installed devices onto the new shell.
   Update BOTH the VERSION above and this pin in the same commit — that is the point. */
const PINNED = { version: "v12", hash: "cb7313e579ad" };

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

test("sw.js: every precached path exists", () => {
  /* The list is written by hand. A renamed file is not a failed install (each fetch is
     forgiving) so nothing would ever report it — it just silently stops being cached. */
  const block = /const PRECACHE = \[([\s\S]*?)\];/.exec(src)?.[1] || "";
  const paths = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paths.length > 5, "the precache list must not be empty");
  const missing = paths.filter((rel) => { try { statSync(new URL("../" + rel, import.meta.url)); return false; } catch { return true; } });
  assert.equal(missing.join(", "), "", "these precache entries do not exist and would 404 on every install");
});

test("sw.js: the install handler precaches, not just skipWaiting", () => {
  const install = /self\.addEventListener\("install"[\s\S]*?\n\}\);/.exec(src);
  assert.ok(install, "an install handler must exist");
  assert.match(install[0], /caches\.open|PRECACHE/, "install must populate the shell cache, not only skipWaiting");
  assert.match(install[0], /skipWaiting/, "and it must still activate immediately");
});

test("offline.js: the shell list it hands the worker is free of phantom paths", () => {
  /* This list had drifted: styles/layout.css and data/posts.js were never files, and
     editorial.css moved to the Discover feature. Nothing failed; the worker just paid a
     404 per phantom entry during install. */
  const shellSrc = readFileSync(new URL("../src/infrastructure/media/offline.js", import.meta.url), "utf8");
  const block = /const SHELL = \[([\s\S]*?)\];/.exec(shellSrc)?.[1] || "";
  const paths = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paths.length > 5, "SHELL must list something");
  const missing = paths.filter((rel) => {
    if (rel === "./") return false;
    try { statSync(new URL("../" + rel, import.meta.url)); return false; } catch { return true; }
  });
  assert.equal(missing.join(", "), "", "phantom paths in SHELL cost an install-time 404 each");
});
