/* site.config.js — deployment gate for the Blood/WebAssembly build.
 *
 * Same contract as the production PWA's site.config.js (window.XREELS_SITE):
 * the gate is checked on every load, nothing is stored, and a local file://
 * copy is never gated. This file is never served from the service-worker
 * cache, so editing it takes effect on the next load.
 *
 * Options:
 *   closed: true            — refuse to boot at all (no passcode reopens it).
 *   closedNotice: "…"       — message shown when closed.
 *   hash: "<hex sha256>"    — sha256(salt + ":" + password), hex-encoded.
 *                             Generate with:
 *                               printf '%s' "SALT:PASSWORD" | sha256sum
 *   salt: "…"               — salt prepended to the password before hashing.
 *   password: "…"           — plaintext alternative to hash (weaker; prefer hash).
 *   hint: "…"               — text shown under the prompt.
 *   title: "…"              — title shown on the gate (default "saves").
 *
 * Honesty note (mirrors the production README): a client-side gate stops
 * casual visitors only. The static files of a deployment — including the
 * library JSON — remain public URLs. For real protection gate the whole
 * deployment server-side (e.g. your host's access control) and keep the
 * export out of it.
 *
 * Not ported from the production build: opening-hours windows
 * (availability schedules / forced-open tries). The passcode itself is.
 */
window.XREELS_SITE = {
  // closed: false,
  // hash: '',
  // salt: '',
  // hint: '',
  // title: 'saves',
};
