/* ui.menu — popover menus anchored to an element or a pointer position.
   menu.open(anchorOrEvent, [{label, icon, run, danger, disabled, checked, sep}]) */
XR.define("ui.menu", ["ui.dom", "ui.icons", "ui.overlayHistory", "core.i18n"], function (dom: DomModule, icons: IconsModule, overlay: OverlayHistoryModule, i18n: I18nModule) {
  /* On touch devices / narrow screens the menu renders as a bottom sheet (native-app feel). */
  "use strict";
  let currentBackdrop: HTMLElement | null = null;
  const isSheetMode = (): boolean => document.documentElement.dataset.touch === "on" || innerWidth <= 700;
  let current: HTMLElement | null = null;
  let trigger: Element | null = null;
  let onClosed: (() => void) | null = null;
  let historyEntry: OverlayEntry | null = null;
  function close(): void {
    const restore = current?.contains(document.activeElement);
    const previousTrigger = trigger, callback = onClosed;
    trigger = null; onClosed = null;
    if (currentBackdrop) { currentBackdrop.remove(); currentBackdrop = null; }
    if (current) {
      /* Let the sheet play its exit before it is removed: `.is-closing` swaps the
         transition to the accelerating curve. Removed on animationend with a timer
         fallback, because a removed-before-it-animates node is a hard cut — which
         is exactly what a native sheet never does. */
      const dying = current;
      current = null;
      const drop = () => { try { dying.remove(); } catch { /* already gone */ } };
      /* read the switches inline: `reduced` is declared further down this closure,
         so calling it from close() would hit the temporal dead zone. */
      const motionOff = document.documentElement.dataset.motion === "reduce"
        || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
      if (dying.classList.contains("menu-sheet") && !motionOff) {
        dying.classList.add("is-closing");
        dying.addEventListener("animationend", (e: AnimationEvent) => {
          /* descendant animations bubble here too (a menu item, a spinner); only the
             sheet's own exit should remove the node */
          if (e.target === dying && e.animationName === "sheet-out") drop();
        });
        /* Fallback for a stalled animation, not the normal path. Must outlast the
           animation (--dur-3 = 250ms) or every close becomes the cut this replaced. */
        setTimeout(drop, 420);
      } else drop();
    }
    if (historyEntry) { overlay.release(historyEntry); historyEntry = null; }
    document.removeEventListener("pointerdown", onDoc, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", close);
    window.removeEventListener("scroll", close, true);
    callback?.();
    if (restore && previousTrigger instanceof HTMLElement && previousTrigger.isConnected) previousTrigger.focus({ preventScroll: true });
  }
  function onDoc(e: Event): void { if (current && !current.contains(e.target as Node)) close(); }
  function onKey(e: KeyboardEvent): void {
    if (!current) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    const items = [...current.querySelectorAll(".menu-item:not([disabled])")] as HTMLElement[];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Tab") {
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    } else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  }
  /* Sheets close by dragging their head down, the page dimming in step.
     Pointer events cover touch, pen and mouse; a short flick counts too. */
  function attachSheetDrag(sheet: HTMLElement, handle: HTMLElement, backdrop: HTMLElement): void {
    let pointerId: number | null = null, startY = 0, dy = 0, startedAt = 0;
    const reduced = (): boolean => document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const settle = (dismiss: boolean): void => {
      if (pointerId === null) return;
      pointerId = null;
      handle.classList.remove("is-dragging");
      sheet.classList.remove("is-dragging");
      if (dismiss) {
        /* One exit, not two. The sheet is already at the finger; hand that offset to
           close(), whose .is-closing animation starts there and accelerates away. Running
           a separate 170ms transition first meant the sheet slid down, then re-entered the
           close animation from the top, then cut — three steps where there is one. */
        backdrop.style.transition = reduced() ? "none" : "opacity var(--dur-1) linear";
        backdrop.style.opacity = "0";
        sheet.style.setProperty("--drag-y", `${dy}px`);
        close();
      } else {
        sheet.style.transition = "";
        backdrop.style.transition = "";
        sheet.style.transform = "";
        sheet.style.opacity = "";
        backdrop.style.opacity = "";
      }
      dy = 0;
    };
    handle.addEventListener("pointerdown", (e: PointerEvent) => {
      if (!e.isPrimary || (e.button !== undefined && e.button !== 0)) return;
      if ((e.target as Element).closest("button, a, input, select, textarea")) return;
      pointerId = e.pointerId; startY = e.clientY; dy = 0; startedAt = performance.now();
      handle.classList.add("is-dragging");
      sheet.classList.add("is-dragging");
      try { handle.setPointerCapture(pointerId); } catch { /* synthetic pointers */ }
    });
    handle.addEventListener("pointermove", (e: PointerEvent) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      dy = Math.max(0, e.clientY - startY);
      if (dy > 0 && e.cancelable) e.preventDefault();
      sheet.style.transform = `translateY(${dy}px)`;
      backdrop.style.opacity = String(Math.max(0, 1 - dy / Math.max(160, sheet.offsetHeight * 0.9)));
    });
    const release = (e: PointerEvent): void => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const speed = dy / Math.max(1, performance.now() - startedAt);
      settle(dy > Math.min(132, sheet.offsetHeight * 0.32) || speed > 0.55);
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", () => settle(false));
  }

  function open(anchor: Element | MouseEvent | null, items: (MenuItem | null)[], { title = "", align = "start", className = "", onClose = null }: MenuOpenOptions = {}): MenuHandle {
    close();
    trigger = anchor instanceof Element ? anchor : document.activeElement;
    onClosed = onClose;
    const sheet = isSheetMode();
    const el = dom.h("div.menu", { role: "menu", class: (sheet ? "menu-sheet " : "") + className, "aria-label": title ? i18n.t(title) : i18n.t("Actions") });
    let dragArea: HTMLElement | null = null;
    if (sheet) {
      /* The grip is a handle, not decoration: the whole head drags the sheet. */
      const area: HTMLElement = dom.h("div.sheet-drag", dom.h("div.sheet-grip"));
      dragArea = area;
      if (title) area.appendChild(dom.h("div.menu-title", i18n.t(title)));
      el.appendChild(dragArea as HTMLElement);
    }
    for (const it of items) {
      if (!it) continue;
      if (it.sep) { el.appendChild(dom.h("div.menu-sep")); continue; }
      el.appendChild(dom.h("button.menu-item", { role: "menuitem", class: (it.danger ? "danger " : "") + (it.checked ? "checked" : ""), disabled: !!it.disabled, onclick: (e: Event) => { e.stopPropagation(); close(); it.run?.(e); } },
        it.icon ? icons.icon(it.icon, 16) : dom.h("span.menu-icon-gap"),
        dom.h("span.menu-label", i18n.t(it.label || "")),
        it.hint ? dom.h("span.menu-hint", i18n.t(it.hint)) : null,
        it.checked ? icons.icon("check", 14) : null));
    }
    if (sheet) {
      /* Sheets get a labelled exit at the end, the way a native action sheet does:
         drag and backdrop are gestures, this is the explicit way out. */
      el.appendChild(dom.h("div.menu-sep"));
      el.appendChild(dom.h("button.menu-item.menu-cancel", { role: "menuitem", onclick: (e: Event) => { e.stopPropagation(); close(); } },
        icons.icon("x", 16), dom.h("span.menu-label", i18n.t("Cancel"))));
    }
    let backdrop: HTMLElement | null = null;
    if (sheet) { backdrop = dom.h("div.sheet-backdrop", { onclick: close }); document.body.appendChild(backdrop); }
    document.body.appendChild(el);
    current = el; currentBackdrop = backdrop;
    historyEntry = overlay.register(close);
    if (sheet) {
      attachSheetDrag(el, dragArea as HTMLElement, backdrop as HTMLElement);
      requestAnimationFrame(() => {
        if (current !== el) return;
        el.classList.add("in"); (backdrop as HTMLElement).classList.add("in");
        (el.querySelector(".menu-item:not([disabled])") as HTMLElement | null)?.focus({ preventScroll: true });
      });
      setTimeout(() => { if (current !== el) return; document.addEventListener("keydown", onKey, true); }, 0);
      return { el, close };
    }
    // position
    let x: number, y: number;
    if (anchor && typeof (anchor as MouseEvent).clientX === "number") { x = (anchor as MouseEvent).clientX; y = (anchor as MouseEvent).clientY; }
    else if (anchor instanceof Element) { const r = anchor.getBoundingClientRect(); x = align === "end" ? r.right : r.left; y = r.bottom + 4; if (align === "end") x -= el.offsetWidth; }
    else { x = innerWidth / 2 - el.offsetWidth / 2; y = innerHeight / 2 - el.offsetHeight / 2; }
    const w = el.offsetWidth, hgt = el.offsetHeight;
    x = Math.max(8, Math.min(x, innerWidth - w - 8));
    y = Math.max(8, Math.min(y, innerHeight - hgt - 8));
    el.style.left = x + "px"; el.style.top = y + "px";
    requestAnimationFrame(() => { if (current !== el) return; el.classList.add("in"); (el.querySelector(".menu-item:not([disabled])") as HTMLElement | null)?.focus({ preventScroll: true }); });
    setTimeout(() => { if (current !== el) return; document.addEventListener("pointerdown", onDoc, true); document.addEventListener("keydown", onKey, true); window.addEventListener("resize", close); window.addEventListener("scroll", close, true); }, 0);
    return { el, close };
  }
  return { open, close, get isOpen(): boolean { return !!current; } };
});
