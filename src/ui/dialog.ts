/* ui.dialog — modal surfaces with focus trapping, Escape/backdrop close and the
   promise helpers. A plain <div role=dialog> so file:// behaves like everywhere else. */
XR.define("ui.dialog", ["ui.dom", "ui.icons", "ui.overlayHistory", "core.i18n"], function (dom: DomModule, icons: IconsModule, overlay: OverlayHistoryModule, i18n: I18nModule) {
  "use strict";
  const stack: DialogApi[] = [];
  const FOCUSABLE = "a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])";

  function open(opts: DialogOptions = {}): DialogApi {
    const prevFocus = document.activeElement;
    let historyEntry: OverlayEntry | null = null;
    const panel = dom.h("div.dialog", { role: "dialog", "aria-modal": "true", class: `dialog-${opts.size || "md"} ${opts.cls || ""}`, tabindex: "-1" });
    const backdrop = dom.h("div.dialog-backdrop", { onclick: (e: Event) => { if (e.target === backdrop && opts.dismissable !== false) close(undefined); } }, panel);
    const body = dom.h("div.dialog-body");
    if (opts.title !== false) panel.appendChild(dom.h("header.dialog-head", dom.h("h2.dialog-title", i18n.t(opts.title || "")), opts.dismissable !== false ? dom.h("button.btn.btn-icon.btn-ghost", { "aria-label": "Close", onclick: () => close(undefined) }, icons.icon("x", 18)) : null));
    panel.appendChild(body);
    if (typeof opts.body === "string") body.innerHTML = opts.body; else if (opts.body instanceof Node) body.appendChild(opts.body);
    let footer: HTMLElement | null = null;
    if (opts.actions?.length) {
      footer = dom.h("footer.dialog-foot");
      for (const a of opts.actions) footer.appendChild(dom.h("button.btn", { class: a.kind ? "btn-" + a.kind : "", onclick: async () => { const r = a.run ? await a.run(api) : a.value; if (a.close !== false) close(r === undefined ? a.value : r); } }, i18n.t(a.label)));
      panel.appendChild(footer);
    }
    let resolved = false;
    const api: DialogApi = {
      el: panel, body, footer,
      close(result?: unknown): void {
        if (resolved) return; resolved = true;
        backdrop.classList.add("out");
        setTimeout(() => backdrop.remove(), 160);
        stack.splice(stack.indexOf(api), 1);
        if (historyEntry) { overlay.release(historyEntry); historyEntry = null; }
        document.removeEventListener("keydown", onKey as EventListener, true);
        if (!stack.length) document.documentElement.classList.remove("has-dialog");
        const back = prevFocus as HTMLElement | null;
        if (back && back.focus) back.focus({ preventScroll: true });
        opts.onClose?.(result);
        api.resolve(result);
      },
      promise: null as unknown as Promise<unknown>, resolve: null as unknown as (value: unknown) => void,
    };
    api.promise = new Promise<unknown>((res) => { api.resolve = res; });
    const close = api.close;
    function onKey(e: KeyboardEvent): void {
      if (stack[stack.length - 1] !== api) return;
      /* Own only these keys: swallowing all of them kills Enter-to-submit in inputs.
         App shortcuts are already muted by ui.keys via .has-dialog. */
      if (e.key === "Escape" && opts.dismissable !== false) { e.preventDefault(); e.stopPropagation(); close(undefined); }
      else if (e.key === "Tab") {
        const f = [...panel.querySelectorAll(FOCUSABLE)].filter((x) => (x as HTMLElement).offsetParent !== null) as HTMLElement[];
        if (!f.length) { e.preventDefault(); return; }
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener("keydown", onKey as EventListener, true);
    document.body.appendChild(backdrop);
    document.documentElement.classList.add("has-dialog");
    stack.push(api);
    historyEntry = overlay.register(() => close(undefined));
    requestAnimationFrame(() => {
      backdrop.classList.add("in");
      const f = (panel.querySelector("[autofocus]") || panel.querySelector(FOCUSABLE) || panel) as HTMLElement;
      f.focus({ preventScroll: true });
    });
    return api;
  }

  function confirm(message: string, { title = "Are you sure?", ok = "Confirm", cancel = "Cancel", danger = false }: { title?: string; ok?: string; cancel?: string; danger?: boolean } = {}): Promise<boolean> {
    const d = open({ title, size: "sm", body: dom.h("p.dialog-text", i18n.t(message)), actions: [{ label: cancel, kind: "ghost", value: false }, { label: ok, kind: danger ? "danger" : "primary", value: true }] });
    return d.promise.then((r) => !!r);
  }
  function prompt(message: string, { title = "", value = "", placeholder = "", ok = "Save", type = "text", hint = "", danger = false }: { title?: string; value?: string; placeholder?: string; ok?: string; type?: string; hint?: string; danger?: boolean } = {}): Promise<string | null> {
    const input = dom.h("input.input", { type, value, placeholder: i18n.t(placeholder), "aria-label": i18n.t(placeholder || title), autocomplete: type === "password" ? "current-password" : undefined, autofocus: true, onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); d.close((input as HTMLInputElement).value); } } });
    const d = open({ title, size: "sm", body: dom.h("div.stack", message ? dom.h("p.dialog-text", i18n.t(message)) : null, input, hint ? dom.h("p.muted.small", i18n.t(hint)) : null), actions: [{ label: "Cancel", kind: "ghost", value: null }, { label: ok, kind: danger ? "danger" : "primary", run: () => (input as HTMLInputElement).value }] });
    return d.promise.then((r) => (r == null ? null : String(r)));
  }
  function choose(title: string, items: ChoiceItem[], { multi = false, ok = "Done", empty = "Nothing here yet", extra = null }: { multi?: boolean; ok?: string; empty?: string; extra?: DomChild } = {}): Promise<unknown> {
    const list = dom.h("div.choice-list");
    if (!items.length) list.appendChild(dom.h("p.muted", empty));
    for (const it of items) {
      list.appendChild(dom.h("button.choice", { class: it.checked ? "checked" : "", dataset: { id: it.id }, onclick: (e: Event) => { if (multi) (e.currentTarget as HTMLElement).classList.toggle("checked"); else d.close(it.id); } },
        it.icon ? icons.icon(it.icon, 18) : null,
        dom.h("span.choice-label", it.label),
        it.hint ? dom.h("span.choice-hint", it.hint) : null,
        multi ? dom.h("span.choice-check", icons.icon("check", 16)) : null));
    }
    const d = open({ title, size: "sm", body: dom.h("div.stack", list, extra), actions: multi ? [{ label: "Cancel", kind: "ghost", value: null }, { label: ok, kind: "primary", run: () => [...list.querySelectorAll(".choice.checked")].map((x) => (x as HTMLElement).dataset.id) }] : [] });
    return d.promise;
  }
  const closeAll = (): void => { for (const d of [...stack]) d.close(undefined); };
  return { open, confirm, prompt, choose, closeAll, get depth(): number { return stack.length; } };
});
