#!/usr/bin/env node
/* tools/ts-build.mjs — compile the translated TypeScript back into the classic scripts
   index.html loads.

   The app has no build step at runtime and must keep working from a double-clicked
   file:// (README §1). TypeScript is the *source*; the .js next to it is what ships.
   So this tool does the one thing tsc will not do on its own for classic scripts:
   strips the CommonJS preamble tsc emits for a file with no imports, and verifies the
   result still defines the same XR module.

     node tools/ts-build.mjs            # write the .js
     node tools/ts-build.mjs --check    # fail if any .js is stale (used by npm run check)

   Every emitted file must contain exactly one XR.define/bind and no module syntax —
   that is the contract that keeps them loadable in order by loader.js. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, ".ts-out");
const CHECK = process.argv.includes("--check");

/* tsc --outDir writes into a temp dir here, then this script moves the files into place,
   so a half-finished compile can never leave a broken .js in the shipped tree. */
function compile() {
  execFileSync(process.execPath, [join(ROOT, "node_modules/typescript/bin/tsc"), "-p", join(ROOT, "tsconfig.json"), "--outDir", OUT], { stdio: "pipe", cwd: ROOT });
}

/* tsc emits, for a file with no imports/exports:
     "use strict";
     Object.defineProperty(exports, "__esModule", { value: true });
     ...the user's actual code...
   Neither line belongs in a classic script: `exports` is not defined on window and
   would throw on a file:// load. Strip exactly those two leading lines. */
function toClassicScript(js) {
  /* tsc puts a file's leading docblock ABOVE the emitted preamble, so "line 0" is not a
     reliable anchor: the header can come first, and a file with no XR.define at all (the
     kernel, the loader) has no anchor below it either. So strip the PREAMBLE — the leading
     run of comments, blanks and boilerplate — and stop at the first real statement. A
     `"use strict"` further down belongs to an IIFE and must stay.
     Block comments are tracked as state, not guessed per line: a docblock's inner lines
     need not start with `*` (they are prose). */
  const lines = js.split("\n");
  let inPreamble = true;
  let inBlock = false;
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    const boilerplate = t === '"use strict";' || t.startsWith("Object.defineProperty(exports");
    if (inPreamble && !inBlock && boilerplate) continue;
    if (inPreamble && (inBlock || t === "" || t.startsWith("/*") || t.startsWith("//"))) {
      if (!inBlock && t.startsWith("/*") && !t.includes("*/")) inBlock = true;
      else if (inBlock && t.includes("*/")) inBlock = false;
      out.push(line);
      continue;
    }
    inPreamble = false;
    out.push(line);
  }
  return out.join("\n");
}

/* tsc indents with 4 spaces; the repository is written in 2. Halving the leading indent
   of every line is purely cosmetic in JS (it is not inside a template literal, because
   tsc escapes those) and it keeps the generated file the same size as the hand-written
   one it replaced — which matters, because the eager budget is enforced by bytes. */
function reindent(code) {
  const out = code.split("\n").map((line) => {
    const m = /^( +)/.exec(line);
    if (!m || m[1].length % 4 !== 0) return line;
    return " ".repeat(m[1].length / 2) + line.slice(m[1].length);
  });
  /* tsc also expands one-line bodies (`if (x) return 0;` -> two lines). Rejoining those
     costs nothing in a shipped file and puts every line back the way it was written. */
  const joined = [];
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    const merged = next === undefined ? null : rejoin(out[i], next);
    if (merged !== null) { joined.push(merged); i += 1; } else joined.push(out[i]);
  }
  /* tsc keeps blank lines inside a block but drops the one after the closing `}` of a
     function, which is where this repo puts them (between every helper). Restore exactly
     that: a blank line before a comment that starts a new 2-space top-level section. */
  const spaced = [];
  for (let i = 0; i < joined.length; i++) {
    const line = joined[i];
    const prev = spaced[spaced.length - 1];
    if (/^  \/\* -+ /.test(line) && prev !== undefined && prev !== "" && prev.trim() !== "") spaced.push("");
    spaced.push(line);
  }
  return spaced.join("\n");
}

/* `if (cond)` / `for (...)` / `while (...)` followed by a lone indented statement that is
   the whole body. Safe because the continuation has no braces of its own. */
function rejoin(head, body) {
  const h = /^(\s*)(if|for|while|else)\s*(?:\(.*\))?\s*$/.exec(head);
  if (!h) return null;
  const b = /^(\s+)(.+)$/.exec(body);
  if (!b) return null;
  if (b[1].length <= h[1].length) return null;
  if (/[{}]\s*$/.test(body) || /^[{}]/.test(b[2])) return null;
  return `${head} ${b[2]}`;
}

function verify(rel, code) {
  /* Two of the shipped scripts are not XR modules: the kernel *creates* XR, and the loader
     runs before any of it exists. They declare themselves with a leading `ts-classic`
     marker and are checked for the module syntax they must not contain instead. */
  const classic = /^\s*ts-classic\b/.test(code) || /\*\s*ts-classic\b/.test(code);
  const defines = (code.match(/XR\.(define|bind)\(/g) || []).length;
  if (!classic && defines === 0) throw new Error(`${rel}: no XR.define/bind — it would never register`);
  /* Anchor to statement position. A prose comment ("…large exports. onProgress(…)") is not
     module syntax, and a guard that fires on English is a guard people turn off. */
  if (/^\s*(?:const|let|var|function|class)?\s*[\w$.]*\s*=\s*require\(/m.test(code)
      || /^\s*module\.exports\b/m.test(code)
      || /^\s*exports\./m.test(code)
      || /^\s*Object\.defineProperty\(exports\b/m.test(code)) {
    throw new Error(`${rel}: module syntax leaked into a classic script`);
  }
  if (/^\s*(import|export)\s/m.test(code)) {
    throw new Error(`${rel}: import/export left in — loader.js loads these as classic scripts`);
  }
}

function walk(dir) {
  const out = [];
  for (const entry of readFileSync ? [] : []) void entry;
  return out;
}

compile();

const files = execFileSync("find", [OUT, "-name", "*.js", "-type", "f"], { encoding: "utf8" })
  .split("\n").filter(Boolean);

let stale = 0;
for (const tmp of files) {
  const rel = relative(OUT, tmp);
  if (!rel.startsWith("src/")) continue;
  const target = join(ROOT, rel);
  if (!existsSync(target)) throw new Error(`${rel}: no .js to overwrite — is this a new module? add it to src/manifest.js`);
  const classic = reindent(toClassicScript(readFileSync(tmp, "utf8")));
  verify(rel, classic);
  const current = readFileSync(target, "utf8");
  /* The generated .js keeps the original's comments and shape; compare after normalising
     the indentation tsc chose (4 spaces) so a formatting-only diff is not "stale". */
  if (normalise(current) !== normalise(classic)) {
    stale += 1;
    if (CHECK) {
      console.error(`  stale: ${rel}`);
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, classic);
      console.log(`  wrote: ${rel}`);
    }
  }
}

function normalise(code) {
  return code.split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n+$/, "");
}

if (CHECK && stale) {
  console.error(`ts-build: ${stale} translated .js file(s) are stale — run npm run ts:build`);
  process.exit(1);
}
console.log(CHECK ? `ts-build: all ${files.filter((f) => relative(OUT, f).startsWith("src/")).length} translated files are current`
                  : `ts-build: ${files.length} file(s) compiled, ${stale} rewritten`);
