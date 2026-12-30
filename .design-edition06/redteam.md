# Edition 06 — red-team critic pass (labelled; no subagent runtime exists, D4)

Scoring against §7 done-criteria. Evidence first; verdicts are mine to defend,
not the builder's to claim. Where evidence is rig-bound, I say so.

| §7 criterion | verdict | evidence |
|---|---|---|
| Every §1 fault closed or rebutted with grep/screenshot/trace proof | PARTIAL | 21/24 closed with proof (report.md table); #8 budgets, #21 full rewrites, #22 global type scale = partial, evidence below |
| Budgets met on stated profiles with traces | PARTIAL | CLS 0.239→0.000 ✓, long tasks 0 ✓, Watch settle ≤280ms 10/10 ✓, palette 18ms ✓, warm routes <200ms ✓, viewer open 48ms ✓. Boot ≥20% ✗ (503ms vs 506ms median, same rig — fixed costs dominate; not faked). Frame-%>16.7ms is rig-bound (swiftshader) and was never a usable signal here — the team correctly stopped citing it |
| Screenshots all screens+states at 3 viewports; before/after Discover/Library/Watch | PASS | shots/before-* (Phase 0), p1–p7 sets (19 each), state-* (locked/empty/lean/library), matrix captures. Palette shot was WRONG until Phase 5 (captured header search) — caught and fixed, new path verified |
| Tile info visible on touch | PASS | p3-library shot + probe (strip 94px == reserved 94px, display:flex, caption 36px). The underlying fault was two stacked implementations hiding it in different places |
| Targets ≥44px | PASS | probe tileMore 44×44; Watch side icons + all transport buttons measured 44×44 |
| Signal ≤3% measured | PASS | pixel-count method (superseded the inconclusive mean-alpha v1): max 2.56% post-diet. Fixture hues caveat stands |
| Dock never overlays | PASS | token consumes in discover padding/toast/bulk bar; probe featurePaddingBottom=90px; p1+ shots |
| check + unit green | PASS | check 0; unit 383/383 (378 + 5 Edition 06) |
| Skill log honest | PASS | .design-edition06/skill-invocation-log.md per phase; labelled passes only, no spawned-agent claims |
| Explicit "not verified" list | PASS | report.md §Not verified |
| Final report per template | PASS | report.md |

## Attacks

1. **Budgets (§8) are the weakest point.** Total CSS 214,349B vs ≤190K target;
   eager styles 64.7K vs ≤60K; eager scripts 416.3K vs ≤400K. The runtime prune
   found only 1.25K of provably-dead CSS — the sheets are live. That evidence is
   real (495 runtime classes + TS union), but it also means Edition 05/06 never
   delivered the promised slimming; "clean rewrites" (§1.21) were descoped to
   dedupe+dead-rule removal. A stricter critic calls §1.21 OPEN, not partial.
2. **Boot claim failed honestly.** 503 vs 506ms median is noise. The ≥20%
   target required first-paint work (lazy importer/parser splits) that was
   correctly judged too risky for this pass — but it remains undelivered.
3. **B-1 was an Edition 05 ship-blocker hiding in plain sight** (unclosed
   comment swallowed `.btn`). It survived a full edition cycle because nobody
   screenshotted the desktop hero button at readable size. Edition 06's shot
   matrices are the structural fix; keep them mandatory in `npm run check`
   culture (they're manual today — a gap).
4. **Settings cold-load bug** (D32) shows the lazy-manifest closure was never
   tested per-feature from a cold boot. lint-deps checks layers, not cold-load
   closure per entry point. Worth a permanent cold-boot-per-route test.
5. **Headless evidence ceiling.** Everything above is Chromium/swiftshader on a
   server CPU. Zero real-Android evidence. The plan's mid/low Android profiles
   are simulated only by viewport + CPU-less rendering. Performance verdicts
   beyond CLS/longtasks/paint-timing are provisional.
6. **Fixture realism.** Synthetic SVG posters compress nothing and decode
   instantly; real twimg JPEGs will behave differently for srcset/lazy (unit
   stub evidence only). The near-black fixture clip also means Watch/Viewer
   media pixels were never actually seen in Edition 06 evidence.

## Score

**Ship with known debt.** Functionally this edition is stronger than Edition 05
(it fixed a ship-blocked button, a broken Settings cold load, and a 0.239 CLS),
and its evidence culture is genuinely better. But the size budgets (§8) and the
boot target were not met, and the full-sheet rewrites were descoped. Claims
beyond the traces below should be treated as unproven.
