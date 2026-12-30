/* core.query.paletteRank — ranking for the ⌘K command palette. Pure scoring so
   "instant to first results" is a property of the algorithm, not of luck:
   exact/prefix beats substring beats subsequence, word-boundary hits beat
   mid-word hits, and ties keep caller order (stable). */
XR.define("core.query.paletteRank", [], function (): PaletteRankModule {
  "use strict";
  function normalize(s: string): string {
    return String(s || "").toLowerCase().replace(/[@#]/g, "").replace(/\s+/g, " ").trim();
  }
  function score(title: string, query: string): number {
    const t = normalize(title), q = normalize(query);
    if (!q) return 1;
    if (!t) return 0;
    if (t === q) return 100;
    if (t.startsWith(q)) return 90 - Math.min(9, t.length - q.length);
    const at = t.indexOf(q);
    if (at !== -1) {
      const boundary = at === 0 || /\s/.test(t[at - 1]) ? 12 : 0;
      return 60 + boundary - Math.min(20, Math.floor(at / 4));
    }
    /* word-prefix: every query word starts some title word */
    const words = q.split(" ");
    const tWords = t.split(" ");
    if (words.every((w) => tWords.some((tw) => tw.startsWith(w)))) return 48;
    /* subsequence (fuzzy): all query chars appear in order */
    let i = 0;
    for (const ch of t) { if (ch === q[i]) i++; if (i === q.length) return 24; }
    return 0;
  }
  function rank<T>(items: readonly T[], query: string, titleOf: (item: T) => string, limit = 0): T[] {
    const scored = items.map((item, index) => ({ item, index, s: score(titleOf(item), query) }));
    const kept = scored.filter((x) => x.s > 0).sort((a, b) => (b.s - a.s) || (a.index - b.index));
    const out = kept.map((x) => x.item);
    return limit > 0 ? out.slice(0, limit) : out;
  }
  return { normalize, score, rank };
});
