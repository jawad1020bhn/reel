/* shell.theme — applies appearance preferences to <html> as data-attributes so
   CSS tokens can react: data-theme, data-density, data-motion, data-blur.
   Edition 05: one signal colour — the stored accentColor pref is inert.
   Also handles the "discreet" tab title/icon. */
XR.define("shell.theme", ["app.prefs", "app.ports.platform", "core.i18n"], function (prefs: PrefsModule, platform: PlatformPort, i18n: I18nModule) {
  "use strict";
  const root = document.documentElement;
  const APP_TITLE = "saves";
  let mq: MediaQueryList | null = null;

  function resolvedTheme(): "dark" {
    /* 2026 cinematic design: dark-only. The artwork is authored for black;
       a light mode would break every scrim, so the pref is intentionally ignored. */
    return "dark";
  }
  function apply(): void {
    root.dataset.theme = "dark";
    root.dataset.density = prefs.get("density");
    root.dataset.accent = prefs.get("accentColor");
    const rm = prefs.get("reduceMotion");
    root.dataset.motion = rm === "system" ? (platform.reducedMotion() ? "reduce" : "full") : rm === "on" ? "reduce" : "full";
    root.dataset.blur = prefs.get("blur") ? "on" : "off";
    root.dataset.effects = prefs.get("leanEffects") ? "lean" : "full";
    root.dataset.touch = platform.isTouch() ? "on" : "off";
    root.dataset.hover = platform.canHover() ? "on" : "off";
    root.dataset.file = platform.isFile() ? "on" : "off";
    i18n.setLocale(prefs.get("language"));
    root.lang = i18n.locale; root.dir = i18n.dir();
    syncChrome();
    setTitle();
  }
  /* The Watch route is full black; the rest of the app keeps the near-black bar. */
  function setLayout(feature?: { layout?: string } | null): void {
    document.querySelector(".app")?.classList.toggle("app-immersive", feature?.layout === "immersive");
    syncChrome();
  }
  function syncChrome(): void {
    const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!meta) return;
    meta.content = document.querySelector(".app.app-immersive") ? "#05070a" : "#090c11";
  }
  let currentTitle = "";
  function setTitle(section: string = currentTitle): void {
    currentTitle = section;
    const discreet = prefs.get("discreet");
    document.title = discreet ? "Notes" : section ? `${section} · ${APP_TITLE}` : APP_TITLE;
    const link = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    if (link) link.href = discreet ? ICON_NEUTRAL : ICON_APP;
  }
  const ICON_APP = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#090c11"/><path d="M20 14 H44 V46 L32 37 L20 46 Z" fill="#c8f542"/></svg>');
  const ICON_NEUTRAL = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#e5e7eb"/><path d="M18 22h28M18 32h28M18 42h18" stroke="#6b7280" stroke-width="5" stroke-linecap="round"/></svg>');

  function start(): void {
    XR.resolveAll("core.i18n.");   // instantiate every registered dictionary (core.i18n.*)
    apply();
    prefs.onChange(({ patch }) => { if (["density", "accentColor", "reduceMotion", "blur", "leanEffects", "discreet", "language"].some((k) => k in patch)) apply(); });
    if (typeof MutationObserver === "function") {
      /* layout toggles .app-immersive on route changes; keep the browser chrome in step. */
      new MutationObserver(syncChrome).observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true });
    }
    if (typeof matchMedia === "function" && platform.prefersDark()) {
      mq = matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", () => { /* dark-only */ });
    }
  }
  return { start, apply, setTitle, setLayout, resolvedTheme, APP_TITLE };
});
