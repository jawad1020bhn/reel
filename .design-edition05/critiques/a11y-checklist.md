# Heuristic + a11y checklist (plugin87/web-design-guidelines labelled pass)
- [x] Functional text ≥12px (tokens --fs-floor:12px; lint-edition05 fails <12px functional sizes in shipped CSS except data tags ≥12px anyway)
- [x] Focus visible: signal outline in base.css :focus-visible
- [x] Icon-only controls keep aria-label (existing markup untouched in that regard; new rail toggle gets aria-label + aria-expanded)
- [x] Touch targets ≥44px (--tap-min; lint-mobile still enforced)
- [x] Contrast: --fg #f4f7fb on --bg #090c11 ≈ 16:1; --fg-2 #a7b3c4 ≈ 9:1; --signal-ink on --signal ≈ 12:1; --fg-3 reserved non-essential
- [x] Reduced motion + [data-motion=reduce] honoured (tokens kill switches retained)
- Waived: none. Physical-device verification: not done (no browser/hardware in sandbox).
