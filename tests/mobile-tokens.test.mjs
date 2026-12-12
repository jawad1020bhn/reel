/* The mobile contract, layer by layer. Each block pins one decision from
   docs/superpowers/plans/2026-12-11-android-max.md so a later edit cannot
   quietly undo it: insets are declared once, chrome pays them, fields stay
   16px, sheets use dvh, and the guard file keeps every one of those. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("tokens: the safe-area insets are declared once, in tokens.css", () => {
  const css = read("styles/tokens.css");
  for (const side of ["t", "b", "l", "r"]) {
    assert.match(css, new RegExp(`--inset-${side}:\\s*env\\(safe-area-inset-`), `--inset-${side} must read env()`);
  }
  assert.match(css, /--tap-min:\s*44px/);
  assert.match(css, /--edge-b:\s*calc\(var\(--inset-b\)/);
});

test("tokens: the stylesheets consume the tokens instead of calling env()", () => {
  /* every sheet the manifest loads, derived rather than hand-listed */
  const files = [...new Set([
    ...(read("src/manifest.js").match(/styles\/[\w/-]+\.css/g) || []),
    ...(read("src/manifest.js").match(/styles\/features\/[\w-]+\.css/g) || []),
  ])].filter((f) => f !== "styles/tokens.css");
  for (const file of files) {
    const css = read(file);
    assert.doesNotMatch(css, /env\(safe-area-inset-/, `${file} must use --inset-*, not env()`);
  }
});

test("shell: the dock and the header pay the notch through the tokens", () => {
  const css = read("styles/shell.css");
  assert.match(css, /\.mobile-nav \{[^}]*bottom: var\(--edge-b\)/s, "the dock sits on --edge-b");
  assert.match(css, /\.hdr-in \{[^}]*height: calc\(56px \+ var\(--inset-t\)\)/s);
});

test("watch: the phone bar pads for the home indicator", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell-bar \{[^}]*calc\(6px \+ var\(--inset-b\)\)/s);
});
