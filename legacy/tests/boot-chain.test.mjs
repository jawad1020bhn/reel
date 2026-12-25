/* Does the eager chain still parse as one unit?

   Every other test exercises a module or two. Nothing checks the thing that actually
   breaks a deploy: one file in `scripts` with a syntax error, a dependency the kernel
   cannot resolve, or a feature that was moved to lazyFeatures but is still being defined
   at boot (which would make the lazy move pointless while looking correct).

   Boot itself needs a DOM, so this stops at "every module defines and resolves" — which
   is where a broken manifest shows up. Resolution is the strong check here: it walks
   every declared dependency, so a renamed or misnamed module fails loudly. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext, Script } from "node:vm";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

function loadChain() {
  const sandbox = { window: {} };
  runInNewContext(read("src/manifest.js"), sandbox);
  const M = sandbox.window.XREELS_MANIFEST;

  const modules = new Map();
  const instances = new Map();
  const XR = {
    define(name, deps, factory) { modules.set(name, { deps, factory }); },
    bind() {}, provide() {},
    has: (n) => modules.has(n),
    names: (p = "") => [...modules.keys()].filter((n) => n.startsWith(p)).sort(),
    resolve(name) {
      if (instances.has(name)) return instances.get(name);
      const m = modules.get(name);
      if (!m) throw new Error(`module "${name}" is not defined`);
      const api = m.factory(...m.deps.map((d) => XR.resolve(d)));
      instances.set(name, api === undefined ? {} : api);
      return instances.get(name);
    },
    resolveAll: (p) => XR.names(p).map((n) => XR.resolve(n)),
  };

  /* Boot-time modules construct DOM lazily, not at definition time, but a few touch
     window/navigator while initialising their factory. A permissive stand-in keeps this
     test about the manifest instead of about faking a browser. */
  const fake = () => new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive || k === "toString" ? () => "" : k === "then" ? undefined : fake()),
    apply: () => fake(), construct: () => fake(),
  });
  const globals = {
    XR, console, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout,
    navigator: { userAgent: "node", onLine: true, serviceWorker: null, storage: null },
    location: { href: "http://localhost/", search: "", pathname: "/", hash: "", protocol: "http:" },
    performance: { now: () => Date.now(), mark() {}, getEntriesByType: () => [], timeOrigin: 0 },
    document: fake(), window: Object.assign(sandbox.window, { addEventListener() {}, removeEventListener() {} }),
    CustomEvent: class {}, MessageChannel: class { constructor() { this.port1 = {}; this.port2 = {}; } },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    screen: { width: 390, height: 844 }, devicePixelRatio: 3, innerWidth: 390, innerHeight: 844,
    history: { replaceState() {} },
  };
  /* Concrete ports live in src/infrastructure and are wired by src/boot.js; define the
     abstract names so factories that resolve one at define time do not fail here. */
  for (const p of ["storage", "platform", "offlineCache", "installApp", "dataSources", "mediaPrefetch", "playerEngine", "router", "mediaResolver", "badge"]) {
    modules.set(`app.ports.${p}`, { deps: [], factory: () => fake() });
  }
  return { M, XR, modules, globals };
}

const { M, XR, modules, globals } = loadChain();
const failures = [];
for (const file of M.scripts) {
  try {
    /* boot.js starts the application on load, so it is compiled here rather than run —
       the question this test asks about it is "does it parse", and running it would need a
       real DOM. Everything else defines modules and is safe to execute. */
    if (file === "src/boot.js") new Script(read(file), { filename: file });
    else runInNewContext(read(file), globals);
  } catch (err) { failures.push(`${file}: ${err.message}`); }
}

test("boot chain: every eager script defines its modules without throwing", () => {
  assert.equal(failures.join("\n"), "", `these files failed to load:\n${failures.join("\n")}`);
});

test("boot chain: every module in the chain resolves with its declared dependencies", () => {
  const broken = [];
  const skip = new Set(["src/boot.js"]);   // boot.js runs the app; it is loaded, not resolved
  for (const name of XR.names()) {
    try { XR.resolve(name); } catch (err) { broken.push(`${name}: ${err.message}`); }
  }
  assert.equal(broken.join("\n"), "", `unresolvable modules (a rename or a missing manifest entry):\n${broken.join("\n")}`);
});

test("boot chain: no lazy feature is defined at boot", () => {
  /* If a feature is in lazyFeatures AND in scripts, the lazy entry never fires and the
     eager copy is parsed on every first paint — the move silently does nothing. */
  const lazyIds = (M.lazyFeatures || []).map((f) => f.id);
  const definedAtBoot = lazyIds.filter((id) => modules.has(`features.${id}`));
  assert.equal(definedAtBoot.join(", "), "", "these features are declared lazy but still loaded eagerly");
});

test("boot chain: the kernel is first and boot.js is last", () => {
  assert.match(M.scripts[2], /src\/kernel\/kernel\.js/, "the kernel must be defined before anything uses XR");
  assert.match(M.scripts[M.scripts.length - 1], /src\/boot\.js/, "boot.js must run last");
});

test("boot chain: lazy feature scripts are not in the eager chain", () => {
  const eager = new Set(M.scripts);
  const shared = [];
  for (const f of M.lazyFeatures || []) for (const s of f.scripts || []) if (eager.has(s)) shared.push(`${f.id}: ${s}`);
  assert.equal(shared.join(", "), "", "these lazy scripts are also eager");
});
