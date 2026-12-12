/* ui.dom — tiny DOM toolkit: h() hyperscript, formatting helpers, event helpers.
   No framework: the app renders real elements and keeps references. */
XR.define("ui.dom", ["core.util"], function (util: UtilModule) {
  "use strict";

  /** h("div.card.active#main", { onclick, dataset:{}, style:{}, attrs… }, ...children).
      Children are Node | string | number | null | false | array, flattened. */
  function h(spec: string, props?: DomProps | DomChild | DomChild[] | null, ...children: DomChild[]): HTMLElement {
    /* h("div", "text") and h("div", childEl) are legal: a non-plain-object second argument
       is a child, not props. */
    if (props && (props instanceof Node || typeof props !== "object" || Array.isArray(props))) { children.unshift(props as DomChild); props = null; }
    const attrs = props as DomProps | null;
    const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
    const el = document.createElement(m[1] || "div");
    if (m[2]) for (const part of m[2].match(/[.#][\w-]+/g) || []) { if (part[0] === ".") el.classList.add(part.slice(1)); else el.id = part.slice(1); }
    if (attrs) applyProps(el, attrs);
    append(el, children);
    return el;
  }
  function applyProps(el: HTMLElement, props: DomProps): void {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class" || k === "className") { for (const c of String(v).split(/\s+/)) if (c) el.classList.add(c); }
      else if (k === "style" && typeof v === "object") { for (const [sk, sv] of Object.entries(v as Record<string, string>)) { if (sv == null) continue; if (sk.startsWith("--")) el.style.setProperty(sk, sv); else (el.style as any)[sk] = sv; } }
      else if (k === "dataset") Object.assign(el.dataset, v as Record<string, string>);
      else if (k === "html") el.innerHTML = v as string;
      else if (k === "text") el.textContent = v as string;
      else if (k === "ref") (v as (el: HTMLElement) => void)(el);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === "aria") { for (const [ak, av] of Object.entries(v as Record<string, string>)) el.setAttribute("aria-" + ak, av); }
      else if (k in el && typeof (el as any)[k] !== "object" && k !== "list" && k !== "form") { try { (el as any)[k] = v; } catch { el.setAttribute(k, String(v)); } }
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  function append(el: Element | DocumentFragment, children: DomChild[]): Element | DocumentFragment {
    for (const c of children) {
      if (c === null || c === undefined || c === false || c === true) continue;
      if (Array.isArray(c)) append(el, c);
      else if (c instanceof Node) el.appendChild(c);
      else el.appendChild(document.createTextNode(String(c)));
    }
    return el;
  }
  const frag = (...children: DomChild[]): DocumentFragment => append(document.createDocumentFragment(), children) as DocumentFragment;
  function clear<T extends Element>(el: T): T { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function replace(el: Element, ...children: DomChild[]): Element | DocumentFragment { clear(el); return append(el, children); }
  function on(target: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions | boolean): () => void { target.addEventListener(type, fn, opts); return () => target.removeEventListener(type, fn, opts); }
  /** Event delegation: on(parent, "click", "[data-action]", (e, matchedEl) => …) */
  function delegate(parent: Element, type: string, selector: string, fn: (e: Event, matched: Element) => void, opts?: AddEventListenerOptions | boolean): () => void {
    return on(parent, type, (e) => { const t = e.target instanceof Element ? e.target.closest(selector) : null; if (t && parent.contains(t)) fn(e, t); }, opts);
  }
  const escape = (s: unknown): string =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

  /* ----------------------------------------------------------- formats -- */
  const nf = typeof Intl !== "undefined" ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }) : null;
  const compact = (n: number | null | undefined): string => (n == null ? "" : nf ? nf.format(n) : String(n));
  function duration(sec: number): string {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }
  function hours(sec: number): string { const h = sec / 3600; return h >= 10 ? `${Math.round(h)} h` : h >= 1 ? `${h.toFixed(1)} h` : `${Math.round(sec / 60)} min`; }
  function relative(ts: number | null | undefined, now: number = Date.now()): string {
    if (!ts) return "";
    const d = Math.round((now - ts) / 1000);
    if (d < 60) return "just now";
    if (d < 3600) return `${Math.floor(d / 60)}m ago`;
    if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
    if (d < 86400 * 30) return `${Math.floor(d / 86400)}d ago`;
    if (d < 86400 * 365) return `${Math.floor(d / (86400 * 30))}mo ago`;
    return `${Math.floor(d / (86400 * 365))}y ago`;
  }
  const dateFmt = typeof Intl !== "undefined" ? new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }) : null;
  const date = (ts: number | null | undefined): string => (ts ? (dateFmt ? dateFmt.format(new Date(ts)) : new Date(ts).toDateString()) : "");
  const dateTimeFmt = typeof Intl !== "undefined" ? new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
  const dateTime = (ts: number | null | undefined): string => (ts ? (dateTimeFmt ? dateTimeFmt.format(new Date(ts)) : new Date(ts).toLocaleString()) : "");
  function bytes(n: number): string { if (!n) return "0 B"; const u = ["B", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return `${n.toFixed(i ? 1 : 0)} ${u[i]}`; }
  function greeting(d: Date = new Date()): string { const hr = d.getHours(); return hr < 5 ? "Night owl" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening"; }

  /** Linkify @mentions, #hashtags and URLs in post text into a fragment. */
  function richText(text: string, { onTag, onUser }: { onTag?(tag: string): void; onUser?(user: string): void } = {}): DocumentFragment {
    const out = document.createDocumentFragment();
    const re = /(https?:\/\/[^\s]+)|([@#][\p{L}\p{N}_]+)/gu;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const hit = m;
      if (m.index > last) out.appendChild(document.createTextNode(text.slice(last, m.index)));
      if (m[1]) out.appendChild(h("a", { href: m[1], target: "_blank", rel: "noopener noreferrer", class: "link" }, util.truncate(m[1].replace(/^https?:\/\//, ""), 40)));
      else {
        const isTag = m[2][0] === "#";
        const a = h("a", { href: "#", class: "link link-" + (isTag ? "tag" : "user"), onclick: (e: Event) => { e.preventDefault(); (isTag ? onTag : onUser)?.(hit[2].slice(1)); } }, hit[2]);
        out.appendChild(a);
      }
      last = re.lastIndex;
    }
    if (last < text.length) out.appendChild(document.createTextNode(text.slice(last)));
    return out;
  }

  /** requestAnimationFrame-throttled callback. */
  function rafThrottle<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void { let id = 0, args: A; return (...a: A) => { args = a; if (!id) id = requestAnimationFrame(() => { id = 0; fn(...args); }); }; }
  const isEditable = (el: Element | null): boolean => !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

  return { h, frag, clear, replace, append, on, delegate, escape, compact, duration, hours, relative, date, dateTime, bytes, greeting, richText, rafThrottle, isEditable };
});
