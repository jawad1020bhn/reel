/* edition06 scroll/swipe trace: frame gaps + longtasks + CLS during flings,
   rail swipes, Watch swipes (10), and skeleton-vs-real card geometry.
   Usage: IMPECCABLE_BROWSER=/tmp/chromium EDITION06_LD_LIBRARY_PATH=/tmp/browser-libs \
          node tools/edition06-scrolltrace.mjs <tag>   (tag e.g. p2-before) */
import { writeFileSync, mkdirSync } from "node:fs";

import { makeFixture, startServer, launch, settle as harnessSettle, sleep } from "./edition06-harness.mjs";

const tag = process.argv[2] || "p2";
const { server, origin: base } = await startServer(makeFixture(2000));
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 200)));

await page.evaluateOnNewDocument(() => {
  window.__frames = []; window.__long = []; window.__cls = 0; window.__clsEvents = [];
  let last = performance.now(); let run = true;
  function tick(t) { if (!run) return; window.__frames.push(Math.round(t - last)); last = t; requestAnimationFrame(tick); }
  requestAnimationFrame(tick);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (!e.hadRecentInput) { window.__cls += e.value; window.__clsEvents.push([Math.round(e.value * 1000) / 1000, Math.round(performance.now())]); } } }).observe({ type: "layout-shift", buffered: true }); } catch {}
  window.__resetTrace = () => { window.__frames.length = 0; window.__long.length = 0; window.__cls = 0; window.__clsEvents.length = 0; };
  window.__stats = () => {
    const f = window.__frames.filter((x) => x > 0 && x < 1000);
    const over = f.filter((x) => x > 16.7).length;
    return { frames: f.length, over16: over, pctOver: f.length ? Math.round((over / f.length) * 1000) / 10 : 0,
      maxGap: f.length ? Math.max(...f) : 0, p95: f.length ? f.sort((a, b) => a - b)[Math.floor(f.length * 0.95)] : 0,
      longTasks: window.__long.length, longMax: window.__long.length ? Math.max(...window.__long) : 0,
      cls: Math.round(window.__cls * 1000) / 1000 };
  };
});

const settle = () => harnessSettle(page, 1200);
await page.goto(base + "/index.html#/discover", { waitUntil: "networkidle0", timeout: 60000 });
await settle();
const out = { tag, viewport: "412x915" };

/* 1 — vertical fling, 6s of repeated programmatic flings on the outlet */
await page.evaluate(() => window.__resetTrace());
await page.evaluate(async () => {
  const o = document.querySelector(".outlet");
  const t0 = performance.now();
  while (performance.now() - t0 < 6000) {
    const max = o.scrollHeight - o.clientHeight;
    o.scrollTo({ top: Math.random() * max, behavior: "smooth" });
    await new Promise((r) => setTimeout(r, 900));
  }
  o.scrollTo({ top: 0, behavior: "auto" });
});
await new Promise((r) => setTimeout(r, 800));
out.fling = await page.evaluate(() => window.__stats());

/* 2 — rail horizontal swipe/fling on first rail track */
await page.evaluate(() => window.__resetTrace());
await page.evaluate(async () => {
  const track = document.querySelector(".rail-track");
  if (!track) return;
  for (let k = 0; k < 5; k++) { track.scrollBy({ left: 600, behavior: "smooth" }); await new Promise((r) => setTimeout(r, 700)); }
  track.scrollTo({ left: 0, behavior: "auto" });
});
await new Promise((r) => setTimeout(r, 600));
out.railSwipe = await page.evaluate(() => window.__stats());

/* 3 — skeleton vs real geometry (measure any live skeleton, else first rail cards) */
out.geometry = await page.evaluate(() => {
  const rails = [...document.querySelectorAll(".rail")].slice(0, 4).map((r) => {
    const card = r.querySelector(".rail-skel-card");
    const tile = r.querySelector(".tile");
    const tr = tile ? tile.getBoundingClientRect() : null;
    const sr = card ? card.getBoundingClientRect() : null;
    return { railClass: r.className, skel: sr ? [Math.round(sr.width), Math.round(sr.height)] : null, tile: tr ? [Math.round(tr.width), Math.round(tr.height)] : null };
  });
  const itemAnim = (() => { const el = document.querySelector(".rail-item"); return el ? getComputedStyle(el).animationName : null; })();
  const mItem = (() => { const el = document.querySelector(".masonry-item > *"); return el ? getComputedStyle(el).animationName : null; })();
  const hero = document.querySelector(".billboard-frame")?.getBoundingClientRect();
  return { rails, itemAnim, mItemAnim: mItem, heroH: hero ? Math.round(hero.height) : null, vh: innerHeight };
});

/* 4 — Watch: 10 touch swipes, settle = gesture end → active cell index stable */
await page.goto(base + "/index.html#/watch", { waitUntil: "networkidle0", timeout: 60000 }).catch(() => {});
await settle();
await new Promise((r) => setTimeout(r, 1500));
out.watch = await page.evaluate(async () => {
  const stage = document.querySelector(".watch");
  if (!stage) return { error: "no .watch" };
  const activeIdx = () => { const c = document.querySelector(".cell.is-active"); return c ? [...document.querySelectorAll(".cell")].indexOf(c) : -1; };
  const before = activeIdx();
  const swipes = [];
  const cdp = window.__cdp;
  for (let s = 0; s < 10; s++) {
    const t0 = performance.now();
    // synthetic touch swipe via TouchEvent constructor path is unreliable; use PointerEvents + touchstart fallback handled by gesture module listeners
    const x0 = innerWidth / 2, y0 = innerHeight * 0.55, y1 = innerHeight * 0.3;
    const mk = (type, y) => new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x0, clientY: y, bubbles: true, isPrimary: true, cancelable: true });
    stage.dispatchEvent(mk("pointerdown", y0));
    for (let k = 1; k <= 5; k++) { stage.dispatchEvent(mk("pointermove", y0 + ((y1 - y0) * k) / 5)); await new Promise((r) => setTimeout(r, 16)); }
    stage.dispatchEvent(mk("pointerup", y1));
    // wait until active index changes and is stable for 120ms, or 1500ms timeout
    let lastIdx = activeIdx(), lastChange = performance.now(), stableAt = null;
    while (performance.now() - t0 < 1500) {
      await new Promise((r) => setTimeout(r, 20));
      const i = activeIdx();
      if (i !== lastIdx) { lastIdx = i; lastChange = performance.now(); }
      if (lastIdx !== before && performance.now() - lastChange > 120) { stableAt = performance.now() - t0; break; }
    }
    swipes.push({ settleMs: stableAt ? Math.round(stableAt) : null, from: before, to: lastIdx });
    await new Promise((r) => setTimeout(r, 500));
  }
  return { swipes, max: Math.max(...swipes.map((s) => s.settleMs ?? 0)), ok: swipes.filter((s) => s.settleMs !== null && s.settleMs <= 280).length + "/10" };
});

/* 5 — Library masonry fling (DOM pool behaviour) */
await page.goto(base + "/index.html#/library", { waitUntil: "networkidle0", timeout: 60000 }).catch(() => {});
await settle();
await new Promise((r) => setTimeout(r, 1500));
await page.evaluate(() => window.__resetTrace());
out.library = await page.evaluate(async () => {
  const o = document.querySelector(".outlet");
  const mounted0 = document.querySelectorAll(".masonry-item").length;
  o.scrollTo({ top: o.scrollHeight * 0.5, behavior: "smooth" });
  await new Promise((r) => setTimeout(r, 2500));
  const mountedMid = document.querySelectorAll(".masonry-item").length;
  o.scrollTo({ top: o.scrollHeight * 0.98, behavior: "smooth" });
  await new Promise((r) => setTimeout(r, 2500));
  const mountedEnd = document.querySelectorAll(".masonry-item").length;
  const hostH = document.querySelector(".masonry")?.style.height;
  return { mounted0, mountedMid, mountedEnd, hostH, stats: window.__stats() };
});

mkdirSync(".design-edition06/traces", { recursive: true });
writeFileSync(`.design-edition06/traces/${tag}.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
