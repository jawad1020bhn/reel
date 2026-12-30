/* Edition 06 Phase 7 dead-CSS evidence collector: drives every screen/state and
   records every class token ever present in the DOM. A CSS rule is a prune
   candidate only if NONE of its classes appear here or verbatim in TS/HTML.
   Usage: IMPECCABLE_BROWSER=... EDITION06_LD_LIBRARY_PATH=... node tools/edition06-csscollect.mjs */
import { makeFixture, startServer, launch, settle, sleep } from "./edition06-harness.mjs";
import { writeFileSync, mkdirSync } from "node:fs";

const { server, origin } = await startServer(makeFixture(2000));
const browser = await launch();
const alive = new Set();

async function instrument(page) {
  await page.evaluateOnNewDocument(() => {
    window.__classes = new Set();
    const grab = (root) => {
      const els = root instanceof Element ? [root, ...root.querySelectorAll("*")] : root.querySelectorAll("*");
      for (const el of els) { const c = el.className; if (typeof c === "string" && c) for (const t of c.split(/\s+/)) window.__classes.add(t); }
    };
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "attributes" && m.attributeName === "class") { const c = m.target.className; if (typeof c === "string") for (const t of c.split(/\s+/)) window.__classes.add(t); }
        if (m.type === "childList") for (const n of m.addedNodes) if (n.nodeType === 1) grab(n);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    window.__grabAll = () => grab(document);
  });
}
async function harvest(page) {
  const found = await page.evaluate(() => { window.__grabAll?.(); return [...window.__classes]; }).catch(() => []);
  for (const c of found) alive.add(c);
}
async function visit(page, hash, actions = []) {
  await page.goto(`${origin}/index.html${hash}`, { waitUntil: "networkidle0", timeout: 60000 }).catch(() => {});
  await settle(page, 1300);
  for (const a of actions) { await a(page).catch((e) => console.log("  action fail:", String(e).slice(0, 80))); await harvest(page); }
  await harvest(page);
}
const fling = async (page) => { await page.evaluate(async () => { const o = document.querySelector(".outlet"); if (!o) return; for (const f of [0.3, 0.7, 0.15]) { o.scrollTo({ top: o.scrollHeight * f, behavior: "auto" }); await new Promise((r) => setTimeout(r, 450)); } o.scrollTo({ top: 0, behavior: "auto" }); }); await sleep(500); };
const clickText = (re) => async (page) => { await page.evaluate((src) => { const r = new RegExp(src, "i"); [...document.querySelectorAll("button,a")].find((b) => r.test(b.textContent || "") && b.offsetParent)?.click(); }, re.source); await sleep(600); };
const clickSel = (sel) => async (page) => { await page.evaluate((s) => document.querySelector(s)?.click(), sel); await sleep(600); };

const mob = await browser.newPage();
await mob.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await instrument(mob);
mob.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 120)));

await visit(mob, "#/discover", [fling, clickSel(".billboard-more"), clickText("read more"), clickText("less")]);
await visit(mob, "#/library", [fling, clickSel(".lib-filter"), clickSel(".lib-more"), async (p) => { await p.evaluate(() => { const t = document.querySelector(".tile.masonry-item"); const x = t.getBoundingClientRect(); t.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 3, pointerType: "touch", clientX: x.left + 10, clientY: x.top + 10, bubbles: true })); }); await sleep(650); }, async (p) => { await p.evaluate(() => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))); }]);
await visit(mob, "#/collections", [fling]);
await visit(mob, "#/creators", [fling]);
await visit(mob, "#/insights", [fling]);
await visit(mob, "#/history", [fling]);
await visit(mob, "#/settings", [fling, clickText("change"), clickText("cancel")]);
await visit(mob, "#/import", [fling]);
await visit(mob, "#/unreachable", []);
await visit(mob, "#/watch", [
  async (p) => { await p.evaluate(async () => { const st = document.querySelector(".watch"); const mk = (t, y) => new PointerEvent(t, { pointerId: 7, pointerType: "touch", clientX: 200, clientY: y, bubbles: true, isPrimary: true }); st.dispatchEvent(mk("pointerdown", 500)); for (let k = 1; k <= 4; k++) st.dispatchEvent(mk("pointermove", 500 - k * 40)); st.dispatchEvent(mk("pointerup", 340)); }); },
  clickText("info"), clickText("options"), clickText("more"),
]);
await sleep(500); await harvest(mob);
/* viewer via photo tile */
await visit(mob, "#/library", [async (p) => {
  await p.evaluate(() => { const t = [...document.querySelectorAll(".tile.masonry-item")].find((x) => !x.querySelector(".badge-dark")) || document.querySelector(".tile.masonry-item"); t?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  await sleep(900);
  await p.evaluate(() => { const v = document.querySelector(".viewer-stage, .viewer-media, .viewer img, .viewer video"); v?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); });
  await sleep(600);
  await p.keyboard.press("Escape").catch(() => {});
}]);
/* palette */
await visit(mob, "#/discover", [async (p) => {
  await p.click(".mobile-nav button:last-child").catch(() => {});
  await sleep(500);
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /command palette/i.test(b.textContent || "") && b.offsetParent)?.click());
  await sleep(800);
  await p.evaluate(() => { const i = document.querySelector(".palette-input"); if (i) { i.focus(); i.value = "zz"; i.dispatchEvent(new InputEvent("input", { bubbles: true })); } });
  await sleep(600);
  await p.keyboard.press("Escape").catch(() => {});
}]);
await mob.close();

const desk = await browser.newPage();
await desk.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await instrument(desk);
await visit(desk, "#/discover", [fling, clickText("more info"), clickSel(".hdr-back")]);
await visit(desk, "#/library", [fling, clickSel(".lib-filter"), clickSel(".lib-more")]);
await visit(desk, "#/watch", [clickText("info")]);
await visit(desk, "#/settings", [fling]);
await visit(desk, "#/collections", [fling]);
await visit(desk, "#/insights", [fling]);
await desk.close();

mkdirSync(".design-edition06/traces", { recursive: true });
writeFileSync(".design-edition06/traces/css-alive-classes.json", JSON.stringify([...alive].sort(), null, 1));
console.log(`alive classes: ${alive.size}`);
await browser.close();
server.close();
