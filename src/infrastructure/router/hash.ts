/* infra.router.hash — RouterPort on location.hash ("#/library?kind=short").
   history.pushState is blocked on file:// in Chromium; hash changes are not. */
XR.define("infra.router.hash", [], function () {
  "use strict";
  const listeners = new Set<(path: string) => void>();
  let bound = false;
  /* 1 = forward, -1 = back. hashchange cannot tell them apart; whoever knows records it. */
  let direction = 1;
  const read = (): string => { const h = (location.hash || "").replace(/^#/, ""); return h.startsWith("/") ? h : "/" + h; };
  function bind(): void {
    if (bound || typeof window === "undefined") return;
    bound = true;
    /* popstate fires for a hardware Back that never passes through back() */
    window.addEventListener("popstate", () => { direction = -1; });
    window.addEventListener("hashchange", () => { const p = read(); for (const fn of [...listeners]) fn(p); });
  }
  return {
    current: read,
    get direction(): number { return direction; },
    href: (path: string): string => "#" + (path.startsWith("/") ? path : "/" + path),
    navigate(path: string, { replace = false }: { replace?: boolean } = {}): void {
      const target = "#" + (path.startsWith("/") ? path : "/" + path);
      if (location.hash === target) { for (const fn of [...listeners]) fn(read()); return; }
      direction = 1;
      if (replace) { const url = location.href.replace(/#.*$/, "") + target; location.replace(url); }
      else location.hash = target;
    },
    back(): void { direction = -1; history.back(); },
    onChange(fn: (path: string) => void): () => void { bind(); listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
});
