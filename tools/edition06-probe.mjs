/* Edition 06 baseline probe (dev-only): measures the runtime-visible faults
 * (dock overlap, hidden tile info, recycle animations, CLS, fling frame
 * stats) against the synthetic fixture. Writes JSON to stdout + file. */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, VIEWPORTS, launch, startServer, makeFixture, settle, sleep } from "./edition06-harness.mjs";

const out = { capturedAt: new Date().toISOString(), fixture: 2000 };
const { server, origin } = await startServer(makeFixture(2000));
const browser = await launch();
const page = await browser.newPage();
await page.setViewport(VIEWPORTS["412x915"]);
await page.evaluateOnNewDocument(() => {
  window.__cls = 0; window.__longtasks = 0;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { window.__longtasks += l.getEntries().length; }).observe({ type: "longtask", buffered: true });
  } catch {}
});
page.on("pageerror", (e) => console.error("[pageerror]", String(e).slice(0, 140)));

await page.goto(`${origin}/index.html#/library`, { waitUntil: "load" });
await settle(page, 1200);
out.library = await page.evaluate(() => {
  const r = {};
  const dock = document.querySelector(".mobile-nav");
  const outlet = document.querySelector(".outlet");
  const feature = outlet?.querySelector(":scope > *");
  r.dockBottomGapPx = dock ? Math.round(innerHeight - dock.getBoundingClientRect().bottom) : null;
  r.dockHeightPx = dock ? Math.round(dock.getBoundingClientRect().height) : null;
  r.featurePaddingBottom = feature ? getComputedStyle(feature).paddingBottom : null;
  r.bottomNavTokenPx = getComputedStyle(document.documentElement).getPropertyValue("--bottom-nav-h").trim();
  const info = document.querySelector(".lib-grid .tile-info");
  r.tileInfoDisplay = info ? getComputedStyle(info).display : null;
  const more = document.querySelector(".tile-more");
  r.tileMorePx = more ? [more.getBoundingClientRect().width, more.getBoundingClientRect().height].map(Math.round) : null;
  const mi = document.querySelector(".masonry-item > *");
  r.masonryChildAnimation = mi ? getComputedStyle(mi).animationName : null;
  const btn = document.querySelector(".btn");
  r.btnHeightPx = btn ? Math.round(btn.getBoundingClientRect().height) : null;
  r.mountedTiles = document.querySelectorAll(".masonry-item").length;
  r.clsSoFar = +window.__cls.toFixed(4);
  return r;
});

/* fling: velocity-decay programmatic scroll of the outlet for ~3.5s with a
 * rAF frame sampler running (main-thread frame budget proxy). */
out.libraryFling = await page.evaluate(async () => {
  const outlet = document.querySelector(".outlet");
  const frames = [];
  let stop = false;
  const sampler = () => {
    let last = performance.now();
    const tick = (t) => { frames.push(t - last); last = t; if (!stop) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  sampler();
  let v = 2600; // px/s
  const t0 = performance.now();
  await new Promise((res) => {
    let lastT = performance.now();
    const step = (t) => {
      const dt = (t - lastT) / 1000; lastT = t;
      outlet.scrollTop += v * dt;
      v *= Math.pow(0.12, dt); // decay
      if (t - t0 < 3500 && v > 30) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  stop = true;
  const gaps = frames.filter((f) => f > 2);
  const long = gaps.filter((f) => f > 16.7);
  return {
    samples: gaps.length,
    longFramesPct: gaps.length ? +(100 * long.length / gaps.length).toFixed(1) : 0,
    maxFrameMs: gaps.length ? Math.round(Math.max(...gaps)) : 0,
    p95FrameMs: gaps.length ? Math.round(gaps.sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)] ?? 0) : 0,
    scrollTopAfter: Math.round(outlet.scrollTop),
    clsAfterFling: +window.__cls.toFixed(4),
    longtasks: window.__longtasks,
    mountedTilesAfter: document.querySelectorAll(".masonry-item").length,
  };
});

await page.goto(`${origin}/index.html#/discover`, { waitUntil: "load" });
await settle(page, 1200);
out.discover = await page.evaluate(() => {
  const ri = document.querySelector(".rail-item");
  const tileInfo = document.querySelector(".rail-item .tile-info");
  const caption = document.querySelector(".rail-item .tile-caption");
  return {
    railItemAnimation: ri ? getComputedStyle(ri).animationName : null,
    railTileInfoDisplay: tileInfo ? getComputedStyle(tileInfo).display : null,
    railCaptionDisplay: caption ? getComputedStyle(caption).display : null,
    heroHeightPx: Math.round(document.querySelector(".bento-hero, .billboard")?.getBoundingClientRect().height ?? 0),
    viewportH: innerHeight,
  };
});

await browser.close();
server.close();
const path = resolve(ROOT, ".design-edition06/traces/baseline-probe.json");
writeFileSync(path, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
