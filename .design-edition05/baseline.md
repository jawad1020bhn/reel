# Phase 0 baseline (v3, commit c81a977)
- Commands: `npm run check` exit 0; `npm run test:unit` 367 pass / 0 fail (after `npm ci`).
- Eager scripts 412.5K (ceiling 420K), eager styles 69.2K (ceiling 80K; §7.1 target ≤70K already met by width, not by design).
- Total CSS 215,799 bytes across styles/*.css + styles/features/*.css; editorial.css 11.5K ships with Discover.
- Fonts user-visible: Bebas Neue (display) + Geist + Geist Mono.
- Palette: crimson #e01b33 / #e50914 remnants in index.html favicon+splash, shell/theme.ts icon & theme-color, kernel/loader.ts button, insights chart colours, tokens [data-accent] ×5.
- Confirmed v3 paint costs: watch.css `.cell-bg` blur(40px) full-bleed; `.watch-upnext` backdrop-filter blur(14px); components `.btn-glass` backdrop-filter; editorial hero `art-drift` infinite alternate; shell splash scale(12)+blur exit and infinite word-breathe; `transition: all` in watch dots + shell pin-dots; width-animating hdr-pill/search expansion; skeleton sheen infinite animations (loading states — kept only as spinner-class loading, see decisions).
- Screens inventoried (all lazy except shell): discover, library, watch, viewer, collections, creators, insights, history, import, settings, unreachable, palette + splash/lock/site-gate. No screen skipped in Edition 05.
- Browser traces/screenshots: NOT run — no Chromium binary in this sandbox (`which chromium/google-chrome` empty, IMPECCABLE_BROWSER unset). `npm run test:ui` / `audit:ui` therefore not verified here; stated plainly per §7.3.
