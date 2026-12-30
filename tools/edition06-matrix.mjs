/* Edition 06 Phase 6: the §3.7 restoration/state matrix, executed.
   Usage: IMPECCABLE_BROWSER=... EDITION06_LD_LIBRARY_PATH=... node tools/edition06-matrix.mjs */
import { makeFixture, startServer, launch, settle, sleep } from "./edition06-harness.mjs";
import { createHash } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";

const results = [];
const cell = (name, pass, detail = "") => { results.push({ name, pass: !!pass, detail: String(detail).slice(0, 160) }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${detail}`); };
const SHOTS = ".design-edition06/shots";
mkdirSync(".design-edition06/traces", { recursive: true });

const browser = await launch();
async function newPage(vp = { width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on("pageerror", (e) => console.log("  PAGEERROR", e.message.slice(0, 140)));
  return page;
}

/* ---------- main 412 flow ---------- */
const fx = await startServer(makeFixture(2000));
const page = await newPage();
await page.goto(fx.origin + "/index.html#/discover", { waitUntil: "networkidle0", timeout: 60000 });
await settle(page, 1500);
cell("cold-discover", await page.evaluate(() => !!document.querySelector(".rail .tile")), "first tiles painted after cold boot");

/* warm switch */
let warmOk = true;
for (const [hash, sel] of [["#/library", ".tile.masonry-item"], ["#/collections", ".coll-card"], ["#/discover", ".rail .tile"]]) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await settle(page, 700);
  warmOk = warmOk && await page.evaluate((s) => !!document.querySelector(s), sel);
}
cell("warm-switch", warmOk, "discover→library→collections→discover all render");

/* back + scroll restore */
await page.evaluate(() => { location.hash = "#/library"; });
await settle(page, 1200);
await page.waitForFunction(() => document.querySelector(".tile.masonry-item"), { timeout: 15000 });
const restore = await page.evaluate(async () => {
  const outlet = document.querySelector(".outlet");
  outlet.scrollTop = 1400;
  await new Promise((r) => setTimeout(r, 500));
  const before = outlet.scrollTop;
  const tiles = [...document.querySelectorAll(".tile.masonry-item")];
  const photo = tiles.find((t) => !t.querySelector(".badge-dark")) || tiles[0];
  photo.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 700));
  const viewerOpen = !!document.querySelector(".viewer-overlay, .viewer");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 700));
  return { before, after: outlet.scrollTop, viewerOpen, hashOk: location.hash.startsWith("#/library") };
});
cell("back-scroll-restore", restore.viewerOpen && restore.hashOk && Math.abs(restore.after - restore.before) < 120, `scroll ${restore.before}→${restore.after}`);

/* dock re-tap scrolls to top */
const retap = await page.evaluate(async () => {
  const outlet = document.querySelector(".outlet");
  outlet.scrollTop = 900;
  await new Promise((r) => setTimeout(r, 300));
  const link = document.querySelector(".mobile-nav-link[data-feature='library']");
  link?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 900));
  return outlet.scrollTop;
});
cell("dock-retap-top", retap < 12, `scrollTop after re-tap = ${retap}`);

/* search empty + clear */
const search = await page.evaluate(async () => {
  const q = document.querySelector(".lib-search");
  q.focus(); q.value = "zzqqxxyy-no-match";
  q.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  const emptyEl = [...document.querySelectorAll(".empty, .empty-state, [class*=empty]")].find((e) => e.offsetParent);
  const emptyText = emptyEl?.textContent?.trim().slice(0, 60);
  q.value = "";
  q.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  return { emptyText, tilesAfter: document.querySelectorAll(".tile.masonry-item").length };
});
cell("search-empty-state", !!search.emptyText, search.emptyText || "no empty element found");
cell("search-clear-restores", search.tilesAfter > 0, `${search.tilesAfter} tiles after clear`);
await page.screenshot({ path: `${SHOTS}/state-library-412x915.jpg`, type: "jpeg", quality: 72 });

/* density via Settings */
const density = await page.evaluate(async () => {
  const w0 = document.querySelector(".tile.masonry-item")?.getBoundingClientRect().width || 0;
  location.hash = "#/settings";
  await new Promise((r) => setTimeout(r, 1200));
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Compact" && b.offsetParent)?.click();
  await new Promise((r) => setTimeout(r, 500));
  const applied = document.documentElement.dataset.density;
  location.hash = "#/library";
  await new Promise((r) => setTimeout(r, 1600));
  const w1 = document.querySelector(".tile.masonry-item")?.getBoundingClientRect().width || 0;
  const tiles = document.querySelectorAll(".tile.masonry-item").length;
  return { w0: Math.round(w0), w1: Math.round(w1), applied, tiles };
});
cell("density-compact-applies", density.applied === "compact" && density.tiles > 0, `density=${density.applied}, tile ${density.w0}px→${density.w1}px (2-col at 412px: gap-driven)`);
await page.evaluate(async () => {
  location.hash = "#/settings";
  await new Promise((r) => setTimeout(r, 1000));
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cozy" && b.offsetParent)?.click();
});

/* rotation */
await page.evaluate(() => { location.hash = "#/library"; });
await settle(page, 1000);
await page.setViewport({ width: 915, height: 412, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await sleep(900);
const rotated = await page.evaluate(() => document.querySelectorAll(".tile.masonry-item").length);
cell("rotation-landscape", rotated > 0, `${rotated} tiles after rotate`);
await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await sleep(700);
cell("rotation-back", await page.evaluate(() => document.querySelectorAll(".tile.masonry-item").length > 0), "tiles after rotate back");

/* offline */
await page.setOfflineMode(true);
await page.evaluate(() => { location.hash = "#/collections"; });
await settle(page, 1000);
const offline = await page.evaluate(() => document.querySelectorAll(".coll-card").length);
cell("offline-collections", offline > 0, `${offline} collection cards offline (in-memory data)`);
await page.setOfflineMode(false);

/* lean + reduced motion via Settings */
await page.evaluate(() => { location.hash = "#/settings"; });
await settle(page, 1000);
const lean = await page.evaluate(async () => {
  const row = [...document.querySelectorAll(".row")].find((r) => /Lean visual effects/.test(r.textContent || ""));
  row?.querySelector("input[type=checkbox]")?.click();
  await new Promise((r) => setTimeout(r, 500));
  return document.documentElement.dataset.effects;
});
cell("lean-mode-on", lean === "lean", `data-effects=${lean}`);
await page.evaluate(() => { location.hash = "#/discover"; });
await settle(page, 1200);
cell("lean-discover-renders", await page.evaluate(() => !!document.querySelector(".rail .tile")), "tiles under lean");
await page.screenshot({ path: `${SHOTS}/state-lean-discover-412x915.jpg`, type: "jpeg", quality: 72 });

const motion = await page.evaluate(async () => {
  location.hash = "#/settings";
  await new Promise((r) => setTimeout(r, 1000));
  const seg = [...document.querySelectorAll("button")].filter((b) => ["System", "On", "Off"].includes(b.textContent.trim()) && b.offsetParent);
  seg.find((b) => b.textContent.trim() === "Off")?.click();
  await new Promise((r) => setTimeout(r, 350));
  seg.find((b) => b.textContent.trim() === "On")?.click();
  await new Promise((r) => setTimeout(r, 400));
  const dm = document.documentElement.dataset.motion;
  location.hash = "#/library";
  await new Promise((r) => setTimeout(r, 1200));
  const lib = document.querySelector(".library");
  const anim = lib ? getComputedStyle(lib).animationName + "/" + getComputedStyle(lib).animationDuration : "none";
  return { dm, anim };
});
cell("reduced-motion", motion.dm === "reduce", `data-motion=reduce, page-in=${motion.anim}`);
await page.evaluate(() => { location.hash = "#/settings"; });
await settle(page, 800);
await page.evaluate(async () => {
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "System" && b.offsetParent)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  const row = [...document.querySelectorAll(".row, [class*=row]")].find((r) => /Lean visual effects/.test(r.textContent || ""));
  if (document.documentElement.dataset.effects === "lean") row?.querySelector("input[type=checkbox]")?.click();
});
await page.close();

/* ---------- desktop resize breakpoints ---------- */
const desk = await newPage({ width: 1440, height: 900, deviceScaleFactor: 1 });
await desk.goto(fx.origin + "/index.html#/discover", { waitUntil: "networkidle0", timeout: 60000 });
await settle(desk, 1500);
const chromeAt = async (w) => {
  await desk.setViewport({ width: w, height: 900, deviceScaleFactor: 1 });
  await sleep(700);
  return desk.evaluate(() => {
    const vis = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display !== "none" : null; };
    return { mobileNav: vis(".mobile-nav"), hdrNav: vis(".hdr-nav") };
  });
};
const at1440 = await chromeAt(1440);
const at800 = await chromeAt(800);
cell("desktop-chrome-1440", at1440.mobileNav === false, JSON.stringify(at1440));
cell("desktop-chrome-800", at800.mobileNav === true, JSON.stringify(at800));
await desk.close();

/* ---------- empty dataset ---------- */
const fx0 = await startServer(makeFixture(0));
const emptyPage = await newPage();
await emptyPage.goto(fx0.origin + "/index.html#/discover", { waitUntil: "networkidle0", timeout: 60000 });
await settle(emptyPage, 1500);
const emptyRes = await emptyPage.evaluate(() => ({
  discover: !!document.querySelector(".discover, [class*=empty]"),
  text: document.querySelector(".outlet")?.textContent?.trim().slice(0, 80),
}));
cell("empty-dataset-discover", !!emptyRes.text, emptyRes.text || "");
await emptyPage.evaluate(() => { location.hash = "#/library"; });
await settle(emptyPage, 1200);
const emptyLib = await emptyPage.evaluate(() => document.querySelector(".empty, [class*=empty]")?.textContent?.trim().slice(0, 80));
cell("empty-dataset-library", !!emptyLib, emptyLib || "no empty state");
await emptyPage.screenshot({ path: `${SHOTS}/state-empty-library-412x915.jpg`, type: "jpeg", quality: 72 });
await emptyPage.close();
fx0.server.close();

/* ---------- huge dataset ---------- */
const fxBig = await startServer(makeFixture(3000));
const bigPage = await newPage();
await bigPage.goto(fxBig.origin + "/index.html#/library", { waitUntil: "networkidle0", timeout: 90000 });
await settle(bigPage, 2000);
await bigPage.waitForFunction(() => document.querySelector(".tile.masonry-item"), { timeout: 20000 }).catch(() => {});
const huge = await bigPage.evaluate(() => ({
  mounted: document.querySelectorAll(".tile.masonry-item").length,
  hostH: parseInt(document.querySelector(".masonry")?.style.height || "0", 10),
}));
cell("huge-dataset-windowed", huge.mounted > 0 && huge.mounted <= 80 && huge.hostH > 100000, `mounted=${huge.mounted} hostH=${huge.hostH}px of 3000 posts`);
await bigPage.close();
fxBig.server.close();

/* ---------- locked (PIN gate) ---------- */
const salt = "matrixsalt123456";
const hash = createHash("sha256").update(`${salt}:1234`).digest("hex");
const lockPage = await newPage();
await lockPage.evaluateOnNewDocument((rec) => {
  Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
  try { localStorage.setItem("xr:xreels.lock.v1", JSON.stringify(rec)); } catch {}
}, { salt, hash, hint: "matrix", createdAt: 0 });
await lockPage.goto(fx.origin + "/index.html#/discover", { waitUntil: "networkidle0", timeout: 60000 }).catch(() => {});
await sleep(2500);
const gateSeen = await lockPage.evaluate(() => {
  const el = document.querySelector("[class*=lock]");
  return { found: !!el, cls: el?.className?.slice(0, 60), input: !!document.querySelector(".lock-screen input, [class*=lock] input") };
});
cell("locked-gate-shows", gateSeen.found, JSON.stringify(gateSeen));
await lockPage.screenshot({ path: `${SHOTS}/state-locked-412x915.jpg`, type: "jpeg", quality: 72 });
await lockPage.keyboard.type("1234").catch(() => {});
await sleep(600);
await lockPage.keyboard.press("Enter").catch(() => {});
await settle(lockPage, 1500);
cell("locked-unlock-1234", await lockPage.evaluate(() => !!document.querySelector(".rail .tile")), "discover tiles after PIN");
await lockPage.close();
fx.server.close();

const pass = results.filter((r) => r.pass).length;
console.log(`\nMATRIX ${pass}/${results.length} pass`);
writeFileSync(".design-edition06/traces/phase6-matrix.json", JSON.stringify({ pass, total: results.length, results }, null, 1));
await browser.close();
