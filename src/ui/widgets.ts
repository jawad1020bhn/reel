/* ui.widgets — small reusable controls: chips, segmented control, toggle switch,
   select, field rows, empty state, spinner, stat cards, section headers, kbd. */
XR.define("ui.widgets", ["ui.dom", "ui.icons", "core.i18n"], function (dom: DomModule, icons: IconsModule, i18n: I18nModule) {
  "use strict";
  const h = dom.h;
  const t = (s: string | null | undefined): string => (typeof s === "string" ? i18n.t(s) : "");

  const chip = ({ label, icon, count, active = false, onClick, onRemove, cls = "", title }: ChipOptions): HTMLElement => {
    /* With a remove affordance the chip is a <span> holding two real buttons:
       interactive content cannot nest inside <button>, and the × must be
       keyboard-operable in its own right. */
    const core = [icon ? icons.icon(icon, 14) : null, h("span.chip-label", t(label)), count != null ? h("span.chip-count", dom.compact(count)) : null];
    const main = { onclick: onClick, title, "aria-pressed": active ? "true" : "false" };
    if (!onRemove) return h("button.chip", { class: (active ? "active " : "") + cls, ...main }, ...core);
    return h("span.chip", { class: (active ? "active " : "") + cls },
      h("button.chip-main", main, ...core),
      h("button.chip-x", { type: "button", "aria-label": t("Remove") + " " + t(label), onclick: (e: Event) => { e.stopPropagation(); onRemove(); } }, icons.icon("x", 12)));
  };

  /** segmented([{value,label,icon}], value, onChange) */
  function segmented(options: SegmentOption[], value: string, onChange: (value: string) => void, { cls = "", size = "" }: { cls?: string; size?: string } = {}): HTMLElement {
    const el = h("div.segmented", { class: cls + (size ? " segmented-" + size : ""), role: "radiogroup" });
    /* Buttons are built once and repainted in place: replacing nodes on every
       activation drops keyboard focus back to <body>. The group is a single
       tab stop (roving tabindex); arrow keys move selection, like a radio. */
    const btns = options.map((o) => h("button.seg", { role: "radio", title: t(o.title || o.label), onclick: () => select(o.value) }, o.icon ? icons.icon(o.icon, 15) : null, o.label ? h("span", t(o.label)) : null) as HTMLButtonElement);
    const paint = (): void => {
      const found = options.findIndex((o) => o.value === value);
      const tabIdx = found >= 0 ? found : 0;
      btns.forEach((b, i) => {
        const on = options[i].value === value;
        b.classList.toggle("active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
        b.tabIndex = i === tabIdx ? 0 : -1;
      });
    };
    function select(v: string, focus = false): void {
      if (v !== value) { value = v; onChange(v); }
      paint();
      if (focus) { const i = options.findIndex((o) => o.value === v); if (i >= 0) btns[i].focus(); }
    }
    btns.forEach((b) => el.appendChild(b));
    el.addEventListener("keydown", (e: KeyboardEvent) => {
      const n = options.length;
      if (!n) return;
      const i = options.findIndex((o) => o.value === value);
      let j = -1;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % n;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + n) % n;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = n - 1;
      if (j >= 0) { e.preventDefault(); select(options[j].value, true); }
    });
    paint();
    (el as unknown as SegmentedElement).set = (v): void => { value = v; paint(); };
    return el;
  }
  function toggle(checked: boolean, onChange: (checked: boolean) => void, { label = "", disabled = false }: { label?: string; disabled?: boolean } = {}): HTMLElement {
    const input = h("input", { type: "checkbox", checked: !!checked, onchange: () => onChange((input as HTMLInputElement).checked) });
    const el = h("label.switch", input, h("span.switch-track", h("span.switch-thumb")), label ? h("span.switch-label", t(label)) : null) as unknown as ToggleElement;
    el.set = (v: boolean): void => { (input as HTMLInputElement).checked = !!v; };
    /* A switch that depends on another one (a sub-option) greys out instead of vanishing,
       so the option stays discoverable; its value is kept for when the parent comes back. */
    el.setDisabled = (v: boolean): void => { (input as HTMLInputElement).disabled = !!v; el.classList.toggle("is-disabled", !!v); el.setAttribute("aria-disabled", v ? "true" : "false"); };
    if (disabled) el.setDisabled(true);
    return el;
  }
  function select(options: SelectOption[], value: string, onChange: (value: string) => void, { cls = "" }: { cls?: string } = {}): HTMLElement {
    const el = h("select.select", { class: cls, onchange: () => onChange((el as HTMLSelectElement).value) }, options.map((o) => h("option", { value: o.value, selected: o.value === value }, t(o.label))));
    return el;
  }
  function numberInput(value: number, onChange: (value: number) => void, { min, max, step = 1, suffix = "" }: { min?: number; max?: number; step?: number; suffix?: string } = {}): HTMLElement {
    const input = h("input.input.input-num", { type: "number", value, min, max, step, onchange: () => onChange(Number((input as HTMLInputElement).value)) });
    return suffix ? h("div.input-suffix", input, h("span", suffix)) : input;
  }
  /** A settings row: label + description + control. */
  const row = (label: string, description: string | null | undefined, control: DomChild, { cls = "" }: { cls?: string } = {}): HTMLElement => h("div.row", { class: cls }, h("div.row-text", h("div.row-label", t(label)), description ? h("div.row-desc", t(description)) : null), h("div.row-control", control));
  const section = (title: string, description: string | null | undefined, ...children: DomChild[]): HTMLElement => h("section.section", h("header.section-head", h("h2.section-title", t(title)), description ? h("p.section-desc", t(description)) : null), ...children);
  const empty = ({ icon = "inbox", title, text, action }: EmptyOptions): HTMLElement => h("div.empty", icons.icon(icon, 40), h("h3.empty-title", t(title)), text ? h("p.empty-text", t(text)) : null, action ? h("button.btn.btn-primary", { onclick: action.run }, action.icon ? icons.icon(action.icon, 16) : null, t(action.label)) : null);
  const spinner = (label: string = ""): HTMLElement => h("div.spinner-wrap", h("span.spinner"), label ? h("span.muted", label) : null);
  const stat = (value: DomChild, label: string, icon?: string): HTMLElement => h("div.stat", icon ? icons.icon(icon, 18) : null, h("div.stat-value", value), h("div.stat-label", t(label)));
  const kbd = (keys: string): HTMLElement => h("span.kbds", String(keys).split(" ").map((k) => h("kbd", k)));
  /** Top-level pages: no display title (the nav already names the page) — a quiet mono
      info line on the left, the page's controls on the right. The h1 stays for assistive tech. */
  const pageBar = (title: string, subtitle: string | null | undefined, ...right: DomChild[]): HTMLElement => h("header.page-head.page-bar",
    h("div.page-bar-text", h("h1.page-title.sr-only", t(title)), subtitle ? h("p.page-sub", t(subtitle)) : null),
    right.length ? h("div.page-actions", ...right) : null);
  const pageHead = (title: string, subtitle: string | null | undefined, ...right: DomChild[]): HTMLElement => h("header.page-head", h("div", h("h1.page-title", t(title)), subtitle ? h("p.page-sub", t(subtitle)) : null), right.length ? h("div.page-actions", ...right) : null);
  const btn = (label: string | null | undefined, { icon, kind = "", size = "", onClick, title, cls = "", disabled = false }: BtnOptions = {}): HTMLElement => h("button.btn", { class: `${kind ? "btn-" + kind : ""} ${size ? "btn-" + size : ""} ${cls}`, onclick: onClick, title: t(title) || (label ? undefined : ""), disabled, "aria-label": t(label || title) }, icon ? icons.icon(icon, size === "sm" ? 15 : 18) : null, label ? h("span", t(label)) : null);
  const iconBtn = (icon: string, title: string, onClick: (e: Event) => void, { cls = "", size = 20 }: { cls?: string; size?: number } = {}): HTMLElement => h("button.btn.btn-icon", { class: cls, title: t(title), "aria-label": t(title), onclick: onClick }, icons.icon(icon, size));
  /* A missing avatar is a visual decision, not an error: a mono initial for people and
     small chips, the brand wordmark for a creator's own page hero. */
  const avatar = (src: string | null | undefined, name: string | null | undefined, px: number = 40, opts: { mark?: boolean } = {}): HTMLElement => src
    ? h("img.avatar", { src, alt: "", width: px, height: px, loading: "lazy", style: { width: px + "px", height: px + "px" }, onerror: (e: Event) => (e.target as HTMLImageElement).replaceWith(avatar("", name, px, opts)) })
    : opts.mark
      ? h("span.avatar.avatar-fallback.avatar-mark", { style: { width: px + "px", height: px + "px" }, "aria-hidden": "true" }, h("span.avatar-mark-x", "s"))
      : h("span.avatar.avatar-fallback", { style: { width: px + "px", height: px + "px", fontSize: Math.round(px / 2.4) + "px" } }, (name || "?")[0].toUpperCase());

  return { chip, segmented, toggle, select, numberInput, row, section, empty, spinner, stat, kbd, pageHead, pageBar, btn, iconBtn, avatar };
});
