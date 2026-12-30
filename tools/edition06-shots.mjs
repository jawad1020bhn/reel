/* Edition 06 screenshot pass (dev-only). Usage:
 *   IMPECCABLE_BROWSER=/path/chrome node tools/edition06-shots.mjs before
 * Writes .design-edition06/shots/<tag>-<screen>-<viewport>.jpg and prints a
 * JSON results line per shot. A failed shot is reported, never hidden. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, VIEWPORTS, launch, startServer, makeFixture, settle, shot, sleep } from "./edition06-harness.mjs";

const tag = process.argv[2] || "before";
const dir = resolve(ROOT, ".design-edition06/shots");
mkdirSync(dir, { recursive: true });
const fixture = makeFixture(2000);
const firstVideo = fixture.posts.find((p) => p.media[0].kind === "video");
const firstUser = fixture.posts[0].author.username;
const { server, origin } = await startServer(fixture);
const browser = await launch();
const results = [];

async function pageAt(vp) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on("pageerror", (e) => console.error("  [pageerror]", String(e).slice(0, 160)));
  return page;
}
async function go(page, route) {
  await page.goto(`${origin}/index.html#/${route}`, { waitUntil: "load", timeout: 30000 });
  await settle(page);
}
async function take(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log("ok  ", name); }
  catch (e) { results.push({ name, ok: false, error: String(e).slice(0, 200) }); console.log("FAIL", name, String(e).slice(0, 120)); }
}

const MOBILE_FULL = [
  ["discover", "discover"],
  ["library", "library"],
  ["watch", `watch?post=${firstVideo.id}`],
  ["collections", "collections"],
  ["creators", `creators/${firstUser}`],
  ["insights", "insights"],
  ["history", "history"],
  ["settings", "settings"],
  ["unreachable", "unreachable"],
];

for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
  const screens = vpName === "412x915" ? MOBILE_FULL : MOBILE_FULL.slice(0, 3).concat(vpName === "1440x900" ? [["insights", "insights"]] : []);
  for (const [label, route] of screens) {
    const page = await pageAt(vp);
    await take(`${tag}-${label}-${vpName}`, async () => {
      await go(page, route);
      await shot(page, dir, `${tag}-${label}-${vpName}.jpg`);
    });
    await page.close().catch(() => {});
  }
}

/* 412 special shots: scrolled discover, viewer from a tile, palette */
{
  const page = await pageAt(VIEWPORTS["412x915"]);
  await take(`${tag}-discover-scrolled-412x915`, async () => {
    await go(page, "discover");
    await page.evaluate(() => { const o = document.querySelector(".outlet"); if (o) o.scrollTop = 1400; });
    await sleep(700);
    await shot(page, dir, `${tag}-discover-scrolled-412x915.jpg`);
  });
  await take(`${tag}-viewer-412x915`, async () => {
    await go(page, "discover");
    await page.evaluate(() => document.querySelector(".rail-item .tile, .tile")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await sleep(1200);
    await shot(page, dir, `${tag}-viewer-412x915.jpg`);
  });
  await take(`${tag}-palette-412x915`, async () => {
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(400);
    await go(page, "discover");
    /* same-URL goto may keep the viewer overlay mounted; force a clean reload */
    await page.reload({ waitUntil: "load" }).catch(() => {});
    await settle(page);
    /* Real mobile path: dock More -> "Command palette" (the header command button
       is display:none <768px; Ctrl+K needs a hardware keyboard). The previous
       version captured the header search field, not the palette. */
    await page.click(".mobile-nav button:last-child").catch(() => {});
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /command palette/i.test(b.textContent || "") && b.offsetParent), { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /command palette/i.test(b.textContent || "") && b.offsetParent)?.click());
    await page.waitForFunction(() => document.querySelector(".palette-input"), { timeout: 8000 }).catch(() => {});
    const palOk = await page.evaluate(() => { const i = document.querySelector(".palette-input"); if (!i) return false; i.focus(); i.value = "aya"; i.dispatchEvent(new InputEvent("input", { bubbles: true, data: "aya" })); return true; });
    if (!palOk) console.log("WARN palette-input missing — shot will show the page, not the palette");
    await sleep(600);
    await shot(page, dir, `${tag}-palette-412x915.jpg`);
  });
  await page.close().catch(() => {});
}

await browser.close();
server.close();
writeFileSync(resolve(dir, `${tag}-manifest.json`), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} shots ok`);
process.exit(failed.length ? 1 : 0);
