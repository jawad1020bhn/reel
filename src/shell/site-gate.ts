/* shell.siteGate — shown before the app or library data loads, and again when
   the opening hours close while the app is in use (see shell.availability).
   The deployment passcode is numeric; keep it a string so leading zeros survive.
   With opening hours on, the gate says whether the library is open right now
   and answers the right passcode at the wrong time calmly — no shake, no
   "wrong passcode" — with a coarse idea of when it opens again. The right
   passcode entered seven times in a row (site.config.js `forceTries`) forces
   the door for a while; the count is shown from the second time on. */
XR.define("shell.siteGate", ["ui.dom", "ui.icons", "app.site"], function (dom: DomModule, icons: IconsModule, site: SiteModule) {
  "use strict";
  const h = dom.h;
  let el: HTMLElement | null = null, card: HTMLElement | null = null;
  let input: HTMLInputElement | null = null, msg: HTMLElement | null = null;
  let submitBtn: HTMLButtonElement | null = null, revealBtn: HTMLButtonElement | null = null;
  let sub: HTMLElement | null = null, note: HTMLElement | null = null;
  let release: ((ok: boolean) => void) | null = null, busy = false, mode = "enter", refreshTimer = 0;

  /* Coarse on purpose: enough to stop refreshing, not enough to plan around. */
  const AGAIN: Record<string, string> = { soon: "it opens again within the hour.", hours: "it opens again in a few hours.", today: "it opens again later today.", tomorrow: "it opens again tomorrow.", later: "it opens again in a few days." };
  const again = (s: SiteStatus | null): string => AGAIN[site.phase(s)] || AGAIN.later;
  function statusCopy(s: SiteStatus): { open: boolean; sub: string; note: string } {
    if (!site.scheduled()) return { open: true, sub: "Your library is one passcode away.", note: "Passcode required" };
    if (s.forced) return { open: true, sub: `Forced open for another ${Math.max(1, Math.ceil(s.remaining))} min. Your passcode works.`, note: "Open now" };
    if (s.open) return { open: true, sub: mode === "closed" ? "That window has ended — but the library is open again. Your passcode works." : "The library is open right now. Your passcode works.", note: "Open now" };
    return { open: false, sub: `${mode === "closed" ? "That window has ended" : "The library is closed right now"} — ${again(s)}`, note: "Closed right now" };
  }
  /** Keep the status line true while the gate is up: refresh on every change (and after sleep). */
  function refreshStatus(): void {
    clearTimeout(refreshTimer); refreshTimer = 0;
    if (!el || !sub) return;
    const s = site.status();
    const copy = statusCopy(s);
    sub.textContent = copy.sub;
    sub.classList.toggle("is-closed", !copy.open);
    if (note) { note.replaceChildren(icons.icon(copy.open ? "lock" : "clock", 13), copy.note); note.classList.toggle("is-closed", !copy.open); }
    if (!s.always && s.until) {
      const wait = Math.min(30 * 60000, Math.max(1000, s.until.getTime() - Date.now() + 500));
      refreshTimer = setTimeout(refreshStatus, wait);
    }
  }
  const onVisible = (): void => { if (!document.hidden) refreshStatus(); };

  function fail(text: string, { calm = false }: { calm?: boolean } = {}): void {
    if (!msg) return;
    msg.textContent = text;
    msg.classList.toggle("is-calm", calm);
    const field = input as HTMLInputElement;
    if (calm) { field.removeAttribute("aria-invalid"); return; }
    field.setAttribute("aria-invalid", "true");
    if (card) {
      const target = card;
      target.classList.remove("shake"); void target.offsetWidth;
      target.classList.add("shake");
      setTimeout(() => target.classList.remove("shake"), 450);
    }
  }

  function setBusy(value: boolean): void {
    busy = value;
    (input as HTMLInputElement).readOnly = value;
    (submitBtn as HTMLButtonElement).disabled = value;
    (revealBtn as HTMLButtonElement).disabled = value;
    (card as HTMLElement).setAttribute("aria-busy", String(value));
    (submitBtn as HTMLButtonElement).textContent = value ? "Opening library…" : "Enter library";
  }

  async function submit(): Promise<void> {
    if (busy || !input) return;
    const value = input.value;
    if (!/^[0-9]+$/.test(value)) {
      fail(value ? "Use numbers only (0–9)." : "Enter your passcode to continue.");
      input.focus();
      return;
    }
    const activeGate = el;
    setBusy(true);
    (msg as HTMLElement).textContent = "Checking passcode…";
    let verdict: SiteCheck;
    try { verdict = await site.check(value); }
    catch {
      if (el !== activeGate) return;
      setBusy(false);
      fail("Couldn't check your passcode. Please try again.");
      input.focus();
      return;
    }
    if (el !== activeGate) return;
    if (!verdict.ok) {
      setBusy(false);
      if (verdict.reason === "closed") {
        // The right passcode, again: say so briefly and count — the door gives way at `tries`.
        const streak = verdict.streak || 0, tries = verdict.tries || 0;
        if (streak > 1) fail(`Still closed — ${again(verdict.status)} (${streak} of ${tries})`, { calm: true });
        else fail(`That's the right passcode, but the library is closed right now — ${again(verdict.status)}`, { calm: true });
        refreshStatus();
        input.focus();
      } else {
        fail("That passcode isn't right. Try again.");
        input.focus(); input.select();
      }
      return;
    }
    if (el !== activeGate) return;
    input.value = "";
    const done = release; release = null;
    hide();
    done?.(true);
  }

  /** opts.reason = "closed" → the re-lock after a window ended ("Closing time."). */
  function show(opts: SiteGateOptions = {}): void {
    if (el) return;
    busy = false;
    mode = opts.reason === "closed" ? "closed" : "enter";
    input = h("input.site-input#site-passcode", {
      type: "password", name: "site-passcode", inputmode: "numeric", pattern: "[0-9]+",
      // Ask the browser/password manager not to offer saving or autofilling it.
      autocomplete: "off", autocapitalize: "off", spellcheck: "false",
      placeholder: "Enter passcode", "aria-describedby": "site-code-help site-message",
      oninput: () => {
        (input as HTMLInputElement).removeAttribute("aria-invalid");
        (msg as HTMLElement).textContent = "";
        (msg as HTMLElement).classList.remove("is-calm");
      },
    });
    revealBtn = h("button.site-reveal", {
      type: "button", "aria-label": "Show passcode", "aria-pressed": "false",
      onclick: () => {
        const field = input as HTMLInputElement, btn = revealBtn as HTMLButtonElement;
        const visible = field.type === "password";
        field.type = visible ? "text" : "password";
        btn.setAttribute("aria-label", visible ? "Hide passcode" : "Show passcode");
        btn.setAttribute("aria-pressed", String(visible));
        btn.replaceChildren(icons.icon(visible ? "eyeOff" : "eye", 20));
      },
    }, icons.icon("eye", 20));
    msg = h("p.site-msg#site-message", { "aria-live": "polite", "aria-atomic": "true" });
    submitBtn = h("button.site-submit", { type: "submit" }, "Enter library");
    const form = h("form.site-form", { noValidate: true, onsubmit: (e: Event) => { e.preventDefault(); void submit(); } },
      h("label.site-label", { htmlFor: "site-passcode" }, "Passcode"),
      h("div.site-field", input, revealBtn),
      h("p.site-help#site-code-help", site.hint() ? `Numbers only · Hint: ${site.hint()}` : "Numbers only. Your passcode stays hidden."),
      submitBtn, msg);
    sub = h("p.site-sub", { "aria-live": "polite" }, "Your library is one passcode away.");
    note = h("span.site-header-note", icons.icon("lock", 13), "Passcode required");
    card = h("section.site-card", { "aria-labelledby": "site-heading" },
      h("div.site-lock", { "aria-hidden": "true" }, icons.icon(mode === "closed" ? "clock" : "lock", 22)),
      h("h1.site-title#site-heading", mode === "closed" ? "Closing time." : "Welcome back."),
      sub, form);
    const brand = h("div.site-brand",
      h("span.site-wordmark", site.title()), h("span.site-edition", "PRIVATE CINEMA"));
    const intro = h("div.site-intro", { "aria-hidden": "true" },
      h("p.site-eyebrow", "SAVED BY YOU. JUST FOR YOU."),
      h("p.site-statement", "Good finds.", h("br"), "Great rewatches."),
      h("p.site-intro-note", "Your collection, ready when you are."));
    el = h("div.site-gate", { role: "dialog", "aria-modal": "true", "aria-labelledby": "site-heading", class: mode === "closed" ? "is-closing" : "" },
      h("header.site-header", brand, note),
      h("main.site-entry", intro, card),
      h("footer.site-footer", h("span", "YOUR COLLECTION. YOUR SPACE."), h("span", "SAVES")));
    // Keep keyboard focus inside the gate — and, when the app is running behind
    // it (re-lock), keep its shortcuts from reaching the document.
    el.addEventListener("keydown", (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key !== "Tab") return;
      const controls = [...(el as HTMLElement).querySelectorAll("input:not(:disabled), button:not(:disabled)")] as HTMLElement[];
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
    document.body.appendChild(el);
    document.documentElement.classList.add("is-site-gated");
    refreshStatus();
    document.addEventListener("visibilitychange", onVisible);
    el.tabIndex = -1;
    // Do not summon the mobile keyboard until the user taps the field.
    if (typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches) input.focus();
    else el.focus({ preventScroll: true });
  }

  function hide(): void {
    if (!el) return;
    const node = el; el = null; sub = null; note = null;
    clearTimeout(refreshTimer); refreshTimer = 0;
    document.removeEventListener("visibilitychange", onVisible);
    node.classList.add("out");
    document.documentElement.classList.remove("is-site-gated");
    setTimeout(() => node.remove(), 260);
  }

  /* Asked on every load: the unlock is never persisted, so there is nothing to
     check first. The promise settles only when the passcode has been accepted.
     shell.availability calls it again with { reason: "closed" } when a window ends. */
  /** The library is closed: a quiet notice, no passcode field, and a promise that
      never settles — so shell.app never boots and never fetches a dataset. */
  function showClosed(): void {
    if (el) return;
    mode = "closed-for-good";
    const card = h("section.site-card.site-card--closed", { "aria-labelledby": "site-heading" },
      h("div.site-lock", { "aria-hidden": "true" }, icons.icon("lock", 22)),
      h("h1.site-title#site-heading", "Closed."),
      h("p.site-sub", site.closedNotice()),
      h("p.site-help", "Nothing is loaded here any more. There is no passcode for this screen."));
    el = h("div.site-gate.is-closed-for-good", { role: "dialog", "aria-modal": "true", "aria-labelledby": "site-heading" },
      h("header.site-header", h("div.site-brand", h("span.site-wordmark", site.title())), h("span.site-header-note.is-closed", icons.icon("lock", 13), "Closed")),
      h("main.site-entry", h("div.site-intro", { "aria-hidden": "true" }, h("p.site-statement", "The end.")), card),
      h("footer.site-footer", h("span", "CLOSED BY ITS OWNER."), h("span", "SAVES")));
    el.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.appendChild(el);
    document.documentElement.classList.add("is-site-gated", "is-site-closed");
    el.tabIndex = -1; el.focus({ preventScroll: true });
    document.title = `${site.title()} — closed`;
  }

  async function ensure(opts: SiteGateOptions = {}): Promise<boolean | void> {
    if (site.isClosed()) { showClosed(); return new Promise(() => {}); }
    if (!site.applies()) return true;
    if (el && release) return new Promise((resolve) => { const prev = release; release = (v) => { prev?.(v); resolve(v); }; });
    show(opts);
    return new Promise((resolve) => { release = resolve; });
  }

  const isShown = (): boolean => !!el;
  return { ensure, show, showClosed, hide, isShown };
});
