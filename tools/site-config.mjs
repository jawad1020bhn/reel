/* tools/site-config.mjs — read and write site.config.js (shared by the CLIs).

   site.config.js is a tiny script (`window.XREELS_SITE = {…}`), so reading it
   means running it with a fake `window`. Writing it always goes through one
   template, so every CLI leaves the same, commented file behind. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FILE = join(ROOT, "site.config.js");

export const DEFAULT_AVAILABILITY = { enabled: false, seed: "", graceMinutes: 5, forceTries: 7, forceMinutes: 30 };
const clampInt = (value, min, max, fallback) => (Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback);

/** The current config, or an empty one when the file is missing or unreadable. */
export function readSiteConfig() {
  if (!existsSync(FILE)) return { closed: false, closedNotice: "", salt: "", hash: "", hint: "", title: "saves", availability: { ...DEFAULT_AVAILABILITY } };
  const window = {};
  try { runInNewContext(readFileSync(FILE, "utf8"), { window }); } catch { /* fall through to the empty config */ }
  const c = window.XREELS_SITE && typeof window.XREELS_SITE === "object" ? window.XREELS_SITE : {};
  const a = c.availability && typeof c.availability === "object" ? c.availability : {};
  return {
    closed: c.closed === true, closedNotice: String(c.closedNotice || ""),
    salt: String(c.salt || ""), hash: String(c.hash || ""), hint: String(c.hint || ""), title: String(c.title || "saves"),
    availability: {
      enabled: a.enabled === true || a.enabled === "on" || a.enabled === 1,
      seed: String(a.seed ?? ""),
      graceMinutes: clampInt(a.graceMinutes, 0, 30, 5),
      forceTries: clampInt(a.forceTries, 0, 20, 7),        // right passcodes in a row that force a closed library open; 0 = never
      forceMinutes: clampInt(a.forceMinutes, 1, 30, 30),   // how long a forced opening lasts
    },
  };
}

const CLOSED_TEMPLATE = (c) => `/* saves — this deployment is CLOSED.

   \`closed: true\` closes the library everywhere, including a local file://
   copy: nothing boots, no passcode is asked, no data is fetched. There is no
   passcode that reopens it. Reopening would mean editing this file, setting
   a password again (npm run site:password -- "…" --reopen) and adding a
   dataset again — all of which were removed on purpose.

   The fields below are kept so the file stays a valid config; see README.md §6
   for what each one meant when the library was open. */
window.XREELS_SITE = {
  closed: true,
  closedNotice: ${JSON.stringify(c.closedNotice || "This library has been closed by its owner.")},
  salt: ${JSON.stringify(c.salt)},
  hash: ${JSON.stringify(c.hash)},
  hint: ${JSON.stringify(c.hint)},
  title: ${JSON.stringify(c.title)},
  availability: { enabled: ${c.availability.enabled ? "true" : "false"}, seed: ${JSON.stringify(c.availability.seed)}, graceMinutes: ${c.availability.graceMinutes}, forceTries: ${c.availability.forceTries}, forceMinutes: ${c.availability.forceMinutes} },
};
`;

const TEMPLATE = (c) => c.closed ? CLOSED_TEMPLATE(c) : `/* saves — the password of this deployment.

   Empty salt + hash  → no site password: the app opens straight away
                         (this is what a local, double-clicked copy wants).
   Filled in           → every visitor of this deployment must type the
                         password before the app opens.

   Set it with:   npm run site:password -- "your password"
   Read more in:  README.md (section 6)

   Only the salted SHA-256 digest lives here — never the password itself.
   The digest is read by src/application/services/site.js and checked by
   src/shell/site-gate.js.

   availability — the opening hours of the password (src/core/availability.js):
     enabled       true → the password only works inside its windows
     seed          "" → the calendar is derived from the hash above (a new
                   password = a new calendar); any text reshuffles it on its own
     graceMinutes  minutes to finish after a window closes (0–30)
     forceTries    the one way through a closed door: the right password this
                   many times in a row (0–20; 0 = never) …
     forceMinutes  … opens the library for this long (1–30), then it closes again
   Switch with:  npm run site:password -- --hours on|off   ·  preview:  npm run site:hours */
window.XREELS_SITE = {
  closed: false,
  salt: ${JSON.stringify(c.salt)},
  hash: ${JSON.stringify(c.hash)},
  hint: ${JSON.stringify(c.hint)},
  title: ${JSON.stringify(c.title)},
  availability: { enabled: ${c.availability.enabled ? "true" : "false"}, seed: ${JSON.stringify(c.availability.seed)}, graceMinutes: ${c.availability.graceMinutes}, forceTries: ${c.availability.forceTries}, forceMinutes: ${c.availability.forceMinutes} },
};
`;

export function writeSiteConfig(config) {
  const c = { ...readSiteConfig(), ...config, availability: { ...DEFAULT_AVAILABILITY, ...(config.availability || {}) } };
  writeFileSync(FILE, TEMPLATE(c), "utf8");
  return c;
}
