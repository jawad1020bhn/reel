/* features.history.math — the arithmetic behind the History page, without a DOM.

   Kept apart from the page for the same reason features.watch.gesture is kept apart
   from the feed: these are decisions (which day a visit belongs to, what a range
   means, how a visit reads in words) that deserve to be tested without a browser.
   Same day-bucket on every device in the same timezone, because the bucket is the
   local calendar day — the one a person sees on their own clock. */
XR.define("features.history.math", [], function () {
  "use strict";

  const pad = (n: number): string => String(n).padStart(2, "0");
  const startOfDay = (ms: number): number => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

  /** Floor of a range, in ms. "all" has no floor. */
  function since(range: HistoryRange | string, now = Date.now()): number {
    if (range === "today") return startOfDay(now);
    if (range === "week") return now - 7 * 864e5;
    if (range === "month") return now - 30 * 864e5;
    return 0;
  }
  /** Local calendar day of a moment, as a sortable key. */
  function dayKey(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  /** "Today" / "Yesterday" / "Mon, May 4" — the year only when it is not this one. */
  function dayLabel(key: string, now = Date.now()): string {
    if (key === dayKey(now)) return "Today";
    if (key === dayKey(now - 864e5)) return "Yesterday";
    const [y, m, d] = key.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" };
    if (date.getFullYear() !== new Date(now).getFullYear()) opts.year = "numeric";
    return date.toLocaleDateString(undefined, opts);
  }
  const clock = (ms: number): string => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  /** How long a post held the screen, said the way a person would. */
  const held = (ms: number): string => (ms >= 60000
    ? `${Math.floor(ms / 60000)}m ${pad(Math.round((ms % 60000) / 1000))}s`
    : `${Math.max(1, Math.round(ms / 1000))}s`);
  /** A visit ended as a skip on the same rule the shuffle uses (see activity.noteDwell). */
  const isSkip = (e: { ms?: number; ratio?: number }): boolean => (e.ms || 0) < 1200 && (e.ratio || 0) < 0.33;

  /**
   * The four numbers under the page's heading. Derived from the rows on screen, never
   * from a second recording: visits, distinct posts, time held, and the skip share.
   * `seconds` is kept alongside `ms` because every reader formats it differently.
   */
  function summarise(list: HistoryEntry[]): HistorySummary {
    const posts = new Set<string>();
    let ms = 0, skips = 0;
    for (const e of list) { posts.add(e.id); ms += e.ms || 0; if (isSkip(e)) skips++; }
    return { visits: list.length, posts: posts.size, ms, seconds: Math.round(ms / 1000), skips, skipShare: list.length ? skips / list.length : 0 };
  }

  /** Group newest-first rows into consecutive days, keeping the incoming order. */
  function byDay<T extends HistoryEntry>(list: T[]): Array<{ key: string; items: T[] }> {
    const out: Array<{ key: string; items: T[] }> = [];
    let key = "";
    for (const e of list) {
      const k = dayKey(e.at);
      if (k !== key) { key = k; out.push({ key: k, items: [] }); }
      out[out.length - 1].items.push(e);
    }
    return out;
  }

  return { since, dayKey, dayLabel, clock, held, isSkip, summarise, byDay };
});
