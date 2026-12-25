/* app.startupIntent — a launcher shortcut is a URL with a query string, and the
   app should land on the screen it names instead of the default one.

   The allowed set is deliberately closed. A shortcut is attacker-adjacent input:
   it arrives from a URL anyone can craft, so an unknown value is ignored rather
   than followed. Only the views this app ships as shortcuts are reachable, and
   they are spelled out here, not derived from the manifest.
   (Manifest: manifest.webmanifest → shortcuts.) */
XR.define("app.startupIntent", [], function () {
  "use strict";

  /* A view name → the route path the app already has. Nothing else is accepted. */
  const VIEWS: Record<string, string> = {
    watch: "/watch",
    library: "/library",
    history: "/history",
  };
  const ALLOWED_VIEWS: string[] = Object.keys(VIEWS);

  /** Query string (with or without the "?") → { path, shuffle }. Never throws. */
  function parse(search: string = ""): StartupIntent {
    const out: StartupIntent = { path: null, shuffle: false };
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(String(search).replace(/^\?/, ""));
    } catch {
      return out;
    }
    const view = params.get("view");
    if (view && Object.prototype.hasOwnProperty.call(VIEWS, view)) out.path = VIEWS[view];
    /* A flag, not a route: it asks the screen that loads to reshuffle once. */
    out.shuffle = params.get("shuffle") === "1";
    return out;
  }

  /** True when this page was opened by a shortcut (so a caller can consume it). */
  const present = (search: string = ""): boolean => {
    const { path, shuffle } = parse(search);
    return Boolean(path || shuffle);
  };

  return { parse, present, VIEWS, ALLOWED_VIEWS };
});
