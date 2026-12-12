/* app.activity — everything the user *does* to the archive: seen, starred,
   hidden, playback progress, collections, saved views. Kept separate from the
   dataset so re-importing posts never loses a star.

   Storage layout (one document, debounced writes):
     { seen: {postId: ms}, starred: {postId: ms}, hidden: {postId: ms},
       progress: {mediaId: {t, d, at}}, collections: [{id, name, createdAt, ids: []}],
       views: [{name, spec, createdAt}], opens: {postId: count}, creators: {username: score},
       dwell: {postId: {t: seconds, n: visits, s: quick skips, at: ms}},
       history: [{id, at, ms, ratio}], deck: {ids: [postId…], seed, at} }

   `dwell` and `deck` are the learning signals the smart shuffle reads: how long a post
   actually held the user (versus a sub-second swipe past), and which deck was dealt last,
   so the next shuffle does not open with the same handful of posts. Both are written
   silently (no ACTIVITY_CHANGED event): they are ranking input, not user-visible state. */
XR.define("app.activity", ["app.ports.storage", "core.events", "core.domain.events", "core.util"], function (storage: StoragePort, events: { bus: EventBus }, EV: EventsModule, util: UtilModule) {
  "use strict";
  const KEY = "xreels.activity.v1";
  const EMPTY = (): ActivityData => ({ seen: {}, starred: {}, hidden: {}, progress: {}, collections: [], views: [], opens: {}, creators: {}, unavailable: {}, notes: {}, dwell: {}, creatorDwell: {}, creatorsAt: {}, history: [], deck: null });

  let data: ActivityData = EMPTY();
  let dirty = false;
  /* Silent writes (dwell, deck) batch for longer than user actions so scrolling a
     Watch feed does not hit storage on every swipe. */
  let quietTimer = 0;
  const flushQuiet = () => {
    clearTimeout(quietTimer); quietTimer = 0;
    if (!dirty) return;
    dirty = false;
    storage.set(KEY, data).catch((err) => console.warn("[activity] persist failed", err));
  };
  const persist = util.debounce(() => {
    if (!dirty) return;
    dirty = false;
    storage.set(KEY, data).catch((err) => console.warn("[activity] persist failed", err));
  }, 400);
  /** Ranking input only: saved in the background, no ACTIVITY_CHANGED, no re-render. */
  function quiet(): void {
    dirty = true;
    persist();
    if (!quietTimer) quietTimer = setTimeout(flushQuiet, 3000);
  }
  function touch(kind: string, ids: string[] | string): void {
    dirty = true; persist();
    events.bus.emit(EV.ACTIVITY_CHANGED, { kind, ids: Array.isArray(ids) ? ids : [ids] });
  }

  async function load(): Promise<ActivityData> {
    try {
      const stored = await storage.get(KEY);
      if (stored && typeof stored === "object") data = { ...EMPTY(), ...stored };
    } catch (err) { console.warn("[activity] load failed", err); }
    /* One-time reset. Reddit saves are new in this release, so any "unavailable" mark on a
       Reddit save (id "t3_…") was written by a health check while Reddit's images were still
       blocked by the content policy. Clear those marks once; a later check re-marks real dead ones. */
    /* Older activity documents predate the learned signals: give them the new maps and
       trim the dwell table so a restored backup cannot blow past the ceiling. */
    for (const key of ["dwell", "creatorDwell", "creatorsAt"] as const) if (!data[key] || typeof data[key] !== "object") (data as any)[key] = {};
    if (!Array.isArray(data.history)) data.history = [];
    pruneDwell();
    if (data.redditMarksReset !== "v3") {
      for (const id of Object.keys(data.unavailable || {})) if (String(id).startsWith("t3_")) delete data.unavailable[id];
      data.redditMarksReset = "v3";
      dirty = true; persist();
    }
    return data;
  }

  /* ----------------------------------------------------------------- seen -- */
  const isSeen = (id: string): boolean => !!data.seen[id];
  function markSeen(id: string, on: boolean = true): void {
    if (!!data.seen[id] === on) return;
    if (on) data.seen[id] = Date.now(); else delete data.seen[id];
    touch("seen", id);
  }
  /** Called when a post is opened; feeds "Jump back in" affinity. */
  function noteOpen(post: Post): void {
    if (!post) return;
    data.opens[post.id] = (data.opens[post.id] || 0) + 1;
    const u = post.author?.username;
    if (u) { data.creators[u] = (data.creators[u] || 0) + 1; data.creatorsAt[u] = Date.now(); }
    markSeen(post.id, true);
  }
  const creatorAffinity = (): Map<string, number> => new Map(Object.entries(data.creators));
  /** Post ids opened most recently (newest first); falls back to most-opened when no timestamps exist. */
  const recentOpens = (n: number = 12): string[] => Object.entries(data.opens).sort((a, b) => (data.seen[b[0]] || 0) - (data.seen[a[0]] || 0) || b[1] - a[1]).slice(0, n).map(([id]) => id);

  /* ------------------------------------------------------------- starred -- */
  const isStarred = (id: string): boolean => !!data.starred[id];
  function toggleStar(id: string, on: boolean = !data.starred[id]): boolean {
    if (on) data.starred[id] = Date.now(); else delete data.starred[id];
    touch("star", id);
    return on;
  }
  const starredAt = (id: string): number => data.starred[id] || 0;

  /* -------------------------------------------------------------- hidden -- */
  const isHidden = (id: string): boolean => !!data.hidden[id];
  function toggleHidden(id: string, on: boolean = !data.hidden[id]): boolean {
    if (on) data.hidden[id] = Date.now(); else delete data.hidden[id];
    touch("hide", id);
    return on;
  }

  /* --------------------------------------------------------- unavailable -- */
  /* The poster-only health marks. Still read by the catalog, the search syntax and Insights,
     but nothing writes them any more: app.health was removed when the Unreachable page took
     over, because a checker that only loads the thumbnail cannot tell a dead clip from a
     dead poster — and marking a clip dead on one failed image is worse than not checking.
     Kept, not deleted, so an existing install's marks and the :unavailable query still mean
     something; clearUnavailable() is still reachable from the console. */
  const isUnavailable = (id: string): boolean => !!data.unavailable[id];
  function markUnavailable(ids: string[], on: boolean = true): void {
    const list = Array.isArray(ids) ? ids : [ids];
    for (const id of list) { if (on) data.unavailable[id] = Date.now(); else delete data.unavailable[id]; }
    if (list.length) touch("unavailable", list);
  }
  const unavailableIds = (): string[] => Object.keys(data.unavailable);
  function clearUnavailable(): void { const ids = unavailableIds(); data.unavailable = {}; if (ids.length) touch("unavailable", ids); }

  /* ------------------------------------------------------ dwell signals -- */
  /* One visit = one post becoming the active cell in a player surface. A visit that
     ends before QUICK_MS (or that only reached a third of a clip) counts as a skip:
     the post was dealt and immediately swiped past. That is the strongest negative
     signal we have, and it is what the smart shuffle learns from. */
  const QUICK_MS = 1200;
  /* A library of thousands is watched one post at a time: without a ceiling the dwell map
     would grow for ever and every save would carry it to storage. Past DWELL_MAX the least
     recently watched entries are dropped, so the shuffle keeps remembering what matters —
     what you watched lately — and the document stays small. */
  const DWELL_MAX = 2000;
  function pruneDwell(): void {
    const ids = Object.keys(data.dwell);
    if (ids.length <= DWELL_MAX) return;
    ids.sort((a, b) => (data.dwell[a].at || 0) - (data.dwell[b].at || 0));
    for (const id of ids.slice(0, ids.length - DWELL_MAX)) delete data.dwell[id];
  }
  /* The same visit is also banked against its creator: one account's posts being swiped
     past again and again is a signal about the account, not just about those posts. */
  function noteDwell(id: string, ms: number, { ratio = 0, creator = "" }: { ratio?: number; creator?: string } = {}): void {
    if (!id || !(ms > 0)) return;
    const secs = Math.round(Math.min(ms, 36e5) / 100) / 10;      // seconds, 1 decimal, max 1 h
    const skip = ms < QUICK_MS && ratio < 0.33;
    const entry = data.dwell[id] || { t: 0, n: 0, s: 0, at: 0 };
    entry.t += secs; entry.n += 1; entry.at = Date.now();
    if (skip) entry.s += 1;
    data.dwell[id] = entry;
    if (creator) {
      const c = (data.creatorDwell[creator] as DwellEntry) || { t: 0, n: 0, s: 0, at: 0 };
      c.t += secs; c.n += 1; c.at = Date.now();
      if (skip) c.s += 1;
      data.creatorDwell[creator] = c;
    }
    noteHistory(id, ms, ratio);
    pruneDwell();
    quiet();
  }
  /* ---------------------------------------------------------- history -- */
  /* Dwell answers "how much did this post hold me?" — a number the shuffle reads.
     History answers the question a person asks: *when* did I watch this, and what was
     I doing? It is an append-only log (oldest → newest) of played visits, so a post
     watched three times leaves three marks, not one bigger number. Kept local, and
     bounded at HISTORY_MAX so a year of scrolling stays a few hundred KB. */
  const HISTORY_MAX = 800;
  function noteHistory(id: string, ms: number, ratio: number): void {
    data.history.push({ id, at: Date.now(), ms: Math.round(Math.min(ms, 36e5)), ratio: Math.round(Math.min(1, Math.max(0, ratio || 0)) * 100) / 100 });
    if (data.history.length > HISTORY_MAX) data.history.splice(0, data.history.length - HISTORY_MAX);
  }
  /** The log, newest first, as copies — the page and the strip both read this. */
  const history = (n: number = HISTORY_MAX): HistoryEntry[] => data.history.slice(-Math.max(1, n)).reverse().map((e) => ({ ...e }));
  /** One entry per post, newest visit only: "what did I watch last", not "how often". */
  function recentWatches(n: number = 20): HistoryEntry[] {
    const out = [], seen = new Set();
    for (let i = data.history.length - 1; i >= 0 && out.length < n; i--) {
      const e = data.history[i];
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push({ ...e });
    }
    return out;
  }
  const historyOf = (id: string): HistoryEntry[] => data.history.filter((e) => e.id === id).map((e) => ({ ...e }));
  /** Clearing is a destructive act on a page the user is looking at: hand the log back
      so the toast can put it in place again, exactly. */
  function clearHistory(): HistoryEntry[] | null {
    const removed = data.history.slice();
    if (!removed.length) return null;
    data.history = [];
    touch("history", removed.map((e) => e.id));
    return removed;
  }
  function restoreHistory(list: HistoryEntry[]): boolean {
    if (!Array.isArray(list) || !list.length) return false;
    data.history = list.slice().sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-HISTORY_MAX);
    touch("history", data.history.map((e) => e.id));
    return true;
  }
  const dwellOf = (id: string): DwellEntry | null => data.dwell[id] || null;
  /** Mean seconds + skip rate for a post, or null when it has never been seen in a player. */
  function dwellStats(id: string): { mean: number; visits: number; skips: number; skipRate: number; at: number } | null {
    const e = data.dwell[id];
    if (!e || !e.n) return null;
    return { mean: e.t / e.n, visits: e.n, skips: e.s, skipRate: e.n ? e.s / e.n : 0, at: e.at || 0 };
  }
  /** 0–1: how much this post actually held attention (mean dwell ÷ target, skips subtracted). */
  function attentionOf(id: string, target: number = 6): number {
    const s = dwellStats(id);
    if (!s) return 0;
    const hold = Math.min(1, s.mean / Math.max(1, target));
    /* a post that was only ever skipped has nothing to hold on to: floor it at 0 */
    return s.skipRate >= 1 ? 0 : util.clamp(hold * (1 - 0.75 * s.skipRate), 0, 1);
  }

  /* --------------------------------------------------- creator signal -- */
  /* Two things shape a creator's pull, and neither existed before:
       · opens decay with a 90-day half-life, so an account you binged last year stops
         dominating the deck (a one-off click is not a standing preference);
       · being swiped past counts against it, so an account you keep skipping drops below
         neutral even though you have opened it a few times.
     Returns a signed score (roughly -3 … +15); core.query.engine maps it to a multiplier. */
  const CREATOR_HALF_LIFE_DAYS = 90;
  function creatorSignalOf(user: string, now: number = Date.now()): number {
    if (!user) return 0;
    const opens = data.creators[user] || 0;
    const last = data.creatorsAt?.[user] || 0;
    const ageDays = last ? Math.max(0, (now - last) / 864e5) : 0;
    const decay = opens ? Math.pow(0.5, ageDays / CREATOR_HALF_LIFE_DAYS) : 0;
    const d = data.creatorDwell?.[user];
    /* Count the skips, do not just take their rate: being dealt twenty posts and swiping
       past eighteen is a stronger statement than being dealt two and skipping one, and a
       rate alone can never outweigh a pile of old opens. */
    const skips = d?.s || 0;
    return opens * decay - 1.2 * skips;
  }
  /** Creators the shuffle currently trusts (signed score > 0), for Insights and debug. */
  function creatorSignals(limit: number = 8): Array<{ user: string; score: number; opens: number } & Partial<DwellEntry>> {
    const users = new Set([...Object.keys(data.creators || {}), ...Object.keys(data.creatorDwell || {})]);
    return [...users]
      .map((user) => ({ user, score: creatorSignalOf(user), opens: data.creators[user] || 0, ...(data.creatorDwell?.[user] || {}) }))
      .filter((x) => x.score !== 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /* ------------------------------------------------------------ quality -- */
  /**
   * Is the deck actually working? These three numbers answer that without tracking
   * anything new — they are derived from the dwell table and the last deck:
   *   firstTen  mean attention (0–1) of the posts that opened recent decks — the ones
   *             the user judges the shuffle by;
   *   skips     share of visits that were swiped past in under a second;
   *   reached   how far into the last deck the user got before leaving (0–1).
   * Everything is local; nothing leaves the browser.
   */
  function quality(): QualityStats {
    const ids = Object.keys(data.dwell || {});
    let visits = 0, skips = 0, sum = 0, counted = 0;
    for (const id of ids) {
      const s = dwellStats(id);
      if (!s) continue;
      visits += s.visits; skips += s.skips;
      const a = attentionOf(id);
      if (a > 0) { sum += a; counted++; }
    }
    const deck = data.deck;
    let firstTen: number | null = null;
    if (deck?.ids?.length) {
      const head = deck.ids.slice(0, 10).map((id) => attentionOf(id)).filter((a) => a > 0);
      if (head.length) firstTen = head.reduce((x, y) => x + y, 0) / head.length;
    }
    return {
      firstTen,
      meanAttention: counted ? sum / counted : null,
      skipRate: visits ? skips / visits : 0,
      visits,
      reached: deck ? Math.min(1, (deck.reached || 0) / Math.max(1, deck.size || deck.ids.length)) : null,
      deckAt: deck?.at || 0,
    };
  }

  /* -------------------------------------------------------- deck memory -- */
  /* The last deck handed to a player surface. The smart shuffle uses its opening to
     avoid dealing the same first posts again, and the Library uses it to know what it
     already showed this session. Kept to DECK_KEEP ids so it stays a few KB. */
  const DECK_KEEP = 60;
  function rememberDeck(seed: number, ids: string[], { reached = 0 }: { reached?: number } = {}): void {
    if (!Array.isArray(ids) || !ids.length) return;
    data.deck = { seed: seed >>> 0, at: Date.now(), ids: ids.slice(0, DECK_KEEP), size: ids.length, reached };
    quiet();
  }
  /** How far into the current deck the user has scrolled (cheap: written with the deck). */
  function noteDeckProgress(index: number): void {
    if (!data.deck) return;
    const reached = Math.max(data.deck.reached || 0, index || 0);
    if (reached === data.deck.reached) return;
    data.deck.reached = reached;
    quiet();
  }
  /** Posts with a dwell row — the set the shuffle actually learns from. */
  const learnedCount = (): number => Object.keys(data.dwell || {}).length;
  const lastDeck = () => data.deck || null;
  const clearDeck = () => { if (data.deck) { data.deck = null; quiet(); } };
  /** Forget everything the shuffle learned (dwell, skips, deck memory). Seen/starred/hidden stay. */
  function clearSignals() {
    const had = Object.keys(data.dwell || {}).length || data.deck;
    data.dwell = {}; data.deck = null;
    if (had) { dirty = true; quiet(); }
  }


  function saveProgress(mediaId: string, t: number, d: number): void {
    if (!mediaId || !(d > 0)) return;
    const ratio = t / d;
    if (ratio < 0.02 || ratio > 0.985) { if (data.progress[mediaId]) { delete data.progress[mediaId]; touch("progress", mediaId.split(":")[0]); } return; }
    const prev = data.progress[mediaId];
    if (prev && Math.abs(prev.t - t) < 1) return;
    data.progress[mediaId] = { t: Math.round(t * 10) / 10, d: Math.round(d), at: Date.now() };
    touch("progress", mediaId.split(":")[0]);
  }
  const progressEntry = (mediaId: string): ProgressEntry | null => data.progress[mediaId] || null;
  const clearProgress = (mediaId: string): void => { if (data.progress[mediaId]) { delete data.progress[mediaId]; touch("progress", mediaId.split(":")[0]); } };
  /** Best progress ratio for a post (its longest in-progress clip). */
  function progressOf(post: Post): number {
    let best = 0;
    for (const m of post.media) { const e = data.progress[m.id]; if (e && e.d) best = Math.max(best, e.t / e.d); }
    return best;
  }
  function progressAt(post: Post): number {
    let at = 0;
    for (const m of post.media) { const e = data.progress[m.id]; if (e) at = Math.max(at, e.at || 0); }
    return at;
  }

  /* --------------------------------------------------------- collections -- */
  const collections = (): Collection[] => data.collections.slice();
  const collection = (id: string): Collection | null => data.collections.find((c) => c.id === id) || null;
  function createCollection(name: string): Collection {
    const c = { id: util.uid(), name: String(name || "Untitled").trim() || "Untitled", createdAt: Date.now(), ids: [] };
    data.collections.push(c);
    touch("collection", []);
    return c;
  }
  function renameCollection(id: string, name: string): void { const c = collection(id); if (c) { c.name = String(name).trim() || c.name; touch("collection", c.ids); } }
  function deleteCollection(id: string): void { const i = data.collections.findIndex((c) => c.id === id); if (i >= 0) { const [c] = data.collections.splice(i, 1); touch("collection", c.ids); } }
  function addToCollection(id: string, postIds: string | string[]): boolean {
    const c = collection(id); if (!c) return false;
    const list = Array.isArray(postIds) ? postIds : [postIds];
    let changed = false;
    for (const pid of list) if (!c.ids.includes(pid)) { c.ids.push(pid); changed = true; }
    if (changed) touch("collection", list);
    return changed;
  }
  function removeFromCollection(id: string, postIds: string | string[]): void {
    const c = collection(id); if (!c) return;
    const set = new Set(Array.isArray(postIds) ? postIds : [postIds]);
    c.ids = c.ids.filter((x) => !set.has(x));
    touch("collection", [...set]);
  }
  const inCollection = (id: string, postId: string): boolean => !!collection(id)?.ids.includes(postId);
  const collectionsOf = (postId: string): Collection[] => data.collections.filter((c) => c.ids.includes(postId));

  /* --------------------------------------------------------- saved views -- */
  const views = (): SavedView[] => data.views.slice();
  function saveView(name: string, spec: QuerySpec): void {
    const clean = String(name).trim(); if (!clean) return;
    const existing = data.views.find((v) => v.name === clean);
    if (existing) existing.spec = spec; else data.views.push({ name: clean, spec, createdAt: Date.now() });
    touch("view", []);
  }
  function deleteView(name: string): void { data.views = data.views.filter((v) => v.name !== name); touch("view", []); }

  /* ----------------------------------------------------------------- bulk -- */
  function bulk(fn: () => void): void { fn(); touch("bulk", []); }
  function counts() {
    return { seen: Object.keys(data.seen).length, starred: Object.keys(data.starred).length, hidden: Object.keys(data.hidden).length, progress: Object.keys(data.progress).length, collections: data.collections.length, watched: (data.history || []).length, opened: Object.keys(data.opens || {}).length };
  }
  const exportState = () => JSON.parse(JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...data }));
  function importState(obj: Partial<ActivityData> & Record<string, unknown>, { merge = true }: { merge?: boolean } = {}): void {
    if (!obj || typeof obj !== "object") throw new Error("Not a saves backup");
    const incoming: ActivityData = { ...EMPTY(), ...obj };
    if (!merge) data = incoming;
    else {
      for (const k of ["seen", "starred", "hidden", "progress", "opens", "creators", "dwell"] as const) (data as any)[k] = { ...data[k], ...incoming[k] };
      if (Array.isArray(incoming.history)) data.history = [...data.history, ...incoming.history].sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-HISTORY_MAX);
      for (const c of incoming.collections || []) { const ex = collection(c.id); if (ex) { for (const id of c.ids) if (!ex.ids.includes(id)) ex.ids.push(id); } else data.collections.push(c); }
      for (const v of incoming.views || []) if (!data.views.find((x) => x.name === v.name)) data.views.push(v);
    }
    touch("bulk", []);
  }
  async function resetAll() { data = EMPTY(); dirty = false; await storage.remove(KEY); events.bus.emit(EV.ACTIVITY_CHANGED, { kind: "bulk", ids: [] }); }

  return {
    load, KEY,
    isSeen, markSeen, noteOpen, creatorAffinity, recentOpens,
    isStarred, toggleStar, starredAt,
    isHidden, toggleHidden,
    isUnavailable, markUnavailable, unavailableIds, clearUnavailable,
    saveProgress, progressEntry, clearProgress, progressOf, progressAt,
    noteDwell, dwellOf, dwellStats, attentionOf, creatorSignalOf, creatorSignals,
    history, recentWatches, historyOf, clearHistory, restoreHistory, HISTORY_MAX,
    rememberDeck, noteDeckProgress, lastDeck, clearDeck, clearSignals, quality, learnedCount,
    collections, collection, createCollection, renameCollection, deleteCollection, addToCollection, removeFromCollection, inCollection, collectionsOf,
    views, saveView, deleteView,
    bulk, counts, exportState, importState, resetAll,
    flush: () => { clearTimeout(quietTimer); quietTimer = 0; if (dirty) { dirty = false; return storage.set(KEY, data); } return Promise.resolve(); },
  };
});
