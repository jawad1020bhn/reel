/* app.nav — routing facade over the RouterPort. Features call nav.go(...) and
   never touch location.hash themselves, so the routing scheme can change in one place.

   Route shape: { name, params: {…path params}, query: {…} , path, raw }
   Patterns are registered by features through app.features (manifest.route). */
XR.define("app.nav", ["app.ports.router", "core.events", "core.domain.events"], function (router: RouterPort, events: { bus: EventBus }, EV: EventsModule) {
  "use strict";
  const routes: CompiledRoute[] = [];
  let current: Route | null = null, started = false;

  function compile(pattern: string): { keys: string[]; regex: RegExp } {
    const keys: string[] = [];
    const regex = new RegExp("^" + pattern.replace(/\/:(\w+)\??/g, (_, k) => { keys.push(k); return "(?:/([^/]+))?"; }).replace(/\//g, "\\/") + "/?$", "i");
    return { keys, regex };
  }
  function register(name: string, pattern: string): void { routes.push({ name, pattern, ...compile(pattern) }); }

  function match(path: string): { name: string; params: Record<string, string> } | null {
    for (const r of routes) {
      const m = r.regex.exec(path);
      if (m) {
        const params: Record<string, string> = {};
        r.keys.forEach((k, i) => { if (m[i + 1] !== undefined) params[k] = decodeURIComponent(m[i + 1]); });
        return { name: r.name, params };
      }
    }
    return null;
  }
  function parse(raw: string): Route {
    const [path = "/", qs = ""] = raw.split("?");
    const query: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(qs)) query[k] = v;
    const found = match(path || "/");
    return { name: found?.name || "notfound", params: found?.params || {}, query, path: path || "/", raw };
  }
  function build(name: string, params: Record<string, string | number | undefined> = {}, query: Record<string, unknown> = {}): string {
    const r = routes.find((x) => x.name === name);
    if (!r) throw new Error(`Unknown route "${name}"`);
    let path = r.pattern;
    for (const k of r.keys) path = path.replace(new RegExp(`/:${k}\\??`), params[k] !== undefined && params[k] !== "" ? "/" + encodeURIComponent(params[k]) : "");
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    const s = qs.toString();
    return path + (s ? "?" + s : "");
  }
  function go(name: string, params?: Record<string, string | number | undefined>, query?: Record<string, unknown>, { replace = false }: { replace?: boolean } = {}): void { router.navigate(build(name, params, query), { replace }); }
  function goPath(path: string, { replace = false }: { replace?: boolean } = {}): void { router.navigate(path, { replace }); }
  function setQuery(query: Record<string, unknown>, { replace = true }: { replace?: boolean } = {}): void { if (current) go(current.name, current.params, query, { replace }); }
  function back(fallbackName: string = "discover"): void { if (history.length > 1) router.back(); else go(fallbackName); }
  const direction = (): 1 | -1 => (router.direction < 0 ? -1 : 1);   /* 1 forward, -1 back */

  function handle(raw: string): void {
    const prev = current;
    current = parse(raw);
    events.bus.emit(EV.ROUTE_CHANGED, { route: current, prev });
  }
  function start(defaultName: string = "discover"): Route | null {
    if (started) return current;
    started = true;
    router.onChange(handle);
    const raw = router.current();
    if (!raw || raw === "/") { go(defaultName, {}, {}, { replace: true }); if (!current) handle(router.current()); }
    else handle(raw);
    return current;
  }
  return { register, start, go, goPath, setQuery, back, build, parse, direction, get current() { return current; }, routes: () => routes.slice() };
});
