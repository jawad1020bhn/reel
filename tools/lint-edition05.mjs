#!/usr/bin/env node
/* tools/lint-edition05.mjs — Edition 05 paint + identity law (README §5).
   Zero dependencies. Optional argv[2] = root to lint (used by tests with a
   seeded fixture dir; defaults to the repo root).
   Fails on: v3 remnants (crimson hexes, Bebas), backdrop-filter (other than the
   lean-mode `none` kill-switch), blur outside thumbnail privacy treatment,
   transition: all, animating width/height/top/left/letter-spacing/background,
   infinite animation outside loading indicators, will-change outside
   active/drag/zoom surfaces, raw hex colours outside tokens.css (mask-image
   alpha stops and var() fallbacks excepted), raw signal rgb outside tokens,
   and functional font-size < 12px. Exit 1 with file:line findings. */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.argv[2] || join(import.meta.dirname, "..");
const read = (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : null);
const problems = [];
const fail = (where, line, msg) => problems.push(`${where}:${line} ${msg}`);
const lines = (text) => text.split("\n");

function cssFiles() {
  const out = [];
  const walk = (dir, rel) => {
    if (!existsSync(join(ROOT, rel))) return;
    for (const name of readdirSync(join(ROOT, rel))) {
      const p = `${rel}/${name}`;
      if (name.endsWith(".css")) out.push(p);
    }
  };
  walk(ROOT, "styles");
  walk(ROOT, "styles/features");
  return out.filter((f) => f !== "styles/tokens.css");
}

/* 1 — identity remnants */
const CRIMSON = /#e01b33|#e50914|rgb\(\s*224\s+27\s+51/i;
for (const f of [...cssFiles(), "styles/tokens.css", "index.html", "sw.js", "manifest.webmanifest"]) {
  const text = read(f); if (!text) continue;
  lines(text).forEach((l, i) => {
    if (CRIMSON.test(l.replace(/\/\*.*?\*\//g, "")) && !/deleted|remnant|v3/i.test(l)) fail(f, i + 1, "v3 crimson remnant");
    if (/bebas/i.test(l) && !/deleted|remnant|no Bebas|Bebas gone/i.test(l)) fail(f, i + 1, "Bebas remnant (Edition 05 ships Geist + Geist Mono only)");
  });
}
if (existsSync(join(ROOT, "styles/editorial.css"))) fail("styles/editorial.css", 1, "editorial.css must be deleted — Discover layout lives in features/discover.css");
for (const f of ["src/shell/theme.ts", "src/kernel/loader.ts", "src/infrastructure/media/offline.ts", "src/features/insights/index.ts"]) {
  const text = read(f); if (!text) continue;
  lines(text).forEach((l, i) => { if (CRIMSON.test(l) || /bebas/i.test(l)) fail(f, i + 1, "v3 remnant in TS source"); });
}
const tokens = read("styles/tokens.css");
if (tokens && !tokens.includes("--signal: #c8f542")) fail("styles/tokens.css", 1, "--signal: #c8f542 missing (Edition 05 palette)");

/* 2 — paint rules over shipped CSS */
const ANIMATED_PROPS = /\b(width|height|top|left|letter-spacing|background-position|min-width|max-width|min-height|max-height)\b(?![-\w])|(?<![-\w])background(?![-\w])\s/;

for (const f of cssFiles()) {
  const rawText = read(f); if (!rawText) continue;
  const text = rawText.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  let selector = "";
  lines(text).forEach(( raw, i) => {
    const line = raw.replace(/\/\*.*?\*\//g, "");
    const brace = line.indexOf("{");
    if (brace !== -1 && !line.trimStart().startsWith("@")) selector = line.slice(0, brace).trim();
    const at = (msg) => fail(f, i + 1, msg);

    if (/backdrop-filter\s*:/.test(line) && !/backdrop-filter\s*:\s*none/.test(line))
      at("backdrop-filter is banned outside the lean-mode kill-switch (never over video/scroll)");

    if (/blur\(/.test(line) && !/data-blur|tile-blur|\.blurred/.test(line) && !/data-blur|tile-blur|\.blurred/.test(selector))
      at("filter: blur() outside thumbnail privacy treatment");

    if (/transition\s*:\s*all\b/.test(line)) at("transition: all is banned");
    const tr = line.match(/transition\s*:\s*([^;]+);/);
    if (tr && ANIMATED_PROPS.test(tr[1].replace(/background-color/g, "").replace(/border-color/g, "")))
      at(`transition animates a layout property (${tr[1].trim().slice(0, 60)}) — transform/opacity only`);

    if (/animation\s*:[^;]*\binfinite\b/.test(line) && !/spinner|splash-bar|splash-slide|sk-sweep/.test(line) && !/spinner|splash-bar/.test(selector))
      at("infinite animation outside loading indicators");

    if (/will-change\s*:\s*(?!auto)/.test(line) && !/is-active|is-dragging|is-zoomed|dragging|leaving/.test(selector))
      at(`will-change outside active/drag surfaces (selector: ${selector.slice(0, 60)})`);

    const size = line.match(/font-size\s*:\s*([\d.]+)px/) || line.match(/(?:^|[{\s;])font\s*:\s*(?:[a-z]+\s+)?([\d.]+)px/);
    if (size && parseFloat(size[1]) < 12) at(`functional font-size ${size[1]}px < 12px floor`);

    /* raw hex outside tokens (mask alpha + var() fallbacks excepted) */
    if (!/mask-image/.test(line)) {
      const stripped = line.replace(/var\([^)]*\)/g, "");
      const hex = stripped.match(/#[0-9a-fA-F]{3,8}\b/g);
      if (hex) at(`raw hex colour outside tokens.css: ${hex.join(" ")}`);
      if (/rgb\(\s*200\s+245\s+66/.test(stripped)) at("raw --signal rgb outside tokens.css");
    }
    void at;
  });
}

/* 3 — Edition 06 Phase 1: token hygiene (aliases deleted, colours tokenised,
   two-elevation shadows, no duplicate selectors in one context). */
const ALIASES = ["--accent", "--accent-strong", "--accent-text", "--accent-soft", "--accent-glow", "--on-accent", "--amber", "--teal", "--glass", "--glass-strong", "--bg-2", "--bg-3", "--bg-4", "--screen", "--card", "--surface", "--footer", "--line-strong", "--shadow-3", "--shadow-card", "--dur-slow"];
const aliasRe = new RegExp(ALIASES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + "", "g");
const tokText = read("styles/tokens.css") || "";
lines(tokText).forEach((l, i) => {
  for (const name of ALIASES) {
    if (new RegExp("(?:^|[;{])\\s*" + name.replace(/-/g, "\\-") + "\\s*:").test(l)) fail("styles/tokens.css", i + 1, `legacy alias token ${name} is deleted — use the canonical token`);
  }
});
void aliasRe;

for (const f of cssFiles()) {
  const rawText = read(f); if (!rawText) continue;
  const text = rawText.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  lines(text).forEach((raw, i) => {
    const line = raw;
    for (const name of ALIASES) {
      if (new RegExp("var\\(\\s*" + name.replace(/-/g, "\\-") + "(?![-\\w])").test(line))
        fail(f, i + 1, `legacy alias ${name} used — migrate to the canonical token`);
    }
    if (/\brgb\(\s*[\d]/.test(line) && !/mask-image/.test(line))
      fail(f, i + 1, "raw rgb() outside tokens.css — use color-mix(in srgb, var(--token) N%, transparent)");
    if (/filter\s*:[^;]*drop-shadow/.test(line)) fail(f, i + 1, "drop-shadow filter banned (no filters over media; scrims carry legibility)");
    if (/text-shadow\s*:/.test(line)) fail(f, i + 1, "text-shadow banned — scrims carry text legibility");
    const bs = line.match(/box-shadow\s*:\s*([^;]+);?/);
    if (bs) {
      const v = bs[1].trim();
      const ok = v === "none" || /^var\(--shadow-[12]\)\s*(,.*)?$/.test(v) || /\binset\b/.test(v.split(",")[0]);
      if (!ok) fail(f, i + 1, `box-shadow outside the two-elevation system: ${v.slice(0, 50)}`);
    }
  });
  /* Edition 06 phase 2: no mount animations on recycled rail/masonry items, and no
     content-visibility on .tile (masonry windows the DOM itself; an intrinsic-size
     placeholder on a tile is a wrong height that pops when the tile renders). */
  if (/\.rail-item\s*\{[^}]*animation\s*:/.test(text) || /\.masonry-item[^}]*\{[^}]*animation\s*:/.test(text)) {
    fail(f, 1, "mount animation on rail/masonry items (recycled tiles must not animate in)");
  }
  const tileRule = text.match(/\.tile\s*\{([^}]*)\}/);
  if (tileRule && /content-visibility\s*:/.test(tileRule[1])) {
    fail(f, 1, ".tile carries content-visibility (wrong intrinsic height in masonry/rails)");
  }
  /* duplicate selectors in the same context (media nesting aware) */
  const seen = new Map();
  const stack = [];
  let pos = 0;
  const lineAt = (idx) => text.slice(0, idx).split("\n").length;
  for (const m of text.matchAll(/([^{};]+)\{|\}/g)) {
    if (m[0] === "}") { stack.pop(); continue; }
    const sel = m[1].split(/[};]/).pop().trim().replace(/\s+/g, " ");
    if (sel.startsWith("@")) { stack.push(sel); continue; }
    if (stack.some((c) => c.startsWith("@keyframes"))) { stack.push(sel); continue; }
    const ctx = stack.filter((c) => c.startsWith("@")).join(" ");
    const key = ctx + " :: " + sel;
    if (seen.has(key)) fail(f, lineAt(m.index), `duplicate selector "${sel.slice(0, 50)}" in same context (first at line ${seen.get(key)}) — merge the rules`);
    else seen.set(key, lineAt(m.index));
    stack.push(sel);
  }
  void pos;
}

if (problems.length) {
  console.error(`lint-edition05: ${problems.length} problem(s)`);
  for (const p of problems.slice(0, 60)) console.error("  ✗ " + p);
  process.exit(1);
}
console.log("lint-edition05: Obsidian Pulse paint law passes (no crimson/Bebas/aliases, no banned paint/animation/shadows)");
