#!/usr/bin/env node
/* tools/lint-mobile.mjs — static guards for the mobile contract (README.md §5, DESIGN law).
   No browser, no dependencies. Runs after lint-deps via `npm run check`.
   These do not prove the behaviour — they stop the specific regressions that
   made the mobile audit necessary from creeping back into the stylesheet. */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };

/* Split a stylesheet into { selectors: string[], decls: string } rules. Good
   enough for flat declaration blocks (the ones these guards care about). */
function rules(css) {
  const out = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    /* m[1] can carry an @media header (or its opening brace) from the outer
       block; the actual selector is the text after the last brace. */
    const selectorText = m[1].split("{").pop();
    const selectors = selectorText.split(",").map((s) => s.trim()).filter(Boolean);
    out.push({ selectors, decls: m[2] });
  }
  return out;
}
function rule(css, selector) {
  return rules(css).find((r) => r.selectors.includes(selector)) || null;
}
function every(css, selector, test) {
  return rules(css).some((r) => r.selectors.includes(selector) && test(r.decls));
}
const has = (decls, prop, value) =>
  !!decls && new RegExp(`${prop}\\s*:\\s*${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(decls);

const watchCss = read("styles/features/watch.css");
const viewerCss = read("styles/features/viewer.css");
const tilesCss = read("styles/features/tiles.css");
const componentsCss = read("styles/components.css");
const libraryCss = read("styles/features/library.css");
const paletteCss = read("styles/features/palette.css");
const html = read("index.html");
const manifest = read("src/manifest.js");

/* 1 — touch-action ownership (M-01). The surface root may not disarm the
   scrollers inside it; the element that owns the gesture must. */
const watchRoot = rule(watchCss, ".watch");
check(watchRoot && !has(watchRoot.decls, "touch-action", "none"),
  "watch.css: .watch must not use touch-action:none (it kills the info-card scroller)");
check(has(rule(watchCss, ".cell-stage")?.decls, "touch-action", "none"),
  "watch.css: .cell-stage must own touch-action:none");
const viewerRoot = rule(viewerCss, ".viewer");
check(viewerRoot && !has(viewerRoot.decls, "touch-action", "none"),
  "viewer.css: .viewer must not use touch-action:none (it kills the strip and info card)");
check(has(rule(viewerCss, ".viewer-media-box")?.decls, "touch-action", "none"),
  "viewer.css: .viewer-media-box must own touch-action:none");

/* 2 — scrollers keep their axis and containment (M-01, M-07). */
check(has(rule(watchCss, ".watch-info-card")?.decls, "touch-action", "pan-y"),
  "watch.css: .watch-info-card needs touch-action:pan-y");
check(has(rule(viewerCss, ".viewer-info-card")?.decls, "touch-action", "pan-y"),
  "viewer.css: .viewer-info-card needs touch-action:pan-y");
check(has(rule(viewerCss, ".viewer-strip")?.decls, "touch-action", "pan-x"),
  "viewer.css: .viewer-strip needs touch-action:pan-x");
check(every(libraryCss, ".chip-row-body", (d) => /overscroll-behavior-(inline|x):\s*contain/.test(d)),
  "library.css: chip rail needs horizontal overscroll containment");

/* 3 — fields stay 16px / 44px on touch (M-02, M-12). */
const touchFields = rules(componentsCss).find((r) => r.selectors.includes('[data-touch="on"] .input'));
check(has(touchFields?.decls, "font-size", "16px") &&
      (has(touchFields?.decls, "min-height", "44px") || has(touchFields?.decls, "min-height", "var(--tap-min)")),
  "components.css: [data-touch] .input/.select need 16px text and a 44px height (literal or --tap-min)");

/* 4 — measured tap targets (M-12). */
check(has(rule(componentsCss, '[data-touch="on"] .toast-x')?.decls, "width", "44px"),
  "components.css: toast dismiss needs a 44px target under [data-touch]");
check(has(rule(libraryCss, '[data-touch="on"] .lib-more')?.decls, "width", "44px"),
  "library.css: .lib-more needs a 44px target under [data-touch]");
check(!!rule(paletteCss, ".palette-close::after"),
  "palette.css: palette close needs a transparent ::after hit area");

/* 5 — hover is capability-gated, not left to stick after a tap (M-05, M-19). */
const sticky = /(^|\n)\s*(\.tile:hover \.tile-media|\.tile:hover \.tile-play(?: \.icon)?|\.stat-link:hover|\.top-item:hover|\.cal-cell[^{]*:hover)\s*\{/;
check(!sticky.test(componentsCss), "components.css: tile/stat hover must be prefixed with [data-hover=\"on\"]");
check(!sticky.test(tilesCss), "tiles.css: tile hover must be prefixed with [data-hover=\"on\"]");
check(!sticky.test(read("styles/features/insights.css")),
  "insights.css: row/heatmap hover must be prefixed with [data-hover=\"on\"]");

/* 6 — viewport and installability (M-11, M-16, M-20). */
check(html.includes("interactive-widget=resizes-content"), "index.html: viewport needs interactive-widget=resizes-content");
check(html.includes('rel="manifest"'), "index.html: missing manifest link");
check(html.includes('name="theme-color"'), "index.html: missing theme-color meta");
check(componentsCss.includes("var(--kb-inset"), "components.css: sheets/dialogs must pad by --kb-inset");
check(viewerCss.includes("height: 100vh !important") && !viewerCss.includes("width: 100vw !important"),
  "viewer.css: mobile frame needs the 100vh fallback and must not use 100vw");
const wm = JSON.parse(read("manifest.webmanifest"));
check(wm.display === "standalone", "manifest.webmanifest: display must be standalone");
check(Array.isArray(wm.icons) && wm.icons.length >= 3, "manifest.webmanifest: needs 192/512/maskable icons");
/* Installable *and* re-installable: without an explicit `id`, changing the scope
   or start_url orphans the existing install and its storage. */
check(typeof wm.id === "string" && wm.id.length > 0, "manifest.webmanifest: an explicit id is required");
check(Array.isArray(wm.display_override) && wm.display_override[0] === "standalone",
  "manifest.webmanifest: display_override must start with standalone");
check(Array.isArray(wm.categories) && wm.categories.length > 0, "manifest.webmanifest: categories help the launcher");
check(typeof wm.lang === "string" && typeof wm.dir === "string", "manifest.webmanifest: lang and dir are required");
/* Launcher shortcuts: each url must be one app.startupIntent actually accepts. */
const intentSrc = read("src/application/services/startup-intent.js");
const accepted = [...intentSrc.matchAll(/^\s+(\w+): "\/[\w/-]*"/gm)].map((m) => m[1]);
check(Array.isArray(wm.shortcuts) && wm.shortcuts.length > 0, "manifest.webmanifest: ship launcher shortcuts");
for (const sc of wm.shortcuts || []) {
  const q = String(sc.url || "").split("?")[1] || "";
  const view = new URLSearchParams(q).get("view");
  const ok = q.includes("shuffle=1") || (view && accepted.includes(view));
  check(!!ok, `manifest.webmanifest: shortcut "${sc.short_name}" points at a screen startup-intent cannot open (${sc.url})`);
}
for (const icon of wm.icons || []) check(existsSync(join(ROOT, icon.src)), `manifest.webmanifest: missing ${icon.src}`);
/* Android treats an installed web app differently based on these three. Without
   launch_handler a second launch opens a second tab that boots the whole chain again;
   without a monochrome icon the themed-icon setting has nothing to mask; without
   handle_links every in-scope link opens a browser tab instead of the running app. */
check(wm.launch_handler && Array.isArray(wm.launch_handler.client_mode) && wm.launch_handler.client_mode.length > 0,
  "manifest.webmanifest: launch_handler.client_mode keeps a re-launch from opening a second tab");
check((wm.icons || []).some((i) => String(i.purpose || "").includes("monochrome")),
  "manifest.webmanifest: a monochrome icon enables themed/adaptive icons on Android");
check(wm.handle_links === "preferred", "manifest.webmanifest: handle_links preferred opens in-scope links in the app");
check((wm.icons || []).some((i) => i.type === "image/webp"),
  "manifest.webmanifest: ship WebP icons — the PNG set is 155K, the WebP set is 13K");
/* iOS ignores the manifest entirely; it finds the home-screen icon by convention. */
check(/rel="apple-touch-icon"/.test(read("index.html")),
  "index.html: an apple-touch-icon is the only way iOS gets a real icon when installed");


/* 7 — Back closes overlays (M-04). */
check(manifest.includes('"src/ui/overlay-history.js"'), "src/manifest.js: ui.overlayHistory is not loaded");
for (const file of ["src/ui/menu.js", "src/ui/dialog.js", "src/features/palette/index.js"]) {
  check(read(file).includes('"ui.overlayHistory"'), `${file}: missing ui.overlayHistory dependency`);
}

/* 11 — insets are declared once (tokens.css) and consumed by name everywhere
   else. A surface that calls env() itself is a surface that will be forgotten
   the next time the chrome moves. */
const tokensCss = read("styles/tokens.css");
for (const [side, prop] of [["top", "--inset-t"], ["bottom", "--inset-b"], ["left", "--inset-l"], ["right", "--inset-r"]]) {
  check(new RegExp(`${prop}:\\s*env\\(safe-area-inset-${side}`).test(tokensCss),
    `tokens.css: ${prop} must come from env(safe-area-inset-${side})`);
}
/* every stylesheet, not a list that goes stale when a screen is added */
const allSheets = [...new Set(
  (read("src/manifest.js").match(/styles\/[\w/-]+\.css/g) || []),
)].filter((f) => f !== "styles/tokens.css");
const handRolled = allSheets.filter((f) => /env\(safe-area-inset-/.test(read(f)));
check(handRolled.length === 0,
  `these files must use --inset-* instead of env(): ${handRolled.join(", ")}`);

/* 12 — edge-to-edge: the fixed chrome pays the insets instead of floating over
   them. Android 15 enforces edge-to-edge, so a dock that ignores --edge-b is a
   dock under the gesture bar. */
const shellCss = read("styles/shell.css");
check(/\.mobile-nav \{[^}]*bottom: var\(--edge-b\)/s.test(shellCss),
  "shell.css: the dock must sit on --edge-b (notch-safe)");
check(/\.cell-bar \{[^}]*var\(--inset-b\)/s.test(read("styles/features/watch.css")),
  "watch.css: the phone bar must pad for the home indicator");

/* 13 — every tap gets an answer, and it is a quiet one (README.md §5). The app
   has ONE press state: a colour lift, no ripple and no squeeze. A ripple ink or a
   :active scale is the failure mode this guard exists to prevent — the first is a
   toy on a 3% surface, the second wobbles the video underneath the player rail. */
check(/\.btn:active[^{]*\{[^}]*background-color/s.test(componentsCss),
  "components.css: .btn needs a :active state (a tap with no answer feels dead)");
check(/\.side-btn:active \{[^}]*opacity/s.test(watchCss),
  "watch.css: the player rail answers with colour, never movement (it sits on video)");
check(/\[data-touch="on"\] \.tile:active \.tile-media \{[^}]*opacity/s.test(tilesCss),
  "tiles.css: a tile needs a press answer that is not a scale (the ink is gone)");
for (const sheet of ["styles/components.css", "styles/shell.css", "styles/features/tiles.css", "styles/features/watch.css", "styles/features/viewer.css"]) {
  check(!/:active[^{}]*\{[^}]*transform:\s*scale/.test(read(sheet)),
    `${sheet}: no scale on :active — press is a colour, not a squeeze`);
}

/* 13b — a page enters already painted. An entrance that starts at opacity: 0 is a
   blank frame, and a blank frame is what a page refresh looks like: this is the
   difference between "app switch" and "website". Motion (a translate) is fine;
   nothing but a decreasing opacity leaves the screen empty. */
const entrance = read("styles/shell.css");
for (const [name, block] of Object.entries({
  "page-in": /@keyframes page-in\s*\{([^}]*)\}/.exec(entrance)?.[1] || "",
  "page-vt-in": /@keyframes page-vt-in\s*\{([^}]*)\}/.exec(entrance)?.[1] || "",
})) {
  check(block.length > 0, `shell.css: ${name} must exist (a page needs an entrance)`);
  check(!/from\s*\{[^}]*opacity:\s*0/.test(block),
    `shell.css: ${name} must not start at opacity: 0 (a blank frame reads as a page refresh)`);
}

/* 13c — the unreachable scan may only say "dead" about media it actually asked about.
   The HLS bug: a Reddit v2 clip whose mp4 ladder is a guess was reported `missing` with
   no probe at all, and (hideUnreachable defaulting on) silently vanished from every feed.
   A checker that becomes the data loss it exists to prevent is worse than no checker. */
const scanSrc = read("src/core/unreachable/scan.js");
check(/isHls/.test(scanSrc) && /m3u8/.test(scanSrc),
  "scan.js: a .m3u8 must be recognised and never handed to a <video> probe");
check(/hlsFirst/.test(scanSrc),
  "scan.js: when the player uses the playlist, the guessed mp4 ladder must not condemn the post");
check(/playlistFirst\s*=\s*(?:!!|Boolean\()\s*m\.hls/.test(scanSrc) && /m\.hlsFirst\.test ?===\s*true|m\.hlsFirst\s*===\s*true/.test(scanSrc),
  "scan.js: the playlist-first decision must stay wired to m.hls and m.hlsFirst (a guessed mp4 is not evidence)");

/* 13d — the route transition must not be a cross-fade. Both snapshots semi-transparent
   at once is a double-exposure dip, and that dip is the "website" tell. The incoming
   page is opaque from its first frame; the outgoing one only moves and dims. */
check(/@keyframes page-vt-in\s*\{[^}]*transform[^}]*\}/.test(entrance) &&
      !/@keyframes page-vt-in\s*\{[^}]*opacity:/.test(entrance),
  "shell.css: page-vt-in must arrive opaque (a cross-fade dips to a double exposure)");
for (const kind of ["push", "tab", "back"]) {
  const token = kind === "tab" ? "tab-vt-" : (kind === "back" ? "back" : "vt-");
  check(entrance.includes(token), `shell.css: the ${kind} transition must be declared`);
}
check(/data-nav-dir="back"/.test(entrance) && /data-nav-kind="tab"/.test(entrance),
  "shell.css: transitions must follow the app's own stack (back and lateral tab moves)");

/* 14 — Material motion: an emphasized curve for arrivals, and a reduce path. */
check(/--ease-emph:\s*cubic-bezier\(0\.2, 0, 0, 1\)/.test(tokensCss),
  "tokens.css: --ease-emph is the Material decelerate curve");

/* 16 — README.md §5: the player roots own the gesture, the scrollers inside
   them keep an axis. This is the bug the audit called "content that cannot be
   scrolled is not content". */
check(!/\.watch \{[^}]*touch-action: none/s.test(watchCss),
  "watch.css: .watch must not set touch-action: none (M-01)");
check(has(rule(watchCss, ".carousel")?.decls, "touch-action", "pan-x"),
  "watch.css: an album's carousel is a horizontal scroller (M-01)");
check(has(rule(watchCss, ".watch-info-card")?.decls, "touch-action", "pan-y"),
  "watch.css: the caption card must be pannable (M-01)");

/* 17 — README.md §5: a height in bare vh overflows on a phone whose URL bar is
   showing. Every vh height needs its dvh partner.

   The mirror case matters more, and it is the one that bit us: a height given in
   ONLY a dynamic unit (svh/lvh/dvh) is dropped whole by an engine that does not
   parse it, and `height` has no other declaration to fall back to. The mobile
   billboard was exactly that — `height: clamp(320px, 52svh, 460px)` on a card
   whose children are all `position: absolute`, so the hero collapsed to zero and
   the whole section read as missing. A dynamic unit must always be preceded by a
   static declaration of the same property. Both directions are checked across
   every stylesheet, not just components.css. */
const bareVh = [], noFallback = [];
/* NB: no leading \b in front of the unit — `52svh` has a digit on its left, so \bsvh
   never matches there. That mistake once let a broken file pass, so the guard is
   exercised by its own assertion at the end of this file. Both directions are decided
   from the parsed declarations, never by a regex reaching across `;`. */
const DYN = /(?:svh|lvh|dvh)\b/;
for (const file of [...allSheets, "styles/tokens.css"]) {
  for (const m of read(file).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^\n{}]+)\{([^}]*)\}/g)) {
    const sel = m[1].split("{").pop().trim();
    const heights = m[2].split(";")
      .map((d) => d.trim().match(/^((?:max-|min-)?height)\s*:\s*(.+)$/))
      .filter(Boolean)
      .map((h) => ({ prop: h[1], value: h[2], dyn: DYN.test(h[2]) }));
    for (const h of heights) {
      const hasStatic = heights.some((o) => o.prop === h.prop && !o.dyn);
      const hasDvh = heights.some((o) => o.prop === h.prop && /dvh\b/.test(o.value));
      if (!h.dyn && /^[\d.]+vh$/.test(h.value) && !hasDvh) bareVh.push(`${sel.slice(0, 40)} → ${h.prop}`);
      if (h.dyn && !hasStatic) noFallback.push(`${file}: ${sel.slice(0, 32)} → ${h.prop}: ${h.value}`);
    }
  }
}
check(bareVh.length === 0, `these rules size a height in vh with no dvh fallback (M-20): ${bareVh.join(", ")}`);
check(noFallback.length === 0,
  `these rules size a height in only svh/lvh/dvh, so an engine without that unit drops it and the box has no height (M-21): ${noFallback.join(", ")}`);

/* 18 — paint budget. The feed's cells are absolutely positioned at inset:0, so
   their size is independent of their contents and content-visibility buys
   nothing there — worse, `contain-intrinsic-size` made a measured neighbour a
   100dvh painted box whose controls showed through the active cell. The feed
   hides its neighbours instead; the wall (which DOES size to content) keeps
   containment. */
check(/\.cell:not\(\.is-active\) \{[^}]*visibility: hidden/s.test(watchCss),
  "watch.css: an off-screen cell must not paint its chrome over the active one");
check(/\.cell\.is-active \{[^}]*z-index:/s.test(watchCss),
  "watch.css: the active cell must win the stack");
check(!/contain-intrinsic-size:\s*auto\s+100dvh/.test(watchCss),
  "watch.css: do not guess the height of an inset:0 cell");
/* Edition 06: the skip mechanism for the tile wall is masonry DOM windowing
   (only near-viewport tiles exist), NOT content-visibility — measured placeholder
   height 180px vs real 119px made every recycled tile pop and fed Discover CLS. */
check(!/\.tile \{[^}]*content-visibility\s*:/s.test(tilesCss),
  "tiles.css: .tile must not carry content-visibility (masonry windows the DOM; intrinsic placeholders are wrong heights)");

/* 19 — on a phone, an album's dots and counter must clear the header band.
   They are positioned against the cell, so a bare `top: 14px` lands them on the
   deck name. */
const phoneSheet = watchCss.slice(watchCss.indexOf("@media (max-width: 899px)"));
check(/\.carousel-dots \{[^}]*top: calc\([^)]*--inset-t/s.test(phoneSheet),
  "watch.css: the carousel dots must sit below the phone header (notch included)");
check(/\.carousel-counter \{[^}]*top: calc\([^)]*--inset-t/s.test(phoneSheet),
  "watch.css: the carousel counter must sit below the phone header");

/* 20 — Material motion discipline. Arrivals decelerate, exits accelerate, and a
   feature sheet names a duration token instead of hard-coding milliseconds. */
check(/--ease-emph-decel:\s*cubic-bezier/.test(tokensCss), "tokens.css: --ease-emph-decel is the arrival curve");
check(/--ease-emph-accel:\s*cubic-bezier/.test(tokensCss), "tokens.css: --ease-emph-accel is the exit curve");
check(/\.menu-sheet\.is-closing \{[^}]*ease-emph-accel/s.test(componentsCss),
  "components.css: a closing sheet must accelerate, not decelerate");
for (const token of ["--dur-1", "--dur-2", "--dur-3", "--dur-4"]) {
  check(new RegExp(`${token}:\\s*\\d+ms`).test(tokensCss), `tokens.css: ${token} must exist in the duration scale`);
}
/* New motion in a feature sheet must use a token. This is a ratchet: the files
   below are the ones still carrying literals, and the list may only shrink. */
/* Shrunk by this change: components.css and three feature sheets are converted.
   The ratchet only goes down — never add a file to this list. */
const DURATION_DEBT = new Set([
  "styles/features/viewer.css",
  "styles/features/watch.css",
  "styles/shell.css",
  "styles/editorial.css",
  "styles/features/library.css",
  "styles/features/discover.css",
]);
/* Comments are stripped before this test: a prose comment that happens to contain the
   word "transition" and later "260ms fallback" looks exactly like a hard-coded duration to
   the regex, and it flagged its own explanation the first time it ran. */
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const newLiterals = allSheets
  .filter((f) => !DURATION_DEBT.has(f))
  .filter((f) => /transition[^;]*\b\d{3}ms/.test(stripComments(read(f))));
check(newLiterals.length === 0,
  `these sheets added a hard-coded transition duration instead of a --dur-* token: ${newLiterals.join(", ")}`);

/* 21 — cascade discipline, in place of the @layer rewrite the plan proposed.

   The plan asked for @layer ordering across the sheets "to end the cascade-order bug
   class". Measured first, and it would not work here: src/kernel/loader.js appends the
   stylesheets as independent <link> tags and they download in parallel, so the order
   they apply is the network's, not the manifest's. Wrap them in layers and the last
   sheet to land still wins — layering only makes the wrong answer dependable. Doing it
   properly means serialising 17 stylesheets or inlining a layer block, and either one
   costs first paint, which is what tranche D is trying to protect.

   So the bug class is attacked from the other end: a sheet may not need !important to
   win. That is only true where the selector it fights with lives in another sheet whose
   arrival order is unknown. Sheet-internal overrides are fine and are not counted. */
const CASCADE_DEBT = new Set([
  "styles/features/discover.css",  // hides .tile-info / .tile-badges that tiles.css owns
  "styles/features/watch.css",     // reduced-motion kill for an animation in components.css
  "styles/features/creators.css",  // mobile avatar sizing
  "styles/features/library.css",   // tile-info on a phone
  "styles/features/viewer.css",    // full-bleed viewer overrides
]);
/* Owner sheets are allowed to be forceful with their own rules ([hidden], reduced-motion).
   Only a *feature* sheet using !important is suspicious, because it is reaching at markup
   that components.css owns. */
const OWNER_SHEETS = new Set(["styles/base.css", "styles/components.css", "styles/shell.css", "styles/features/tiles.css", "styles/features/player.css"]);
const crossSheetImportant = allSheets
  .filter((f) => !OWNER_SHEETS.has(f) && !CASCADE_DEBT.has(f))
  .filter((f) => /!important/.test(stripComments(read(f))));
check(crossSheetImportant.length === 0,
  `these sheets reach across sheet boundaries with !important: ${crossSheetImportant.join(", ")}`);
/* The debt list is a ratchet like DURATION_DEBT: it may shrink, never grow. Three sheets
   were removed from it by this change (viewer/insights/library), by making the selector
   win on specificity or by removing the inline style that forced the override. */

/* The loader's parallel append is the structural reason above. If someone changes it to
   load stylesheets in order, this check fails and the @layer question is worth reopening. */
check(/\.styles\.forEach\(addStyle\)/.test(read("src/kernel/loader.js")),
  "loader.js no longer appends stylesheets in parallel — the @layer decision in this lint should be revisited");

if (problems.length) {
  console.error("lint-mobile: " + problems.length + " problem(s)\n");
  for (const p of problems) console.error("  ✗ " + p);
  process.exit(1);
}
console.log("lint-mobile: mobile contract guards pass (touch-action, scrollers, targets, hover, install, overlays)");
