/* The split between what is parsed before first paint and what is fetched on demand is
   the whole performance story of this app, and it is one file of data — so it is exactly
   the kind of thing that silently regresses. Three ways to regress it, all caught here:

     1. a feature script creeping back into the eager `scripts` list;
     2. a stylesheet listed both eagerly and in a lazyFeatures entry (downloads twice,
        and the lazy move does nothing);
     3. the eager chain growing past a ceiling with nobody noticing.

   Numbers are part of the test on purpose. When the ceiling is raised, the reason has to
   be written down next to it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../src/manifest.js", import.meta.url), "utf8");
const M = (() => {
  const sandbox = { window: {} };
  runInNewContext(src, sandbox);
  assert.ok(sandbox.window.XREELS_MANIFEST, "src/manifest.js must assign window.XREELS_MANIFEST");
  return sandbox.window.XREELS_MANIFEST;
})();

const kb = (files) => files.reduce((a, f) => a + statSync(new URL("../" + f, import.meta.url)).size, 0) / 1024;

/* Ceilings: the state after the lazy split. Raise these only with a reason in the commit.
   604 (was 600): the shared-element viewer opener (ui.viewer-transition, 4.5K) has to be in
   the eager chain — ui.tile names the tapped tile at the moment of the tap, and tiles are
   the app's first screen. The same change moved ui.charts (7.3K, used only by the lazy
   Insights feature) out, so the net effect on first paint was a saving.
   Ceiling unchanged since, deliberately: the always-on reel caption and the dismiss gesture
   pushed the chain to 604.4K, so ui.rail (8.4K, needed only by the lazy Discover feature)
   moved into Discover's bundle instead of raising this again.
   Then the same audit at 596K found ui.masonry (8.1K), ui.tiles (2.9K) and
   ui.pullToShuffle (2.2K) — named only by Discover, Library, Creators and Collections, all
   lazy — still eager. Moving them into those bundles took first paint to ~583K. The
   ceiling stays 604. The XDash media compatibility addition is paid for by moving the
   alternate-format adapters into Import's lazy chunk; data auto-loading still resolves
   those formats on demand if the eager adapters cannot identify the input. */
/* Edition 04 phase 1 ratchets the script ceiling down from 604 to 420: Watch (79K), the
   watch/viewer-only UI modules (46K), the tile-grid UI modules (26K), the rail builder (22K)
   and the player engine + prefetcher (18K) all moved into lazy chunks. 407.9K today.
   Edition 06 phase 7 ratchets 420 -> 418 (416.3K measured after the runtime-evidence
   CSS prune; the eager chain is boot-critical services — importer.boot() runs at shell
   startup — so no honest further cut exists without an architecture change. The <=400K
   end target is recorded as not met with that evidence in .design-edition06/report.md). */
const EAGER_SCRIPT_KB = 418;
/* Edition 04 phase 2 ratchets the style ceiling from 130 to 80: watch.css (24K) joined the
   watch chunk, and the tile/rail/viewer-wall/transport rules that only lazy screens use
   moved out of components.css into tiles.css, player.css and the feature sheets (69K today).
   Edition 05 ratchets 80 -> 70: tokens/base/shell/components were rewritten slimmer
   (editorial.css folded into discover.css and deleted) — 67.8K today.
   Edition 06 phase 1 ratchets 70 -> 67: alias/shadow/dedupe cleanup across the eager
   sheets (66.5K measured).
   Edition 06 phase 7 ratchets 67 -> 66: runtime-evidence prune deleted the last dead
   eager rules (progress-line, transport-viewer, src-chip, link-tag/user, brand-word-rest;
   64.7K measured). The <=60K end target and <=190K total-CSS target are recorded as not
   met with evidence (all remaining CSS is live; see report.md) — ceilings only ratchet
   down from here. */
const EAGER_STYLE_KB = 66;

test("manifest: a feature's script does not appear in the eager chain", () => {
  const eagerFeatures = M.scripts.filter((f) => f.startsWith("src/features/"));
  /* No feature is eager any more: Watch was the last one, and it moved into lazyFeatures
     with its own dock-tab descriptor in Edition 04 phase 1 (79K off the first paint). */
  /* compare joined strings: these arrays come from the VM context and have a different
     prototype, so deepEqual rejects them even when the values match. */
  assert.equal(eagerFeatures.join(", "), "", "every feature, Watch included, must be fetched on demand (lazyFeatures)");
});

test("manifest: alternate-format adapters load with Import, not before first paint", () => {
  const adapters = ["src/core/adapters/twitter-web-exporter.js", "src/core/adapters/chrome-extension.js", "src/core/adapters/api-v2.js", "src/core/adapters/generic.js"];
  const importScripts = M.lazyFeatures.find((feature) => feature.id === "import")?.scripts || [];
  for (const file of adapters) {
    assert.ok(!M.scripts.includes(file), `${file} is not eager`);
    assert.ok(importScripts.includes(file), `${file} loads with the Import feature`);
  }
});

test("manifest: no file is both eager and lazy", () => {
  const eager = new Set([...M.styles, ...M.scripts]);
  const dupes = [];
  for (const f of M.lazyFeatures || []) {
    for (const file of [...(f.scripts || []), ...(f.styles || [])]) if (eager.has(file)) dupes.push(`${f.id}: ${file}`);
  }
  assert.equal(dupes.join(", "), "", "a file in both lists is downloaded twice and the split does nothing");
});

test("manifest: every lazy feature declares at least one script", () => {
  for (const f of M.lazyFeatures || []) {
    assert.ok((f.scripts || []).length > 0, `${f.id} has no scripts: it would never load`);
  }
});

test("manifest: every declared file exists", () => {
  const all = [...M.styles, ...M.scripts, ...(M.lazyFeatures || []).flatMap((f) => [...(f.scripts || []), ...(f.styles || [])])];
  const missing = all.filter((f) => { try { statSync(new URL("../" + f, import.meta.url)); return false; } catch { return true; } });
  assert.equal(missing.join(", "), "", "a typo here is a 404 at boot");
});

test("manifest: the eager chain stays under its budget", () => {
  const scripts = kb(M.scripts);
  const styles = kb(M.styles);
  assert.ok(scripts <= EAGER_SCRIPT_KB, `eager scripts ${scripts.toFixed(0)}K exceeds ${EAGER_SCRIPT_KB}K — move a feature to lazyFeatures`);
  assert.ok(styles <= EAGER_STYLE_KB, `eager styles ${styles.toFixed(0)}K exceeds ${EAGER_STYLE_KB}K — a feature sheet crept back in`);
});

test("manifest: lazyFeatures keeps nav metadata so the sidebar is complete before load", () => {
  /* registerAll() registers a lightweight descriptor for each lazy feature. If the title
     or order were missing, the nav would render a nameless item until first visit. */
  for (const f of M.lazyFeatures || []) {
    assert.ok(f.title && Number.isFinite(f.order), `${f.id} needs a title and an order for the pre-load descriptor`);
  }
});
