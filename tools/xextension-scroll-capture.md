# Lossless high-speed bookmark capture (xextension)

## The problem with timed auto-scroll
A naive collector does `scrollTo(0, scrollHeight)` every N ms. That loses posts because:
- X.com renders bookmarks **lazily** — an article only exists in the DOM once it scrolls into view *and* the GraphQL chunk for it has returned.
- If you scroll before the chunk returns, those posts are never in the DOM when you read it → **silently skipped**.
- Pacing via a fixed delay is brittle: fast on a good connection, too slow on a bad one, and always wrong at the boundary.

"Optimizing between speed and not skipping" is the wrong frame. The real win is to **decouple capture from scrolling entirely**: capture from the data X.com already fetches, and only scroll to *advance the cursor*.

## Architecture
```
X.com  ──GraphQL BookmarkTimeline─►  intercept layer ─►  id-keyed store (IndexedDB)
   ▲                                     │                         │
   └──── scroll ONLY to fetch next ──────┘                         ▼
        chunk (bottom sentinel)                          Worker: normalize → dedupe → gap-check
```
Capture is driven by **what X.com returns**, not by the scroll position. Nothing is skipped because every server response is consumed.

---

## 1. GraphQL interception — the lossless core
Hook `fetch` (and `XMLHttpRequest` for old paths) in the content script. Capture every `BookmarksTimeline` response, extract posts by `rest_id`, and remember the `bottom` cursor so you know when you've reached the end.

```js
const store = createCaptureStore();          // id-keyed, IndexedDB-backed (see §5)
let bottomCursor = null, seen = 0, total = null;

const GRAPHQL_BOOKMARKS = /\/i\/api\/graphql\/[^/]+\/(BookmarksTimeline|Bookmarks)/;

async function captureResponse(url, json) {
  if (!GRAPHQL_BOOKMARKS.test(url) || !json) return;
  const page = XBookmarkTimeline.extractPage(json);   // reuse the existing extractor
  if (!page.recognized) return;
  if (total == null && page.entryCount) total = page.entryCount;
  for (const t of page.tweets) {
    const id = String(t.rest_id || "");
    if (!id) continue;
    if (!store.has(id)) { store.put(normalizeTweet(t)); seen++; }
  }
  if (page.bottomCursor) bottomCursor = page.bottomCursor;
}

// Wrap fetch so captured responses are consumed as they arrive.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const res = await realFetch(input, init);
  const url = typeof input === "string" ? input : input?.url || "";
  if (GRAPHQL_BOOKMARKS.test(url)) {
    const clone = res.clone();
    clone.json().then((j) => captureResponse(url, j)).catch(() => {});
  }
  return res;
};
```
Now scrolling is only a *trigger* to make X.com request the next chunk. Whether you scroll fast or slow, **every returned post is captured**. Speed is bounded by X.com's response rate, not by DOM rendering — so you can scroll as fast as the network allows.

---

## 2. Observable backpressure for the DOM-driven fallback
If you must scroll the DOM (e.g. the API path is blocked), never scroll on a timer. Scroll only after the **current batch has actually rendered and been captured**. Use a `MutationObserver` to detect new `<article>` nodes and an `IntersectionObserver` to confirm they entered the viewport, then ack before scrolling again.

```js
const feed = document.querySelector('[data-testid="primaryColumn"] [role="feed"], [aria-label*="Timeline"]');
const pending = new Set();
const mo = new MutationObserver((mut) => {
  for (const m of mut) for (const n of m.addedNodes)
    if (n.nodeType === 1 && n.matches?.('article[role="article"], article')) pending.add(n);
  maybeAdvance();
});
mo.observe(feed, { childList: true, subtree: true });

let capturing = 0, scrollScheduled = false;
function maybeAdvance() {
  if (scrollScheduled) return;
  scrollScheduled = true;
  requestAnimationFrame(async () => {
    scrollScheduled = false;
    if (pending.size === 0) return;
    const batch = [...pending]; pending.clear();
    capturing += batch.length;
    await Promise.all(batch.map((el) => captureArticle(el)));   // read text/imgs from DOM
    capturing -= batch.length;
    // Only scroll once this batch is captured AND the queue has drained.
    if (capturing === 0 && store.behind() < 50) scrollToBottom();
  });
}
function scrollToBottom() {
  const sentinel = feed.querySelector('[data-testid="cellInnerDiv"]:last-child') || feed.lastElementChild;
  sentinel?.scrollIntoView({ block: "end" });
}
```
This gives **backpressure**: scroll speed self-limits to capture throughput, so you never read past un-captured posts. No magic delay to tune.

---

## 3. Id-keyed store + gap detection + cursor backfill
Key every post by `rest_id` so duplicates are free and a crash can't double-count. Detect gaps by tracking the cursor chain: if a response's `bottomCursor` doesn't connect to the previous one, or `seen` is far below the reported `total`, re-request the missing cursor window.

```js
// After a full pass, reconcile against X's own count.
async function reconcile() {
  const reported = await readBookmarkCount();        // from the profile/bookmarks header
  if (reported == null || store.size() >= reported) return;
  console.warn(`[capture] ${reported - store.size()} posts missing — backfilling cursors`);
  // Re-walk from the top using stored cursors; the id-keyed store skips what we have.
  for (const cursor of storedCursors()) {
    const page = await fetchTimeline(cursor);
    await captureResponse(page.url, page.json);
    if (store.size() >= reported) break;
  }
}
```

---

## 4. Web Worker normalization (keep scroll smooth)
Parse/normalize inside a Worker so the main thread stays at 60fps while scrolling. Post raw tweets to the worker; it returns normalized rows to persist.

```js
// content script
const worker = new Worker(URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" })));
worker.onmessage = (e) => store.putBulk(e.data);
function normalizeTweet(t) { worker.postMessage(t); }   // fire-and-forget
```
The worker holds `buildMediaItems` / `tweetText` (from the capture-fix doc) and the `media_key`→URL logic, keeping DOM work minimal.

---

## 5. Resumable persistence (IndexedDB)
Write incrementally, not at the end. If the tab closes mid-scroll, already-captured posts survive and the next run resumes from the last cursor.

```js
function createCaptureStore() {
  const dbp = indexedDB.open("x-bookmarks-capture", 1);
  dbp.onupgradeneeded = (e) => e.target.result.createObjectStore("posts", { keyPath: "tweet_id" });
  const tx = (mode) => new Promise((res, rej) => dbp.onsuccess = () => res(db = dbp.result).transaction("posts", mode).objectStore("posts")) ;
  // (wrap in proper promise helpers; put()/getAll()/size()/has())
  return { put, putBulk, has, size, behind: () => 0, /* ... */ };
}
```

---

## 6. Adaptive rate controller (the only "knob" you need)
Instead of a fixed delay, scroll only when the capture queue is shallow:

```js
const MAX_QUEUE = 40;            // posts awaiting capture before we pause scrolling
function shouldScroll() { return capturing + pending.size < MAX_QUEUE; }
```
If X.com is slow, the queue fills, scrolling pauses automatically; when it drains, scrolling resumes. This is "speed vs. completeness" solved by feedback, not a constant.

---

## What you actually tune
- `MAX_QUEUE` (backpressure depth) — raise for faster capture on good connections.
- Nothing else. No scroll-delay, no "wait N ms" — those are the parameters to stop using.

## Verify no posts were lost
```bash
node -e "const d=require('./data/x-posts3.json').bookmarks;const ids=new Set(d.map(b=>String(b.tweet_id)));console.log('unique captured:',ids.size,'of',d.length,'| dupes dropped:',d.length-ids.size);"
```
`unique captured` matching X's bookmark count (and `dupes dropped` being only the expected overlaps) means the pass was lossless.
