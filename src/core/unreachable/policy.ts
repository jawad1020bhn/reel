/* core.unreachable.policy — what "unreachable" means, decided in one place and
   without a DOM so it can be tested.

   Two different things are being asked of this page, and mixing them would be the bug:

     1. A SCAN says a post's media does not load any more. That is evidence about the
        source, and it is what this page is for.
     2. "Remove it from the main content" must not throw the post away. It is a filter,
        not a deletion: the post keeps every star, collection and progress mark, stays
        openable from this page, and comes back by itself if the scan finds its media.

   So the filter is derived, never stored: a post is excluded from the feeds exactly when
   the user asked to exclude unreachable posts AND the scan's evidence still says it is
   unreachable. Turning the answer back on restores everything that was never deleted. */
XR.define("core.unreachable.policy", [], function (): UnreachablePolicyModule {
  "use strict";

  /* Lower rank = worse = nearer the top of the list. A 404 (`missing`) is proof; a
     timeout is no evidence at all; an exception while probing is a bug in the probe, not
     a finding about the post, so it sorts last of the three failures. */
  const SEVERITY: Record<string, number> = { missing: 0, error: 1, empty: 2, timeout: 3 };

  /**
   * How bad a probe result is, for grouping and for "worst first" ordering.
   * @param {string} reason missing | empty | timeout | error
   */
  function severity(reason: string): number { return reason in SEVERITY ? SEVERITY[reason] : 4; }

  /**
   * The posts a scan of `posts` would consider: a post with no media at all cannot have
   * unreachable media, and a text-only X post is excluded from the library by preference
   * rather than by a dead source — scanning it would report noise as a finding.
   *
   * @param {Array} posts
   * @param {(p: any) => boolean} [hasMedia]
   */
  function scannable(posts: Post[], hasMedia: (p: Post) => boolean = (p) => !!(p && p.media && p.media.length)): Post[] {
    return (posts || []).filter((p) => p && hasMedia(p));
  }

  /**
   * Turn raw probe outcomes into the list this page shows, worst first.
   *
   * @param {Array<{id: string, reason: string, at?: number}>} results
   * @returns {Array<{id: string, reason: string, at: number}>} one row per post, de-duped
   */
  function summarise(results: Array<{ id: string; reason: string; at?: number }>): Array<{ id: string; reason: string; at: number }> {
    const byId = new Map<string, { id: string; reason: string; at: number }>();
    for (const r of results || []) {
      if (!r || !r.id) continue;
      const prev = byId.get(r.id);
      /* Keep the WORST observation of a post, not the latest: a 404 followed by a timeout
         is still "the file is gone", and a timeout followed by a 404 is a finding. Only a
         strictly worse (lower rank) reason replaces the one already held, so a weak probe
         can never dilute a strong one. */
      if (!prev || severity(r.reason) < severity(prev.reason)) {
        byId.set(r.id, { id: r.id, reason: r.reason, at: r.at || 0 });
      }
    }
    return [...byId.values()].sort((a, b) => {
      const s = severity(a.reason) - severity(b.reason);
      if (s) return s;
      return (b.at || 0) - (a.at || 0);
    });
  }

  /**
   * Should the main content hide this post right now?
   *
   * @param {{filterOn: boolean, reachable: Record<string, boolean>|null}} state
   *   filterOn — the user's answer to "exclude unreachable posts"
   *   reachable — the last scan's verdicts; null means "never scanned"
   * @param {string} id
   */
  function isExcluded(state: UnreachableFilterState | null, id: string): boolean {
    if (!state || !state.filterOn) return false;
    if (!state.reachable || !(id in state.reachable)) return false;
    return state.reachable[id] === false;
  }

  /**
   * The whole feed policy in one call, so callers never assemble it differently.
   *
   * A post is excluded when the filter is on and the scan called it unreachable. Posts the
   * scan never looked at (added later, or the text-only ones it skips) are NOT excluded:
   * absence of evidence is not evidence, and silently vanishing a new post would look like
   * data loss.
   *
   * @param {{filterOn: boolean, reachable: Record<string, boolean>|null}} state
   * @returns {(p: any) => boolean} true when the post should stay out of the feeds
   */
  function excluder(state: UnreachableFilterState | null): (p: Post) => boolean {
    return (p: Post) => !!p && isExcluded(state, p.id);
  }

  /**
   * The count line under the page title. Kept here so the wording is testable and cannot
   * drift from the numbers — "0 unreachable" and "never scanned" are very different screens.
   *
   * @param {{total: number, unreachable: number, lastScan: number}} s
   */
  function headline(s: { total: number; unreachable: number; lastScan: number }): string {
    const total = s.total || 0;
    if (!s.lastScan) return total ? `${total} posts with media · not scanned yet` : "No posts with media";
    const dead = s.unreachable || 0;
    if (!dead) return `All ${total} posts loaded on the last scan`;
    return `${dead} of ${total} posts no longer load`;
  }

  return { severity, scannable, summarise, isExcluded, excluder, headline };
});
