/* infra.datasources — DataSourcesPort: the concrete ways JSON reaches the app.

   auto : <script src="data/posts.js"> injected at runtime (works on file://). Looks for
          window.XREELS_DATA, POSTS_DATA, POSTS, BOOKMARKS, xdashData. Falls back to
          fetch("data/x-posts.json") when running over http(s) — plus any continuation
          files data/x-posts2.json, data/x-posts3.json … up to x-posts24.json. Gaps are
          irrelevant: every number in the window is probed and every file that answers is
          read, whatever the numbering looks like. They are one library: the importer merges them by post id. A missing
          continuation file is normal, not an error.
   file : File/Blob (drag-drop or picker). Reads .json and .js (window.X = {...}).
   text : pasted text (the importer parses it; this is a pass-through for symmetry).
   url  : fetch(url) — http(s) only; blocked on file:// by the browser.
   reddit : fetch("data/r-posts.json") — the Reddit saved-posts export, read next to the
          X library on every boot. http(s) only, like data/x-posts.json. */
XR.define("infra.datasources", ["core.util"], function (util: UtilModule) {
  "use strict";
  const GLOBALS = ["XREELS_DATA", "POSTS_DATA", "POSTS", "BOOKMARKS", "xdashData", "DATA"];
  const isFile = (): boolean => typeof location !== "undefined" && location.protocol === "file:";
  const X_POSTS = "data/x-posts.json";
  /* How far the numbering is probed. A static server serves whatever is committed and
     cannot be asked what that is, so the only way to find a file is to try its name.
     The rule used to be "the first missing number ends the series", which meant
     data/x-posts5.json next to only the first file was never read: a single gap — an
     exporter that skipped a number, a dump deleted by hand — silently hid every file after
     it. There is no gap rule now. Every number in the window is probed, and every file
     that answers is part of the library, whatever the holes look like.

     The window is the whole cost: 23 extra requests, issued in parallel (a 404 is a cheap
     one-line answer and the files that do exist are cached by HTTP), and it does not grow
     with the number of files. Adding data/x-posts24.json means adding one number here. */
  const X_POSTS_MAX = 24;                                  // data/x-posts2.json … data/x-posts24.json
  const xPostsPath = (n: number): string => (n <= 1 ? X_POSTS : `data/x-posts${n}.json`);
  /** The text of a static JSON file, or null when it is absent/unreachable (404 is normal).
      `cache: default` lets the browser reuse its HTTP copy on a reload — the importer still
      fingerprints the bytes, so a stale cache can never silently change the library; a
      changed file simply fails the fingerprint and re-indexes. */
  async function fetchText(path: string): Promise<string | null> {
    try {
      const res = await fetch(path, { cache: shouldRevalidate() ? "no-store" : "default" });
      /* Keep the JSON as text until the importer checks its fingerprint. On a cache hit,
         this avoids parsing the full export just to discover that normalized posts exist. */
      if (res.ok) return await res.text();
    } catch { /* absent or unreachable */ }
    return null;
  }
  /* An explicit re-read from Settings must bypass the HTTP cache; a normal boot should use it. */
  let revalidate = false;
  const shouldRevalidate = (): boolean => revalidate;
  const setRevalidate = (on: boolean): void => { revalidate = !!on; };

  /** data/x-posts.json and its numbered continuations, in order. [] when none exists.
      The continuations are fetched in PARALLEL, so a whole library costs one round trip
      instead of one per file, and every file that exists in the window is kept — a missing
      number is not a terminator, so holes cannot hide the files behind them. */
  async function fetchXPosts(): Promise<DataSourcePart[]> {
    const rest = await Promise.all(
      Array.from({ length: X_POSTS_MAX - 1 }, (_, i) => fetchText(xPostsPath(i + 2))),
    );
    const out: DataSourcePart[] = [];
    for (let i = 0; i < rest.length; i++) {
      const body = rest[i];
      if (body == null) continue;                            // absent is normal; it ends nothing
      out.push({ text: body, label: xPostsPath(i + 2) });
    }
    const primary = await fetchText(X_POSTS);
    return primary == null ? out : [{ text: primary, label: X_POSTS }, ...out];
  }

  function findGlobal(): { name: string; value: unknown } | null {
    for (const g of GLOBALS) {
      const v = (window as unknown as Record<string, unknown>)[g];
      if (v && (typeof v === "object" || typeof v === "string")) return { name: g, value: v };
    }
    return null;
  }
  /** One adapter file, one <script> tag: concurrent import requests share the load. */
  const pendingInjects = new Map<string, Promise<{ ok: boolean; error: string | null }>>();
  /** Resolves {ok, error?}: a syntax error inside the file is captured via the window error event. */
  function injectScript(src: string): Promise<{ ok: boolean; error: string | null }> {
    /* The lazy feature bundle can have evaluated the same file already; a second
       classic-script evaluation throws inside XR.define, so the shared record wins. */
    if (util.isScriptLoaded(src)) return Promise.resolve({ ok: true, error: null });
    const pending = pendingInjects.get(src);
    if (pending) return pending;
    const promise = new Promise<{ ok: boolean; error: string | null }>((resolve) => {
      const s = document.createElement("script");
      const file = src.split("?")[0];
      let syntax: string | null = null;
      const onErr = (e: ErrorEvent) => { if (e && e.filename && String(e.filename).split("?")[0].endsWith(file)) { syntax = `${file}:${e.lineno || "?"} — ${e.message}`; e.preventDefault(); } };
      window.addEventListener("error", onErr, true);
      const done = (ok: boolean) => { window.removeEventListener("error", onErr, true); if (ok && !syntax) util.markScriptLoaded(src); s.remove(); resolve({ ok: ok && !syntax, error: syntax }); };
      s.src = src; s.async = true;
      s.onload = () => done(true);
      s.onerror = () => done(false);
      document.head.appendChild(s);
    });
    pendingInjects.set(src, promise);
    const clear = (): void => { if (pendingInjects.get(src) === promise) pendingInjects.delete(src); };
    promise.then(clear, clear);
    return promise;
  }

  /* Less common export formats are fetched only when an input needs them. Import routes
     also list these same modules in lazyFeatures, so opening Import pays the cost there. */
  const OPTIONAL_ADAPTERS: Array<[string, string]> = [
    ["core.adapters.twe", "src/core/adapters/twitter-web-exporter.js"],
    ["core.adapters.chrome-ext", "src/core/adapters/chrome-extension.js"],
    ["core.adapters.api-v2", "src/core/adapters/api-v2.js"],
    ["core.adapters.generic", "src/core/adapters/generic.js"],
  ];
  let adaptersPromise: Promise<void> | null = null;
  function ensureAdapters(): Promise<void> {
    if (!adaptersPromise) {
      adaptersPromise = (async () => {
        for (const [id, path] of OPTIONAL_ADAPTERS) {
          if (XR.has(id)) continue;
          const result = await injectScript(path);
          if (!result.ok) throw new Error(result.error || `Could not load export adapter ${path}.`);
        }
      })().catch((err) => { adaptersPromise = null; throw err; });
    }
    return adaptersPromise;
  }

  const auto: DataSource = {
    id: "auto", kind: "auto", label: "data/posts.js",
    available: () => typeof document !== "undefined",
    async load(): Promise<DataSourceResult | null> {
      let found = findGlobal();
      if (!found) {
        const r = await injectScript("data/posts.js?v=" + Date.now());
        if (r.error) throw new Error("data/posts.js could not be parsed (" + r.error + "). Check that it starts with `window.XREELS_DATA =` and ends with `;`.");
        if (r.ok) found = findGlobal();
      }
      if (found) {
        const value = found.value;
        return typeof value === "string" ? { text: value, label: "data/posts.js" } : { json: value, label: "data/posts.js" };
      }
      if (!isFile() && typeof fetch === "function") {
        const parts = await fetchXPosts();
        if (parts.length === 1) return { text: parts[0].text || "", label: parts[0].label || X_POSTS };
        if (parts.length > 1) return { parts, label: parts.map((p) => p.label).join(" + ") };
      }
      return null;
    },
  };

  const file: DataSource & { load(blob: File): Promise<DataSourceResult> } = {
    id: "file", kind: "file", label: "Upload",
    available: (): boolean => typeof FileReader !== "undefined",
    load(blob: File) {
      return new Promise<DataSourceResult>((resolve, reject) => {
        if (!blob) return reject(new Error("No file"));
        if (blob.size > 300 * 1024 * 1024) return reject(new Error("File is larger than 300 MB"));
        const reader = new FileReader();
        reader.onload = () => resolve({ text: String(reader.result || ""), label: blob.name || "Uploaded file" });
        reader.onerror = () => reject(reader.error || new Error("Could not read file"));
        reader.readAsText(blob);
      });
    },
  };

  const text: DataSource = { id: "text", kind: "text", label: "Paste", available: () => true, async load(str?: unknown): Promise<DataSourceResult> { return { text: String(str || ""), label: "Pasted JSON" }; } };

  const url: DataSource = {
    id: "url", kind: "url", label: "URL",
    available: (): boolean => !isFile() && typeof fetch === "function",
    async load(href?: unknown) {
      href = String(href ?? "");
      const res = await fetch(String(href), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      return { text: body, label: String(href) };
    },
  };

  /* The shared ledger is authoritative, not a browser-local hidden flag.
     Static/file copies use the ledger shipped with the deployment. When a
     configured API is unreachable we fail closed rather than show stale posts. */
  async function deletionRequest(options?: RequestInit): Promise<{ enabled?: boolean; deleted?: boolean; id?: string; deletedIds: string[]; error?: string } | null> {
    const res = await fetch("api/library", { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(options ? 65000 : 20000), ...options });
    if (!options && (res.status === 404 || res.status === 405 || (res.ok && !res.headers.get("content-type")?.includes("application/json")))) return null;
    let body: any;
    try { body = await res.json(); } catch { throw new Error("The library server returned an invalid response. Reload and try again."); }
    if (!res.ok) throw new Error(body.error || "The library server is unavailable. Try again.");
    if (!Array.isArray(body.deletedIds) || body.deletedIds.some((id: unknown) => typeof id !== "string")) throw new Error("The shared deletion list is invalid. Reload and try again.");
    return body;
  }
  async function deletionState(): Promise<{ enabled: boolean; deletedIds: string[] }> {
    const shipped: string[] = Array.isArray(window.XREELS_DELETED_IDS) ? window.XREELS_DELETED_IDS : [];
    if (isFile()) return { enabled: false, deletedIds: shipped };
    let state;
    try { state = await deletionRequest(); }
    catch (err) { throw new Error("Could not check shared deletions. " + (err as Error).message); }
    return { enabled: !!state?.enabled, deletedIds: [...new Set([...shipped, ...(state?.deletedIds || [])])] };
  }
  async function deletePost(id: string, password: string) {
    if (isFile()) throw new Error("Permanent deletion requires the hosted app. See README.md §6.");
    const result = await deletionRequest({ method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, password }) });
    if (!result?.deleted || result.id !== id || !result.deletedIds.includes(id)) throw new Error("The server did not confirm deletion. Nothing was removed locally.");
    return result;
  }

  const reddit: DataSource = {
    id: "reddit", kind: "reddit", label: "data/r-posts.json",
    available: (): boolean => !isFile() && typeof fetch === "function",
    async load() {
      try {
        const res = await fetch("data/r-posts.json", { cache: "no-store" });
        // A missing file is normal (no Reddit export yet), so it is reported as absent, not as an error.
        if (res.ok) return { text: await res.text(), label: "data/r-posts.json" };
      } catch { /* absent or unreachable */ }
      return null;
    },
  };

  const list: DataSource[] = [auto, file as DataSource, text, url, reddit];
  return { get: (kind: string) => list.find((s) => s.kind === kind || s.id === kind) || null, all: (): DataSource[] => list.slice(), GLOBALS, X_POSTS, X_POSTS_MAX, xPostsPath, fetchXPosts, setRevalidate, ensureAdapters, deletionState, deletePost, clearGlobals: (): void => { for (const g of GLOBALS) try { delete (window as unknown as Record<string, unknown>)[g]; } catch { /* non-configurable */ } } };
});
