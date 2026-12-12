#!/usr/bin/env node
/* tools/ts-equivalence.mjs — prove a translated module did not change behaviour.

   A token-stream diff against the previous .js (what the first translated module used)
   only works while the file is small enough to diff by eye. This is the same idea,
   generalised: load the OLD .js and the NEW .js into two separate VM contexts, call
   every exported function with the same generated inputs, and compare the results.

   It cannot prove equivalence — it samples. But it catches the class of mistake that
   translation actually produces: a rewritten algorithm, a dropped default, a changed
   regex, an off-by-one in a threshold. That is exactly how parseDate broke.

     node tools/ts-equivalence.mjs src/core/util/index.js [--old /tmp/old.js]

   The old file has to come from git (`git show <base>:path`) because ts:build overwrites
   the shipped .js in place. Pass it with --old. */
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { createHash } from "node:crypto";

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const oldIndex = args.indexOf("--old");
if (!target) {
  console.error("usage: node tools/ts-equivalence.mjs <module.js> --old <previous.js>");
  process.exit(2);
}

/* A dep that is not part of the comparison: any property access returns a function that
   reports an empty shape, so a module that only touches it cannot crash the run. */
function stub(name) {
  /* Callable AND indexable: `events.bus.tap` needs the same object to be both. */
  const fn = () => stub(name);
  return new Proxy(fn, {
    get(target, key) {
      if (key === "kind") return "stub";
      if (key === "__name") return name;
      if (key === Symbol.toPrimitive) return () => `stub:${name}`;
      if (key in target) return target[key];
      return stub(`${name}.${String(key)}`);
    },
    apply() { return stub(name); },
  });
}

function loadInVm(source) {
  const modules = new Map();
  /* A clock that only moves when the module asks for it: Date.now() and `new Date()` both
     return the same pinned instant, so a function that defaults `now = new Date()` is
     comparable. Real Date parsing/arithmetic still works. */
  const PINNED = 1765_000_000_000;
  class PinnedDate extends Date {
    constructor(...args) { if (args.length === 0) super(PINNED); else super(...args); }
    static now() { return PINNED; }
  }
  const ctx = createContext({
    window: {}, globalThis: {}, console, setTimeout, clearTimeout, Date: PinnedDate, Math, JSON,
    Number, String, Array, Object, Set, Map, RegExp, Intl, Promise,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (h) => clearTimeout(h),
    performance: { now: () => 0 },
    /* Modules that subscribe at load (the browser-facing ones) need a window they can hang
       listeners on. The listeners never fire here; they only have to be attachable. */
    addEventListener() {}, removeEventListener() {},
    history: { state: null, pushState() {}, back() {} },
    location: { href: "", hash: "", protocol: "https:" },
    navigator: { userAgent: "harness", onLine: true },
    document: { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { add() {}, remove() {}, contains: () => false } } },
  });
  ctx.window = ctx;
  /* A factory runs at module definition time when the module subscribes on load (the
     diagnostics event tap does), so deps are resolved through the same registry. A dep
     this harness does not load gets a silent stub rather than throwing at import. */
  ctx.XR = {
    define(name, deps, factory) { modules.set(name, { deps, factory }); },
    bind() {},
    resolve(name) {
      if (modules.has(name)) return load(name);
      return stub(name);
    },
  };
  const load = (name) => {
    const m = modules.get(name);
    if (m.api) return m.api;
    m.api = m.factory(...m.deps.map((d) => ctx.XR.resolve(d)));
    return m.api;
  };
  runInContext(source, ctx, { filename: "module.js" });
  const out = {};
  for (const name of modules.keys()) out[name] = load(name);
  return out;
}

/* Deterministic pseudo-random so both sides get byte-identical inputs. */
const rnd = (() => { let a = 12345; return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }; })();

/* A spread of inputs aimed at the shapes these modules actually take. */
const SAMPLES = [
  undefined, null, 0, 1, -1, 1e12, 1e13, 1.5, NaN, Infinity, "", " ", "hello",
  "0", "1234567890", "1234567890123", "2025-01-05T10:00:00Z", "Sun Oct 19 10:50:47 +0000 2025",
  "2025-01-05", "3m", "90s", "1h30m", "2:15", "junk", "#tag", "a #tag and #Two",
  "  padded  ", "https://t.co/abc", "line\nbreak", "émoji 🎬", "ÜPPER", "a-b_c", true, false,
];

function run(fn, samples) {
  const results = [];
  for (const a of samples) {
    for (const b of samples.slice(0, 6)) {
      let value, error = null;
      try { value = fn(a, b); }
      /* a promise that rejects (normalizeAsync on bad input) is compared by its message */
      catch (e) { error = String(e && e.message); }
      if (value && typeof value.then === "function") {
        value.then(null, (e) => { /* swallow: the result itself cannot be compared sync */ });
        value = "[promise]";
      }
      /* `kind` is the REAL type and, for strings, the length. Recorded here because
         `value` below is already a repr (a number's repr is its digits, so comparing
         .length downstream would compare digit counts). */
      results.push({ a: repr(a), b: repr(b), value: repr(value), error, kind: typeof value === "string" ? `string:${value.length}` : typeof value });
    }
  }
  return results;
}

function repr(v) {
  if (typeof v === "function") return "[function]";
  if (v instanceof Map) return "[map " + [...v.entries()].map(([k, x]) => repr(k) + "=" + repr(x)).join(",") + "]";
  if (v instanceof Set) return "[set " + [...v].map(repr).join(",") + "]";
  if (v && typeof v === "object") { try { return JSON.stringify(v); } catch { return "[object]"; } }
  if (typeof v === "number" && Number.isNaN(v)) return "NaN";
  if (typeof v === "string") return JSON.stringify(v);
  return String(v);
}

const oldFile = oldIndex > -1 ? args[oldIndex + 1] : null;
if (!oldFile) {
  console.error("ts-equivalence: --old <previous.js> is required (git show <base>:<path>)");
  process.exit(2);
}

const oldMods = loadInVm(readFileSync(oldFile, "utf8"));
const newMods = loadInVm(readFileSync(target, "utf8"));

let mismatches = 0, calls = 0;
for (const name of Object.keys(oldMods)) {
  const a = oldMods[name], b = newMods[name];
  if (!b) { console.error(`  module ${name}: MISSING in the new build`); mismatches++; continue; }
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (ka.join() !== kb.join()) {
    console.error(`  ${name}: exports changed\n    old: ${ka.join(", ")}\n    new: ${kb.join(", ")}`);
    mismatches++;
  }
  for (const key of ka) {
    const fa = a[key], fb = b[key];
    if (typeof fa !== "function") {
      if (repr(fa) !== repr(fb)) { console.error(`  ${name}.${key}: value ${repr(fa)} -> ${repr(fb)}`); mismatches++; }
      continue;
    }
    if (typeof fb !== "function") { console.error(`  ${name}.${key}: no longer a function`); mismatches++; continue; }
    const ra = run(fa, SAMPLES), rb = run(fb, SAMPLES);
    /* Functions that read the clock or Math.random cannot be compared by value. Pin both
       and compare the SHAPE instead, so a changed algorithm still shows up. */
    if (key === "uid" || /= Date\.now\(\)|Math\.random\(\)/.test(String(fa))) {
      const shapeOk = ra.every((r, i) => r.kind === rb[i].kind);
      if (!shapeOk) { console.error(`  ${name}.${key}: output shape changed`); mismatches++; }
      continue;
    }
    calls += ra.length;
    for (let i = 0; i < ra.length; i++) {
      if (ra[i].value !== rb[i].value || ra[i].error !== rb[i].error) {
        console.error(`  ${name}.${key}(${ra[i].a}, ${ra[i].b}):\n    old: ${ra[i].value}${ra[i].error ? " threw " + ra[i].error : ""}\n    new: ${rb[i].value}${rb[i].error ? " threw " + rb[i].error : ""}`);
        mismatches++;
        if (mismatches > 15) { console.error("  ...stopping at 15"); process.exit(1); }
        break;
      }
    }
  }
}

const digest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
console.log(`ts-equivalence: ${target} [${digest(target)}] vs ${oldFile} [${digest(oldFile)}] — ${calls} calls compared`);
if (mismatches) { console.error(`ts-equivalence: ${mismatches} MISMATCH(ES)`); process.exit(1); }
console.log("ts-equivalence: identical behaviour on every sampled input");
