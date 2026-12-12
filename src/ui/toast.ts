/* ui.toast — non-blocking notifications. Any module can emit EV.TOAST
   { message, kind: info|success|error, action: {label, run}, timeout, host }.

   Three behaviours that make a notice trustworthy:
   - at most three plain notices are stacked (a burst of "Starred" does not
     cover the screen); the newest sits nearest the thumb;
   - a toast with an action (Undo, Retry) never times out and is never evicted,
     so the only way back from a destructive action cannot vanish;
   - hovering or tabbing to a notice pauses its timer instead of racing a
     screen reader. */
XR.define("ui.toast", ["ui.dom", "ui.icons", "core.events", "core.domain.events", "core.i18n"], function (dom: DomModule, icons: IconsModule, events: { bus: EventBus }, EV: EventsModule, i18n: I18nModule) {
  "use strict";
  const MAX = 3;              // a notice is a glance, not a log
  /** Each host element owns its own stack, oldest last (newest is inserted first). */
  const hostFor = new WeakMap<HTMLElement, ToastEntry[]>();
  let host: HTMLElement | null = null;
  function ensure(): HTMLElement { if (!host || !host.isConnected) { host = dom.h("div.toast-host", { role: "status", "aria-live": "polite" }); document.body.appendChild(host); hostFor.set(host, []); } return host; }
  /** The list of toasts currently stacked in `h`, oldest first. */
  const stackIn = (h: HTMLElement): ToastEntry[] => { let s = hostFor.get(h); if (!s) { s = []; hostFor.set(h, s); } return s; };

  function show({ message, kind = "info", action, timeout = 3200, icon, host: into }: ToastOptions = {}): () => void {
    const h = into && into.isConnected ? into : ensure();
    const stack = stackIn(h);
    /* An action toast carries the only way back from what it reports (Undo,
       Retry, Open): it stays until dismissed, and it outlives the plain notices
       around it instead of being buried under them. */
    const sticky = !!action;
    const el = dom.h("div.toast", { class: "toast-" + kind },
      icons.icon(icon || (kind === "error" ? "alert" : kind === "success" ? "check" : "info"), 18),
      dom.h("span.toast-msg", typeof message === "string" ? i18n.t(message) : (message as unknown as string | Node)),
      action ? dom.h("button.btn.btn-ghost.btn-sm.toast-action", { onclick: () => { try { action.run(); } finally { dismiss(); } } }, i18n.t(action.label)) : null,
      dom.h("button.toast-x", { "aria-label": "Dismiss", onclick: () => dismiss() }, icons.icon("x", 14)));
    /* the newest sits closest to the thumb; the stack grows upward from there */
    h.insertBefore(el, h.firstChild);
    stack.unshift({ el, dismiss, sticky });
    /* `while` + `dismiss()` (which splices) so the cap holds in one pass, even
       when several arrivals land in the same frame */
    while (stack.filter((x) => !x.sticky).length > MAX) {
      const i = stack.map((x) => !x.sticky).lastIndexOf(true);
      if (i < 0) break;
      stack[i].dismiss();
    }
    requestAnimationFrame(() => el.classList.add("in"));
    let t = 0;
    const arm = () => { clearTimeout(t); if (!sticky && timeout > 0) t = setTimeout(dismiss, timeout); };
    arm();
    /* reading it is not missing it: hovering or focusing holds it open */
    for (const type of ["pointerenter", "focusin"]) el.addEventListener(type, () => clearTimeout(t));
    for (const type of ["pointerleave", "focusout"]) el.addEventListener(type, arm);
    function dismiss() {
      clearTimeout(t);
      const i = stack.findIndex((x) => x.el === el);
      if (i >= 0) stack.splice(i, 1);
      el.classList.remove("in"); el.classList.add("out");
      setTimeout(() => el.remove(), 220);
    }
    return dismiss;
  }
  events.bus.on(EV.TOAST, (payload) => { show(typeof payload === "string" ? { message: payload } : (payload as ToastOptions)); });
  const toast = (message: string, kind: "info" | "success" | "error" = "info", extra: Partial<ToastOptions> = {}): unknown => events.bus.emit(EV.TOAST, { message, kind, ...extra });
  return { show, toast };
});
