/* shell.splash — boot screen: obsidian field, signal pulse mark, wordmark in Geist 800,
   live progress messages until the catalog is ready. Pure CSS, skippable,
   and completely static when reduce-motion is on. */
XR.define("shell.splash", ["ui.dom", "ui.icons", "core.events", "core.domain.events"], function (dom: DomModule, icons: IconsModule, events: { bus: EventBus }, EV: EventsModule) {
  "use strict";
  let el: HTMLElement | null = null, mark: HTMLElement | null = null;
  let msg: HTMLElement | null = null, shownAt = 0;
  /* index.html paints a markup-only splash before any script runs (see #boot-splash): the
     first frame is the app's background, not white, even on a cold, slow connection. The
     real splash adopts that node instead of stacking a second one on top of it. */
  function adopt(): void {
    const boot = typeof document !== "undefined" && document.getElementById("boot-splash");
    if (!boot) return;
    boot.classList.add("is-done");
    setTimeout(() => boot.remove(), 260);
  }
  /* Nothing may hand the screen over to a screen of its own (the site passcode, a closed
     library, an error) while this placeholder is still on top: it is a plain markup
     overlay with the highest z-index in the app, so it would cover the passcode form
     forever. Every boot step that takes over the screen calls this first. */
  function clear(): void {
    const boot = typeof document !== "undefined" && document.getElementById("boot-splash");
    if (boot) boot.remove();
  }
  function show(discreet = false): void {
    if (el) return;
    adopt();
    shownAt = Date.now();
    msg = dom.h("p.splash-msg", "Starting…");
    mark = dom.h("h1.splash-word.splash-saves", dom.h("span.splash-icon", icons.icon("bookmark", 28)), dom.h("span", "saves"));
    el = dom.h("div.splash",
      dom.h("div.splash-stage", mark),
      discreet ? null : msg,
      dom.h("div.splash-bar", dom.h("i")));
    document.body.appendChild(el);
    events.bus.on(EV.DATASET_PROGRESS, ({ message }) => { if (msg) msg.textContent = message; });
  }
  function set(text: string): void { if (msg) msg.textContent = text; }
  function hide(): void {
    if (!el) return;
    const node = el; el = null;
    const wait = Math.max(0, 300 - (Date.now() - shownAt));
    setTimeout(() => {
      node.classList.add("out");                       /* wordmark bursts away */
      setTimeout(() => node.remove(), 900);
    }, wait);
  }
  function fail(error: unknown): void {
    if (!el) show();
    (el as HTMLElement).classList.add("splash-error");
    dom.replace(msg as HTMLElement, dom.h("span", "Something went wrong while starting. "), dom.h("code", String((error as Error | undefined)?.message || error)), dom.h("br"), dom.h("button.btn.btn-primary", { onclick: () => location.reload(), style: { marginTop: "14px" } }, "Reload"));
  }
  return { show, set, hide, fail, clear, adopt };
});
