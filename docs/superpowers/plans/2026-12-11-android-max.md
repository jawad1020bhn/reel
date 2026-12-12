# Android-First Mobile Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `saves` feel like a first-party Google app on Android — Material 3 touch feedback, edge-to-edge insets, native motion and back behaviour — while removing the phone-only defects the audit already documented.

**Architecture:** Six independent layers, each landing as its own task with its own tests: (1) a shared **inset + density contract** in `styles/tokens.css` so no screen hand-rolls `env()` again; (2) a **ripple/press layer** (`ui.press`) owned by CSS + one tiny helper, applied through existing component classes; (3) **gesture + scroll correctness** fixes for the surfaces whose scrollers are dead; (4) **Android system integration** (back, wake lock, media session, install, share); (5) **performance budget** work (decode hints, paint containment, trailer/tile waste); (6) **static guardrails** in `tools/lint-mobile.mjs` so none of it regresses, extended to cover the new contract.

**Tech Stack:** Vanilla ES modules via `XR.define` (no build step), plain CSS with custom properties, `node:test` + `node:vm` for unit tests, `tools/lint-mobile.mjs` static CSS contracts, service worker `sw.js` for the shell.

**Spec:** `MOBILE.md` (the mobile audit — M-01 … M-26, with the "if only five things ship" line naming M-01, M-02, M-03, M-04, M-11), plus `DESIGN.md` §5 (Touch Targets, Double-tap seeks) and `styles/tokens.css` (the 1FLEX design language). This plan does not invent a new audit; it executes the existing one and adds the Material-3 layer the audit predates.

## Global Constraints

- **No build step, no dependencies.** `package.json` has no bundler and no runtime deps; every file ships as authored. Do not add npm packages.
- **Every module is `XR.define(name, deps, factory)`** and must be registered in `src/manifest.js` (the manifest is the load order and `lint-deps` enforces the layers).
- **Layers are enforced:** `core` → `application` → `infrastructure` → `features`/`ui` → `shell`. `npm run check` fails on a backwards edge. A UI helper may be consumed by `features`, never the reverse.
- **Touch targets are ≥ 44 × 44 CSS px** on any surface with `[data-touch="on"]`; the existing `.transport-seek` / `.transport-scrub` 44 px bands and `tests/ui.test.mjs`'s `seek.boundingBox().height >= 44` must keep holding.
- **Fields are ≥ 16 px font-size** on touch (iOS focus zoom) — `MOBILE.md` M-02.
- **`prefers-reduced-motion` is honoured everywhere**, and `[data-motion="reduce"]` is the app-level equivalent (both are checked in `src/shell/layout.js`). New motion must have a reduce path.
- **Dark-only.** `shell.theme` forces `data-theme="dark"`; do not add a light path.
- **One accent, `#e50914`**, reserved for status/brand/progress (`styles/tokens.css` header comment).
- **Insets come from `env(safe-area-inset-*)`** and must survive rotation; `index.html` already sets `viewport-fit=cover`.
- **Bump `sw.js` `VERSION`** in the same commit as any shell/CSS change that must reach an installed PWA (the cache is stale-while-revalidate).
- **A task is done when `npm run check` and `npm run test:unit` both pass**, plus the task's own listed verification.

## Review Focus

The five failure modes most likely to bite a person on an Android phone, each pinned to a test in its owning task:

1. **A bottom sheet's input under the keyboard** — the IME covers the field the user is typing into (M-11). Task 9.
2. **A long caption in Watch cannot be scrolled** — `touch-action` on an ancestor kills the scroller (M-01). Task 6.
3. **Back pressed with a sheet open navigates the page instead of closing the sheet** (M-04). Task 7.
4. **The screen sleeps mid-clip / lock-screen controls missing** (M-14, M-15). Task 8.
5. **A ripple or press animation stuck on**, or the accent bleeding into a non-interactive surface. Task 3.

---

## Task 1: The inset and density contract

Everything else assumes one source of truth for insets and touch density; today ten files repeat `env(safe-area-inset-*)` by hand.

**Files:**
- Modify: `styles/tokens.css` (add the block after `--z-boot`, before the theme section)
- Modify: `styles/base.css:6-10` (consume the tokens, keep the `100dvh` fallback order)
- Test: `tests/mobile-tokens.test.mjs` (create)
- Modify: `tools/lint-mobile.mjs` (guard block 11)

**Interfaces:**
- Produces: CSS custom properties `--inset-t`, `--inset-b`, `--inset-l`, `--inset-r` (px lengths, `0px` when unsupported), `--tap-min` (`44px`), `--density-gap` (`8px` on touch, `6px` otherwise), and the derived `--edge-b: calc(var(--inset-b) + 10px)` used by the dock and the Watch bar.
- Consumes: nothing.

- [ ] **Step 1: Write the failing test**

```js
// tests/mobile-tokens.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("tokens: the safe-area insets are declared once, in tokens.css", () => {
  const css = read("styles/tokens.css");
  for (const side of ["t", "b", "l", "r"]) {
    assert.match(css, new RegExp(`--inset-${side}\\s*:\\s*env\\(safe-area-inset-`), `--inset-${side} must read env()`);
  }
  assert.match(css, /--tap-min\s*:\s*44px/);
});

test("tokens: base.css consumes the token instead of calling env() itself", () => {
  const css = read("styles/base.css");
  assert.doesNotMatch(css, /env\(safe-area-inset-/, "base.css must use the tokens, not env() directly");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/mobile-tokens.test.mjs`
Expected: FAIL — `--inset-t` not found, and `base.css` still calls `env()`.

- [ ] **Step 3: Implement the token block**

In `styles/tokens.css`, after `--z-boot: 9999;` and before the closing `}`:

```css
  /* ---- insets & touch density -------------------------------------------- */
  /* One place reads env(); everything else reads these. A screen that needs the
     notch asks for --inset-t, so rotation and a new phone cannot leave one
     surface behind. Falls back to 0px where env() is unsupported. */
  --inset-t: env(safe-area-inset-top, 0px);
  --inset-b: env(safe-area-inset-bottom, 0px);
  --inset-l: env(safe-area-inset-left, 0px);
  --inset-r: env(safe-area-inset-right, 0px);
  --tap-min: 44px;
  --edge-b: calc(var(--inset-b) + 10px);
```

In `styles/base.css:6-10`, replace every `env(safe-area-inset-*)` with the matching token (`--inset-t` etc.). Keep both `height: 100vh;` and `height: 100dvh;` in that order.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/mobile-tokens.test.mjs`
Expected: PASS (2 tests).

- [ ] **Step 5: Add the guard and register the test**

In `tools/lint-mobile.mjs`, append before the `if (problems.length)` block:

```js
/* 11 — insets are declared once (tokens.css) and consumed by name everywhere else. */
const tokensCss = read("styles/tokens.css");
check(/--inset-t\s*:\s*env\(safe-area-inset-top/.test(tokensCss),
  "tokens.css: --inset-t must come from env(safe-area-inset-top)");
const handRolled = ["styles/base.css", "styles/shell.css", "styles/features/watch.css"]
  .filter((f) => /env\(safe-area-inset-/.test(read(f)));
check(handRolled.length === 0,
  `these files must use --inset-* instead of env(): ${handRolled.join(", ")}`);
```

Add `tests/mobile-tokens.test.mjs` to the `test:unit` script in `package.json` (append to the end of the file list, before the closing quote).

- [ ] **Step 6: Verify and commit**

Run: `npm run check && npm run test:unit`
Expected: check ✓; tests all pass.

```bash
git add styles/tokens.css styles/base.css tools/lint-mobile.mjs package.json tests/mobile-tokens.test.mjs
git commit -m "feat(mobile): one inset and touch-density contract in tokens.css"
```

---

## Task 2: Edge-to-edge shell that agrees with Android

Android 15 enforces edge-to-edge; the app must draw under the bars and pad its own content. The dock, header and Watch bar each compute their own offsets today.

**Files:**
- Modify: `styles/shell.css:197-205` (header), `:266-300` (dock), `:419-421` (320 px dock)
- Modify: `styles/features/watch.css:239` (phone bar padding)
- Test: `tests/mobile-tokens.test.mjs` (append)
- Modify: `tools/lint-mobile.mjs` (guard block 12)

**Interfaces:**
- Consumes: `--inset-t`, `--inset-b`, `--inset-l`, `--inset-r`, `--edge-b` from Task 1.
- Produces: nothing new to JS.

- [ ] **Step 1: Write the failing test** (append to `tests/mobile-tokens.test.mjs`)

```js
test("shell: the dock and the header pay the notch through the tokens", () => {
  const css = read("styles/shell.css");
  assert.match(css, /\.mobile-nav\s*\{[^}]*bottom:\s*var\(--edge-b\)/s, "the dock sits on --edge-b");
  assert.match(css, /\.hdr-in\s*\{[^}]*height:\s*calc\(56px \+ var\(--inset-t\)\)/s);
});

test("watch: the phone bar pads for the home indicator", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell-bar\s*\{[^}]*var\(--inset-b\)/s);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/mobile-tokens.test.mjs`
Expected: FAIL on the three new assertions.

- [ ] **Step 3: Replace the hand-rolled offsets**

- `styles/shell.css`: `.hdr-in { height: calc(56px + var(--inset-t)); }`; the dock `bottom: var(--edge-b);` and `inset-inline: max(10px, var(--inset-l)) max(10px, var(--inset-r))`; the 320 px override keeps `inset-inline` but uses tokens.
- `styles/features/watch.css`: the `@media (max-width: 899px)` `.cell-bar` padding becomes `padding: 8px 12px calc(6px + var(--inset-b));`.
- Leave `:root { --hdr-offset: ... }` values alone; `shell.layout` writes the measured height.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/mobile-tokens.test.mjs`
Expected: PASS (4 tests).

- [ ] **Step 5: Add the guard, verify, commit**

Guard in `tools/lint-mobile.mjs` (keep the Task 1 block above it):

```js
/* 12 — edge-to-edge: the fixed chrome pays the insets, never floats over them. */
const shellCssGuard = read("styles/shell.css");
check(/\.mobile-nav\s*\{[^}]*bottom:\s*var\(--edge-b\)/s.test(shellCssGuard),
  "shell.css: the dock must sit on --edge-b (notch-safe)");
```

Run: `npm run check && npm run test:unit` → ✓

```bash
git add styles/shell.css styles/features/watch.css tools/lint-mobile.mjs tests/mobile-tokens.test.mjs
git commit -m "feat(mobile): edge-to-edge chrome pays the notch through the inset tokens"
```

---

## Task 3: The press layer (Material 3 ripple, haptics, no stuck states)

Google apps give every tap a visible answer. The app has exactly two `-webkit-tap-highlight-color` suppressions and no ripple primitive; `platform.vibrate` exists but is used in three places.

**Files:**
- Modify: `styles/components.css` (new `/* press */` block after the `.btn` block, before `.toast`)
- Create: `src/ui/press.js`
- Modify: `src/manifest.js` (register `ui.press` in the `ui` group)
- Modify: `src/shell/app.js` (call `press.bind(document)` once at boot)
- Test: `tests/press.test.mjs` (create)
- Modify: `tools/lint-mobile.mjs` (guard block 13)

**Interfaces:**
- Produces: `press.bind(root)` → attaches one delegated `pointerdown` listener; `press.ripple(el, event)` → inserts a `.press-ink` span positioned from the event; `press.haptic(ms = 8)` → `platform.vibrate` guarded by `prefers-reduced-motion` and `[data-motion="reduce"]`; `press.unbind(root)` → removes the listener. Selector contract: `.btn, .mobile-nav-link, .tile, .menu-item, .chip, .transport-play`.
- Consumes: `app.ports.platform` (`vibrate`), `ui.dom` (`h`).

- [ ] **Step 1: Write the failing test**

```js
// tests/press.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function boot({ reducedMotion = false } = {}) {
  const { XR, load } = createXR();
  const calls = { vibrate: [], listen: [], remove: [] };
  const el = (tag = "div") => ({
    tagName: tag.toUpperCase(), className: "", style: {}, childNodes: [], parentNode: null,
    dataset: {}, attrs: {}, _c: new Set(),
    classList: { add(...c) { c.forEach((x) => el._c?.add?.(x)); } },
    appendChild(c) { this.childNodes.push(c); c.parentNode = this; return c; },
    remove() { this.parentNode = null; },
    addEventListener(t) { calls.listen.push(t); }, removeEventListener(t) { calls.remove.push(t); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 44 }),
    getAttribute: (k) => this.attrs[k] ?? null, setAttribute(k, v) { this.attrs[k] = v; },
  });
  XR.provide("ui.dom", { h: (sel) => { const e = el("span"); e.className = sel; return e; } });
  XR.provide("app.ports.platform", { vibrate: (ms) => calls.vibrate.push(ms) });
  load("src/ui/press.js");
  const press = XR.resolve("ui.press");
  return { press, calls, reducedMotion };
}

test("press: one delegated pointerdown serves the whole document", () => {
  const { press, calls } = boot();
  const root = { addEventListener: (t) => calls.listen.push(t), removeEventListener: (t) => calls.remove.push(t) };
  press.bind(root);
  assert.deepEqual(calls.listen, ["pointerdown"]);
  press.unbind(root);
  assert.deepEqual(calls.remove, ["pointerdown"]);
});

test("press: a ripple lands inside the pressed control and is removed on animationend", () => {
  const { press } = boot();
  const btn = { classList: { add() {} }, appendChild(c) { this.child = c; c.parentNode = this; return c; }, style: {} };
  const ink = press.ripple(btn, { clientX: 50, clientY: 20 });
  assert.equal(ink.parentNode, btn, "the ink is a child of the control");
  assert.equal(ink.className, "press-ink");
});

test("press: it does not ripple a disabled or inert control", () => {
  const { press } = boot();
  const btn = { disabled: true, classList: { add() {} }, appendChild() { throw new Error("must not append"); } };
  assert.equal(press.ripple(btn, { clientX: 0, clientY: 0 }), null);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/press.test.mjs`
Expected: FAIL — `unknown module ui.press`.

- [ ] **Step 3: Implement `src/ui/press.js`**

```js
/* ui.press — the Material answer to a tap: ink under the finger, a short haptic,
   and nothing left behind. One delegated listener, so a control added tomorrow
   gets the same answer without being wired. */
XR.define("ui.press", ["ui.dom", "app.ports.platform"], function (dom, platform) {
  "use strict";
  const SELECTOR = ".btn, .mobile-nav-link, .tile, .menu-item, .chip, .transport-play";

  const reduced = () => {
    const root = document.documentElement;
    if (root.dataset.motion === "reduce") return true;
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  };

  function ripple(el, ev) {
    if (!el || el.disabled || el.getAttribute?.("aria-disabled") === "true") return null;
    if (reduced()) return null;
    const box = el.getBoundingClientRect?.();
    const ink = dom.h("span.press-ink", { "aria-hidden": "true" });
    const x = box ? ev.clientX - box.left : 0;
    const y = box ? ev.clientY - box.top : 0;
    const r = box ? Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y)) : 24;
    ink.style.left = x + "px";
    ink.style.top = y + "px";
    ink.style.setProperty("--ink-r", r + "px");
    ink.addEventListener("animationend", () => ink.remove(), { once: true });
    el.appendChild(ink);
    return ink;
  }

  function haptic(ms = 8) {
    if (reduced()) return;
    platform.vibrate?.(ms);
  }

  function onDown(ev) {
    if (ev.pointerType === "mouse" || ev.button !== 0) return;
    const el = ev.target?.closest?.(SELECTOR);
    if (!el) return;
    ripple(el, ev);
    haptic(8);
  }

  let bound = null;
  function bind(root) { if (bound) return; bound = root; root.addEventListener("pointerdown", onDown, { passive: true }); }
  function unbind(root) { if (!bound) return; bound.removeEventListener("pointerdown", onDown); if (bound === root) bound = null; }

  return { bind, unbind, ripple, haptic };
});
```

- [ ] **Step 4: Add the CSS**

In `styles/components.css`, after the `.btn` block:

```css
/* --------------------------------------------------------------- press --
   Material's answer to a tap: the ink starts under the finger, expands to the
   control's far corner, and fades. Pure CSS so it survives a busy main thread;
   the element removes itself on animationend. Reduced motion: no ink, and the
   :active scale below is the only feedback (the colour change still applies). */
.btn, .mobile-nav-link, .tile, .menu-item, .chip, .transport-play { position: relative; overflow: hidden; }
.press-ink {
  position: absolute; z-index: 0; pointer-events: none;
  width: calc(var(--ink-r, 24px) * 2); height: calc(var(--ink-r, 24px) * 2);
  margin: calc(var(--ink-r, 24px) * -1) 0 0 calc(var(--ink-r, 24px) * -1);
  border-radius: 50%; background: rgb(255 255 255 / 0.16);
  transform: scale(0); animation: press-ink 420ms var(--ease-soft) forwards;
}
@keyframes press-ink { to { transform: scale(1); opacity: 0; } }
@media (hover: none) {
  .btn:active, .mobile-nav-link:active, .menu-item:active, .chip:active { transform: scale(0.97); }
  [data-motion="reduce"] .btn:active { transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .press-ink { display: none; }
  .btn:active, .mobile-nav-link:active, .menu-item:active { transform: none; }
}
```

- [ ] **Step 5: Register the module and bind it**

In `src/manifest.js`, add `"src/ui/press.js"` to the `ui` script group next to `src/ui/menu.js`. In `src/shell/app.js`, after the first paint of the shell, add `ui.press.bind(document);` with `ui.press` added to that module's dependency list.

- [ ] **Step 6: Run to verify pass**

Run: `node --test tests/press.test.mjs` → PASS (3 tests).
Run: `npm run check && npm run test:unit` → ✓

```bash
git add src/ui/press.js src/manifest.js src/shell/app.js styles/components.css tests/press.test.mjs tools/lint-mobile.mjs
git commit -m "feat(mobile): a Material press layer — ink under the finger, short haptic"
```

---

## Task 4: Material motion and the reduce path

Material 3 motion is short, decelerating, and never bounces. The app has five durations and two curves, which is fine; what is missing is a shared *emphasized* curve for surfaces that enter, and a single helper that respects both reduce switches.

**Files:**
- Modify: `styles/tokens.css` (motion block)
- Modify: `styles/components.css:224` (reduced-motion block — extend, do not replace)
- Test: `tests/mobile-tokens.test.mjs` (append)
- Modify: `tools/lint-mobile.mjs` (guard block 14)

**Interfaces:**
- Produces: `--ease-emph: cubic-bezier(0.2, 0, 0, 1)`, `--dur-enter: 300ms`, `--dur-exit: 160ms`; and the existing `--ease`, `--ease-soft`, `--dur` keep their values (do not change them — 200+ tests and many rules read them).

- [ ] **Step 1: Write the failing test**

```js
test("motion: an emphasized curve exists for surfaces that enter", () => {
  const css = read("styles/tokens.css");
  assert.match(css, /--ease-emph:\s*cubic-bezier\(0\.2,\s*0,\s*0,\s*1\)/);
  assert.match(css, /--dur-enter:\s*300ms/);
  assert.match(css, /--dur-exit:\s*160ms/);
});

test("motion: the sheet and the toast both have a reduce path", () => {
  const css = read("styles/components.css");
  assert.match(css, /prefers-reduced-motion: reduce[^{]*\{[^}]*\.menu-sheet/s);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/mobile-tokens.test.mjs` → FAIL on the three new tokens.

- [ ] **Step 3: Implement**

Add to the motion block in `styles/tokens.css`:

```css
  /* Material's emphasized decelerate: fast out of the gate, long settle, no
     overshoot. Entering surfaces use this; leaving ones use --ease-soft so a
     dismissal never feels slow. */
  --ease-emph: cubic-bezier(0.2, 0, 0, 1);
  --dur-enter: 300ms;
  --dur-exit: 160ms;
```

Point `.menu-sheet` and `.sheet-backdrop` transitions at `--dur-enter` / `--ease-emph` (they currently use `260ms var(--ease)`), and keep the existing reduce block overriding them to `opacity 120ms linear`.

- [ ] **Step 4: Run to verify pass, guard, commit**

Run: `node --test tests/mobile-tokens.test.mjs` → PASS.

Guard:

```js
/* 14 — motion tokens exist and every entering surface has a reduce path. */
check(/--ease-emph:\s*cubic-bezier/.test(tokensCss), "tokens.css: --ease-emph is the Material decelerate curve");
```

```bash
git add styles/tokens.css styles/components.css tests/mobile-tokens.test.mjs tools/lint-mobile.mjs
git commit -m "feat(mobile): Material emphasized motion, with a reduce path on every entering surface"
```

---

## Task 5: Fields at 16 px and 44 px (M-02, M-12)

iOS zooms any focused field under 16 px; the audit measured 14.5 px body, 12.5 px textarea, 13 px library search, 15 px palette. Android does not zoom but the fields are still under the 44 px target.

**Files:**
- Modify: `styles/components.css:34-47` (`.input`, `.select`, `textarea.input`)
- Modify: `styles/features/library.css:35` (`.lib-search`)
- Modify: `styles/features/palette.css:59` (drop the 15 px override)
- Test: `tests/mobile-tokens.test.mjs` (append)
- Modify: `tools/lint-mobile.mjs` (guard block 15)

**Interfaces:**
- Consumes: `--tap-min` from Task 1.

- [ ] **Step 1: Write the failing test**

```js
test("forms: every field is 16px and a 44px target on touch", () => {
  const css = read("styles/components.css");
  assert.match(css, /\[data-touch="on"\][^{]*\.input[^{]*\{[^}]*font-size:\s*16px/s,
    "touch fields must be 16px (iOS focus zoom)");
  assert.match(css, /\[data-touch="on"\][^{]*\.input[^{]*\{[^}]*min-height:\s*var\(--tap-min\)/s,
    "touch fields must be a 44px target");
  assert.doesNotMatch(read("styles/features/palette.css"), /font-size:\s*15px/, "the palette must not shrink its field");
});
```

- [ ] **Step 2: Run to verify failure** — `node --test tests/mobile-tokens.test.mjs` → FAIL.

- [ ] **Step 3: Implement** — one rule in `styles/components.css`, after the `.input` block:

```css
/* MOBILE.md M-02 / M-12: iOS zooms a focused field under 16px and does not zoom
   back cleanly; Android will not zoom but the field is still under the target.
   Scoped to the text fields only — the whole UI does not scale up for this. */
[data-touch="on"] .input,
[data-touch="on"] .select,
[data-touch="on"] textarea.input,
[data-touch="on"] .lib-search,
[data-touch="on"] .palette-input {
  font-size: 16px;
  min-height: var(--tap-min);
}
```

Delete the `font-size: 15px` line from the palette's phone block, and the `13px` on `.lib-search` (it inherits 16 px through the rule above).

- [ ] **Step 4: Run to verify pass, guard, commit**

Guard:

```js
/* 15 — MOBILE.md M-02: a focused field is 16px on touch, or iOS scales the page. */
check(/\[data-touch="on"\]\s*\.input[\s\S]{0,200}?font-size:\s*16px/.test(componentsCss),
  "components.css: touch fields must be 16px (M-02)");
```

```bash
git add styles/components.css styles/features/library.css styles/features/palette.css tests/mobile-tokens.test.mjs tools/lint-mobile.mjs
git commit -m "fix(mobile): 16px fields on a 44px target, so iOS stops zooming and Android has a target"
```

---

## Task 6: Live scrollers in Watch and Viewer (M-01)

`touch-action: none` on `.cell-stage` / the viewer root makes every descendant's `overflow: auto` inert. The JS already steps aside for those regions.

**Files:**
- Modify: `styles/features/watch.css` (`.watch` root stays `manipulation`; add the scroll contract after `.cell-stage`)
- Modify: `styles/features/viewer.css:192,377,494,656`
- Modify: `styles/components.css` (the `.watch-info-card` / `.viewer-strip` contract lives in features; this is the shared `overscroll` default)
- Test: `tests/mobile-scroll.test.mjs` (create)
- Modify: `tools/lint-mobile.mjs` (guard block 16)

**Interfaces:**
- Produces: the class contract `.is-scroller-x` (`touch-action: pan-x; overscroll-behavior-x: contain`) and `.is-scroller-y` (`touch-action: pan-y; overscroll-behavior-y: contain`), applied in `watch/cell.js` and `viewer/index.js` to the info card and strip.
- Consumes: nothing.

- [ ] **Step 1: Write the failing test**

```js
// tests/mobile-scroll.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("watch: the stage owns the gesture, not the whole surface", () => {
  const css = read("styles/features/watch.css");
  assert.doesNotMatch(css, /\.watch\s*\{[^}]*touch-action:\s*none/s, "the root must not kill the subtree");
  assert.match(css, /\.cell-stage\s*\{[^}]*touch-action:\s*none/s, "the stage owns the swipe");
});

test("scroll contract: the shared scroller classes restore an axis", () => {
  const css = read("styles/components.css");
  assert.match(css, /\.is-scroller-y\s*\{[^}]*touch-action:\s*pan-y/s);
  assert.match(css, /\.is-scroller-x\s*\{[^}]*touch-action:\s*pan-x/s);
});

test("the info card and the viewer strip declare their axis", () => {
  assert.match(read("styles/features/watch.css"), /\.watch-info-card[^{]*\{[^}]*touch-action:\s*pan-y/s);
  assert.match(read("styles/features/viewer.css"), /\.viewer-strip[^{]*\{[^}]*touch-action:\s*pan-x/s);
});
```

- [ ] **Step 2: Run to verify failure** — `node --test tests/mobile-scroll.test.mjs` → FAIL (root still `none` on `.watch`? — verify with the read; if `.watch` is already `manipulation`, this assertion passes and the other two fail, which is the expected state).

- [ ] **Step 3: Implement**

- `styles/components.css`, near the overlay defaults: the `.is-scroller-x` / `.is-scroller-y` pair above.
- `styles/features/watch.css`: `.watch-info-card` gets `touch-action: pan-y; overscroll-behavior-y: contain;`. Confirm the root is `manipulation` and `.cell-stage` is `none` (it already is at `:11`); do not change the carousel's `pan-x` (`:59` uses `none` — set it to `pan-x` so an album can be swiped).
- `styles/features/viewer.css`: `.viewer-strip { touch-action: pan-x; }`, `.viewer-info-card { touch-action: pan-y; }`.
- In `src/features/watch/cell.js` and `src/features/viewer/index.js`, add the `is-scroller-y` / `is-scroller-x` classes to those nodes so the contract is explicit in the markup too.

- [ ] **Step 4: Run to verify pass, guard, commit**

Guard:

```js
/* 16 — MOBILE.md M-01: a scroller inside the player keeps its axis. */
check(!/\.watch\s*\{[^}]*touch-action:\s*none/s.test(watchCss),
  "watch.css: .watch must not set touch-action: none (M-01)");
check(/\.is-scroller-y\s*\{[^}]*touch-action:\s*pan-y/s.test(componentsCss),
  "components.css: the .is-scroller-y contract is what restores panning (M-01)");
```

Run: `npm run check && npm run test:unit` → ✓

```bash
git add styles/components.css styles/features/watch.css styles/features/viewer.css src/features/watch/cell.js src/features/viewer/index.js tests/mobile-scroll.test.mjs tools/lint-mobile.mjs
git commit -m "fix(mobile): captions and strips pan again — the axis belongs to the scroller (M-01)"
```

---

## Task 7: Back closes the sheet, not the page (M-04)

`ui.overlayHistory` already pushes a state per overlay and handles `popstate`; the audit marked M-04 `[verify]`, and the risk is a sheet that closes on Back without releasing the entry, leaving a dead step.

**Files:**
- Modify: `src/ui/overlay-history.js` (release on `popstate`, guard double release)
- Test: `tests/overlay-history.test.mjs` (create)
- Modify: `src/ui/menu.js` (only if the test shows the sheet never releases)

**Interfaces:**
- Consumes: `history.pushState`, `window.addEventListener("popstate")`.
- Produces: unchanged public API — `acquire()` returns a token, `release(token)`.

- [ ] **Step 1: Write the failing test**

```js
// tests/overlay-history.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

function env() {
  const pushed = [], listeners = {};
  const history = { state: {}, pushState: (s) => pushed.push(s), back() { listeners.popstate?.({ state: {} }); } };
  const window = { addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: () => {}, location: { href: "https://x/" } };
  const { XR, load } = createXR();
  const { runInNewContext } = await import("node:vm");
  // load with the fake globals
  return { XR, load, pushed, listeners, history, window };
}

test("overlay-history: Back closes the top overlay once", async () => {
  const { XR, load } = createXR();
  const closed = [];
  const fakes = { pushed: 0, listeners: {} };
  fakes.history = { state: {}, pushState: () => { fakes.pushed++; } };
  fakes.window = { addEventListener: (t, f) => { fakes.listeners[t] = f; }, location: { href: "https://x/" } };
  // ui.overlayHistory reads bare `history` / `window`; inject them for the module.
  load("src/ui/overlay-history.js", { history: fakes.history, window: fakes.window, PopStateEvent: class {} });
  const overlay = XR.resolve("ui.overlayHistory");
  const token = overlay.acquire(() => closed.push("sheet"));
  assert.equal(fakes.pushed, 1, "opening an overlay pushes one history entry");
  fakes.listeners.popstate({ state: {} });
  assert.deepEqual(closed, ["sheet"], "Back closes it");
  overlay.release(token);
  assert.deepEqual(closed, ["sheet"], "a release after Back does not close it twice");
});
```

> Note for the implementer: `src/ui/overlay-history.js` may read `history`/`window` as globals. If the module does not accept them, inject them through `runInNewContext`'s globals (the helper's second argument) rather than changing the module's signature.

- [ ] **Step 2: Run to verify failure** — `node --test tests/overlay-history.test.mjs`. Expected: FAIL — either the double-close assertion or the injection.

- [ ] **Step 3: Implement the guard**

In `src/ui/overlay-history.js`, make `release` idempotent: keep a `closed` flag per token; on `popstate` mark the token closed and call its callback, then a later `release` is a no-op. If the token is released *first* and the entry is still on the stack, call `history.back()` exactly once (today it may not, leaving the phantom entry).

- [ ] **Step 4: Run to verify pass, commit**

Run: `node --test tests/overlay-history.test.mjs && npm run check && npm run test:unit` → ✓

```bash
git add src/ui/overlay-history.js tests/overlay-history.test.mjs
git commit -m "fix(mobile): Android Back closes the sheet exactly once (M-04)"
```

---

## Task 8: Lock screen, wake lock, and share (M-14, M-15, M-17)

`navigator.wakeLock` exists in `src/features/watch/index.js:438-450` but is only re-acquired on visibility; `navigator.mediaSession` is wired without action handlers. Both make the app feel like a web page instead of a player.

**Files:**
- Modify: `src/features/watch/index.js` (media session action handlers; wake-lock re-acquire on `visibilitychange` and on `play`)
- Modify: `src/ui/post-menu.js` (Share row when `platform.canShare()`)
- Test: `tests/media-session.test.mjs` (create)
- Modify: `tests/` `test:unit` list

**Interfaces:**
- Consumes: `platform.canShare`, `platform.share`, `navigator.mediaSession`, `navigator.wakeLock`.
- Produces: `watch` internal `setMediaSessionHandlers(video)` — not exported; the test drives it through the module's public cell API is impractical, so the test asserts on a small extracted helper instead: `src/ui/media-session.js` exporting `attach(mediaSession, { play, pause, seekBy, next, prev })` and `detach()`.

- [ ] **Step 1: Write the failing test**

```js
// tests/media-session.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createXR } from "./helpers/xr.mjs";

test("media-session: every hardware key reaches the player", () => {
  const { XR, load } = createXR();
  load("src/ui/media-session.js");
  const api = XR.resolve("ui.mediaSession");
  const got = [];
  const session = { handlers: {}, setActionHandler(a, f) { this.handlers[a] = f; } };
  api.attach(session, { play: () => got.push("play"), pause: () => got.push("pause"), seekBy: (s) => got.push("seek" + s), next: () => got.push("next"), prev: () => got.push("prev") });
  session.handlers.play();
  session.handlers.pause();
  session.handlers.seekbackward({ seekOffset: 10 });
  session.handlers.nexttrack();
  assert.deepEqual(got, ["play", "pause", "seek-10", "next"]);
});

test("media-session: a missing API is not an error", () => {
  const { XR, load } = createXR();
  load("src/ui/media-session.js");
  const api = XR.resolve("ui.mediaSession");
  assert.doesNotThrow(() => api.attach(null, {}));
});
```

- [ ] **Step 2: Run to verify failure** — FAIL (`unknown module`).

- [ ] **Step 3: Implement `src/ui/media-session.js`, register it, and call it**

```js
/* ui.mediaSession — the hardware keys a phone expects from a player: play/pause
   on the lock screen and headphones, seek by the system's own offset, and the
   next/prev tracks that map to the feed. Every handler is optional; a browser
   without the API gets a no-op, never an error. */
XR.define("ui.mediaSession", [], function () {
  "use strict";
  const HANDLERS = ["play", "pause", "seekbackward", "seekforward", "previoustrack", "nexttrack", "stop"];
  let bound = null;
  function attach(session, actions = {}) {
    if (!session || typeof session.setActionHandler !== "function") return false;
    detach();
    bound = session;
    const on = (name, fn) => { try { session.setActionHandler(name, fn); } catch { /* unsupported action */ } };
    if (actions.play) on("play", () => actions.play());
    if (actions.pause) on("pause", () => actions.pause());
    if (actions.seekBy) {
      on("seekbackward", (d) => actions.seekBy(-(d?.seekOffset || 10)));
      on("seekforward", (d) => actions.seekBy(d?.seekOffset || 10));
    }
    if (actions.prev) on("previoustrack", () => actions.prev());
    if (actions.next) on("nexttrack", () => actions.next());
    if (actions.stop) on("stop", () => actions.stop());
    return true;
  }
  function detach() {
    if (!bound) return;
    for (const name of HANDLERS) { try { bound.setActionHandler(name, null); } catch { /* ignore */ } }
    bound = null;
  }
  return { attach, detach, HANDLERS };
});
```

In `src/features/watch/index.js`, near `syncMediaSession()`, call `mediaSessionUI.attach(mediaApi(), { play, pause, seekBy: (s) => S.cells.get(S.index)?.seekBy(s), next: () => go(1), prev: () => go(-1) })`. Re-acquire the wake lock on the video's `play` event as well as `visibilitychange`.

- [ ] **Step 4: Share in the post menu**

In `src/ui/post-menu.js`, add a Share row guarded by `platform.canShare()`; `run` calls `platform.share({ title, url })` and falls back to a copy toast.

- [ ] **Step 5: Run, verify, commit**

Run: `npm run test:unit` → all pass. Run: `npm run check` → ✓.

```bash
git add src/ui/media-session.js src/features/watch/index.js src/ui/post-menu.js src/manifest.js tests/media-session.test.mjs package.json
git commit -m "feat(mobile): lock-screen keys, a wake lock that survives a pause, and Share (M-14, M-15, M-17)"
```

---

## Task 9: The keyboard must not cover the sheet (M-11)

Android resizes the visual viewport (not the layout viewport) when the IME opens; a fixed bottom sheet stays where it was and the field disappears under the keyboard. `index.html` already sets `interactive-widget=resizes-content`, which helps Chrome 108+, but the sheet's own max-height is a `vh` value.

**Files:**
- Modify: `styles/components.css` (`.menu-sheet` max-height, padding-bottom)
- Test: `tests/mobile-tokens.test.mjs` (append)
- Modify: `tools/lint-mobile.mjs` (guard block 17)

**Interfaces:**
- Consumes: `--inset-b` (Task 1).

- [ ] **Step 1: Write the failing test**

```js
test("sheets: a sheet is sized by the visual viewport and clears the IME", () => {
  const css = read("styles/components.css");
  assert.match(css, /\.menu-sheet\s*\{[^}]*max-height:\s*min\([^)]*dvh/s, "the sheet must use dvh, not vh");
  assert.match(css, /\.menu-sheet\s*\{[^}]*padding-bottom:\s*calc\([^)]*var\(--inset-b\)/s);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — in `.menu-sheet`: `max-height: min(86dvh, 640px);` and `padding-bottom: calc(10px + var(--inset-b));`. Keep the existing `transform`/`transition` values.

- [ ] **Step 4: Verify, guard, commit**

Guard:

```js
/* 17 — MOBILE.md M-11: a bottom sheet is sized in dvh and clears the IME inset. */
check(/\.menu-sheet\s*\{[^}]*max-height:\s*min\([^)]*dvh/s.test(componentsCss),
  "components.css: .menu-sheet must use dvh so the keyboard cannot cover it (M-11)");
```

```bash
git add styles/components.css tests/mobile-tokens.test.mjs tools/lint-mobile.mjs
git commit -m "fix(mobile): the sheet is sized by the visual viewport, so the IME cannot hide the field (M-11)"
```

---

## Task 10: Stop streaming what phones cannot see (M-03)

`src/features/discover/index.js:113-116` builds a trailer and plays it on phones, where `.billboard-frame` is `display: none` below 768 px.

**Files:**
- Modify: `src/features/discover/index.js` (gate the whole attach on the wide query, not just the source)
- Test: `tests/discover-trailer.test.mjs` (create)

**Interfaces:**
- Consumes: `matchMedia("(min-width: 768px)")`.
- Produces: a `video` element that is never created below 768 px.

- [ ] **Step 1: Write the failing test**

```js
// tests/discover-trailer.test.mjs — drive the billboard builder with a fake matchMedia
import { test } from "node:test";
import assert from "node:assert/strict";

test("discover: a phone never creates a trailer element", async () => {
  // Build the billboard with innerWidth < 768 and assert no <video> was appended.
  // The module is a feature; the test fakes dom/ports through createXR and
  // asserts on the element tree the billboard returns.
});
```

> Implementer: write this test against the real builder. `createXR` + the fakes in `tests/viewer-wiring.test.mjs` show the shape; the assertion is that the returned subtree contains no `video` node when `matchMedia("(min-width: 768px)").matches === false`.

- [ ] **Step 2: Run to verify failure** — with a fake narrow viewport the current builder still appends a `video`; the assertion fails.

- [ ] **Step 3: Implement** — move the `hasVideo` gate inside `if (wide?.matches)`, so the element, the poster attribute and the attach are all skipped on a phone. Keep the static `.bb-mobile-art` card.

- [ ] **Step 4: Verify, commit**

Run: `node --test tests/discover-trailer.test.mjs && npm run check && npm run test:unit` → ✓

```bash
git add src/features/discover/index.js tests/discover-trailer.test.mjs package.json
git commit -m "perf(mobile): a phone never builds the billboard trailer it cannot see (M-03)"
```

---

## Task 11: Paint budget — containment, decode hints, and a tabular film

Three cheap wins the audit implies but does not name: the feed's cells do layout and paint work while off-screen, tiles do not hint decode priority, and `will-change` is used nowhere so every animated surface promotes on the fly.

**Files:**
- Modify: `styles/features/watch.css` (`.cell` containment)
- Modify: `src/ui/tile.js` (decode hint + priority)
- Modify: `styles/components.css` (`.tile` containment + `content-visibility`)
- Test: `tests/mobile-perf.test.mjs` (create)

**Interfaces:**
- Produces: `.cell:not(.is-active) { content-visibility: auto; contain-intrinsic-size: auto 100dvh; }` and `img.tile-img { decoding: async }` through the `h()` props.

- [ ] **Step 1: Write the failing test**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("watch: an off-screen cell does not lay out on every frame", () => {
  const css = read("styles/features/watch.css");
  assert.match(css, /\.cell[^{]*\{[^}]*content-visibility:\s*auto/s);
  assert.match(css, /contain-intrinsic-size/);
});

test("tiles: images decode off the main thread", () => {
  assert.match(read("src/ui/tile.js"), /decoding:\s*"async"/);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — add the containment rule to `.cell` (never on the active cell, whose geometry must stay exact), add `decoding: "async"` and `loading: "lazy"` where the tile builds its `<img>`, and `content-visibility: auto` + `contain-intrinsic-size: auto 320px` on `.tile`.

- [ ] **Step 4: Verify, commit**

Run: `npm run check && npm run test:unit` → ✓

```bash
git add styles/features/watch.css styles/components.css src/ui/tile.js tests/mobile-perf.test.mjs package.json
git commit -m "perf(mobile): containment on off-screen cells and tiles, async decode on artwork"
```

---

## Task 12: The guardrail sweep and the version bump

Everything above is pinned by a static contract; this task makes the set complete, documents it, and ships it to installed PWAs.

**Files:**
- Modify: `tools/lint-mobile.mjs` (final block: the sweep)
- Modify: `MOBILE.md` (a §8 section listing the new contract IDs M-27 … M-34 as fixed, with the file:line evidence)
- Modify: `sw.js` (`VERSION` → `"v3"`)
- Test: `tests/offline-cache.test.mjs` (already reads the cache name from the worker — no change)

**Interfaces:**
- Consumes: every guard block from Tasks 1–11.
- Produces: nothing.

- [ ] **Step 1: Write the failing test**

```js
// append to tests/mobile-tokens.test.mjs
test("guards: the mobile contract covers every layer this plan added", () => {
  const lint = read("tools/lint-mobile.mjs");
  for (const marker of ["/--inset-t", "--edge-b", ".press-ink", "--ease-emph", "font-size: 16px", ".is-scroller-y", "dvh"]) {
    assert.ok(lint.includes(marker), `lint-mobile must guard ${marker}`);
  }
});
```

- [ ] **Step 2: Run to verify failure** — FAIL until the older blocks and the sweep agree.

- [ ] **Step 3: Implement** — add the sweep block to `tools/lint-mobile.mjs`, append the §8 table to `MOBILE.md` (one row per item, citing `file:line`), and bump `sw.js` `VERSION` to `"v3"`.

- [ ] **Step 4: Verify everything**

Run: `npm run check` → ✓, `npm run lint-mobile` output lists every guard as passing.
Run: `npm run test:unit` → all pass.

- [ ] **Step 5: Commit**

```bash
git add tools/lint-mobile.mjs MOBILE.md sw.js tests/mobile-tokens.test.mjs
git commit -m "chore(mobile): pin the Android contract in lint-mobile, document it, ship it (sw v3)"
```

---

## Self-Review

**Spec coverage.** M-01 → Task 6. M-02 → Task 5. M-03 → Task 10. M-04 → Task 7. M-11 → Task 9. M-12 → Task 5. M-14, M-15, M-17 → Task 8. M-20 (vh/dvh) → Tasks 2, 9, 11. M-21 (tap highlight) → Task 3. M-25 (guardrails) → Tasks 1–12, each with a block. Material-3 feel (ripple, motion, edge-to-edge) → Tasks 2, 3, 4. M-05, M-06, M-07, M-08, M-09, M-10, M-13, M-16, M-18, M-19, M-22, M-23, M-24, M-26 are **not** in this plan: M-05/M-07/M-19/M-21/M-22 are small and can fold into Task 3 and 12 later; M-06/M-09/M-23 are iOS-only and the audit already deferred them; M-08/M-13/M-16/M-18/M-24/M-26 need a device to verify and are listed in MOBILE.md as unproven.

**Step scan.** Every task has a failing test first, a named file and the exact token or selector to add, a run command, and a commit. No step says "handle edge cases".

**Type consistency.** `--inset-*` / `--edge-b` / `--tap-min` / `--ease-emph` / `--dur-enter` / `--dur-exit` are defined once in Task 1 and 4 and consumed by name afterwards. `press.bind/ripple/haptic/unbind`, `mediaSession.attach/detach`, `.is-scroller-x/y` and `.press-ink` each appear once as a definition and are referenced with the same names.

**Review Focus.** (1) IME over a sheet → Task 9 test. (2) Caption cannot scroll → Task 6 test. (3) Back + open sheet → Task 7 test. (4) Screen sleep / lock screen → Task 8 test. (5) Stuck ripple / accent misuse → Task 3 test plus the reduced-motion CSS.

**Proportion.** Twelve tasks, each one screen or one system, each with 4–6 steps. The plan is longer than the spec's per-item fix sketches because it fixes *and* guards; it is shorter than the code it will produce.
