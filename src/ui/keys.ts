/* ui.keys — keyboard shortcut manager with scopes and two-key chords ("g l").
   keys.bind(scope, "g l", handler, {desc}) ; keys.push(scope) / keys.pop(scope)
   Scope "global" is always active; the top-most pushed scope gets first dibs.
   Shortcuts are ignored while typing in inputs (except Escape). */
XR.define("ui.keys", ["ui.dom"], function (dom: DomModule) {
  "use strict";
  /** scope → combo → binding. The stack decides which scope answers first. */
  const scopes = new Map<string, Map<string, KeyBinding>>();
  const stack: string[] = ["global"];
  let pendingPrefix = "", pendingTimer = 0;

  const norm = (e: KeyboardEvent): string => {
    const mods = (e.ctrlKey || e.metaKey ? "mod+" : "") + (e.altKey ? "alt+" : "") + (e.shiftKey && e.key.length > 1 ? "shift+" : "");
    let k = e.key;
    if (k === " ") k = "space";
    else if (k.length === 1) k = k.toLowerCase(); else k = k.toLowerCase();
    return mods + k;
  };
  function bind(scope: string, combo: string, handler: (e: KeyboardEvent) => void, { desc = "", allowInInput = false }: { desc?: string; allowInInput?: boolean } = {}): () => void {
    if (!scopes.has(scope)) scopes.set(scope, new Map());
    scopes.get(scope)!.set(combo, { handler, desc, allowInInput });
    return () => scopes.get(scope)?.delete(combo);
  }
  function unbindScope(scope: string): void { scopes.delete(scope); }
  function push(scope: string): void { const i = stack.indexOf(scope); if (i >= 0) stack.splice(i, 1); stack.push(scope); }
  function pop(scope: string): void { const i = stack.indexOf(scope); if (i > 0) stack.splice(i, 1); }
  function lookup(combo: string, inInput: boolean): KeyBinding | null {
    for (let i = stack.length - 1; i >= 0; i--) {
      const m = scopes.get(stack[i]);
      const hit = m?.get(combo);
      if (hit && (!inInput || hit.allowInInput)) return hit;
    }
    return null;
  }
  function hasPrefix(prefix: string, inInput: boolean): boolean {
    for (const sc of stack) for (const [combo, v] of scopes.get(sc) || []) if (combo.startsWith(prefix + " ") && (!inInput || v.allowInInput)) return true;
    return false;
  }
  function onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    /* A modal owns the keyboard: typing, Enter and arrows belong to its fields. */
    if (document.documentElement.classList.contains("has-dialog")) return;
    const inInput = dom.isEditable(e.target as Element | null);
    const key = norm(e);
    if (pendingPrefix) {
      const chord = pendingPrefix + " " + key;
      pendingPrefix = ""; clearTimeout(pendingTimer);
      const hit = lookup(chord, inInput);
      if (hit) { e.preventDefault(); hit.handler(e); return; }
    }
    if (!inInput && hasPrefix(key, inInput)) { pendingPrefix = key; pendingTimer = setTimeout(() => { pendingPrefix = ""; }, 900); return; }
    const hit = lookup(key, inInput);
    if (hit) { e.preventDefault(); hit.handler(e); }
  }
  function start(target: Document | EventTarget = document): void { target.addEventListener("keydown", onKey as EventListener); }
  function list(): Array<{ scope: string; combo: string; desc: string }> { const out: Array<{ scope: string; combo: string; desc: string }> = []; for (const [scope, m] of scopes) for (const [combo, v] of m) if (v.desc) out.push({ scope, combo, desc: v.desc }); return out; }
  return { bind, unbindScope, push, pop, start, list, norm };
});
