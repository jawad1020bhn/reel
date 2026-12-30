/* The mobile contract, layer by layer. Each block pins one decision from the
   Android-first pass (README.md §5) so a later edit cannot quietly undo it:
   insets are declared once, chrome pays them, fields stay 16px, sheets use dvh,
   and the guard file keeps every one of those. */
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
  assert.match(css, /\.hdr-in \{[^}]*height: calc\(var\(--hdr-h\) \+ var\(--inset-t\)\)/s, "the header height still pays the notch (Edition 05: via --hdr-h token)");
});

test("watch: the phone bar pads for the home indicator", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell-bar \{[^}]*calc\(6px \+ var\(--inset-b\)\)/s);
});

test("forms: the touch rule covers every field, at 16px and a 44px target", () => {
  const css = read("styles/components.css");
  /* the rule M-02 landed, extended — find the one block that names .input */
  const rule = [...css.matchAll(/\[data-touch="on"\] \.input[\s\S]*?\{[^}]*\}/g)].map((m) => m[0]).pop();
  assert.ok(rule, "a touch field rule must exist");
  assert.match(rule, /font-size: 16px/, "M-02: 16px, or iOS zooms on focus");
  assert.match(rule, /min-height: (var\(--tap-min\)|44px)/, "M-12: a 44px target");
  for (const field of [".select", ".lib-search", ".lib-sort"]) {
    assert.ok(rule.includes(field), `${field} must be covered`);
  }
});

test("forms: the library sort control is lifted on touch, not shrunk", () => {
  /* It lives in library.css at 13px/40px for the desktop row. The touch layer in
     components.css is what makes it a field a thumb can hit. */
  const lib = read("styles/features/library.css");
  assert.match(lib, /\.lib-controls \.select\.lib-sort \{[^}]*font-size: 13px/s,
    "the desktop sizing stays as designed");
  assert.match(lib, /\.lib-controls \.select\.lib-sort \{[^}]*height: 40px/s);
  assert.match(read("styles/components.css"), /\[data-touch="on"\] \.lib-sort \{[^}]*font-size: 16px/,
    "the touch layer lifts it to 16px / --tap-min");
});

test("motion: an emphasized curve exists for surfaces that enter", () => {
  const css = read("styles/tokens.css");
  assert.match(css, /--ease-emph: cubic-bezier\(0\.2, 0, 0, 1\)/);
  /* Edition 05 motion law: 120 state · 220 enter/exit · 340 page/sheet. */
  assert.match(css, /--dur-enter: 220ms/);
  assert.match(css, /--dur-exit: 220ms/);
  assert.match(css, /--dur-3: 340ms/);
});

test("M-20: no surface is sized in bare vh — the URL bar moves", () => {
  const css = read("styles/components.css");
  /* every vh height needs a dvh partner on the next declaration */
  for (const m of css.matchAll(/([^\n{}]+)\{([^}]*)\}/g)) {
    const [sel, decls] = [m[1].split("{").pop().trim(), m[2]];
    for (const d of decls.split(";")) {
      const decl = d.trim();
      const hit = decl.match(/^((?:max-|min-)?height):\s*[\d.]+vh$/);
      if (!hit) continue;
      assert.match(decls, new RegExp(`${hit[1]}:\\s*[^;]*dvh`), `${sel.slice(0, 50)} sizes ${hit[1]} in vh with no dvh fallback`);
    }
  }
});
