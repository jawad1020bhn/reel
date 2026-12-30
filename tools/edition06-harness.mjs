/* Edition 06 evidence harness (dev-only, never shipped).
 * Serves the repo over a local HTTP server with a synthetic 2,000-post fixture
 * injected at /data/posts.js, launches Chromium via puppeteer-core, and offers
 * screenshot/trace helpers. Browser binary comes from IMPECCABLE_BROWSER (the
 * repo convention); EDITION06_LD_LIBRARY_PATH is forwarded to the browser
 * process env for sandboxes whose Chromium needs locally built NSS libs.
 * Nothing here touches the real library: /data/* is answered by the fixture
 * or 404, exactly like tests/ui.test.mjs. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

export const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const MIME = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webm": "video/webm" };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* deterministic PRNG so every run uses the identical fixture */
export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["mira", "noor", "kaito", "lena", "omar", "ines", "yuki", "rafael", "sana", "tomas", "aya", "felix", "nadia", "joel", "rhea", "camille", "boris", "hana", "dario", "sol"];
const LAST = ["films", "frames", "waves", "studio", "archive", "loops", "sketches", "cuts", "daily", "notes", "reels", "prints", "field", "room", "signal", "orbit", "atlas", "local", "north", "slow"];
const CAPTIONS = [
  "Late light through the studio blinds, no filter needed.",
  "A 40-second take from the roof — wind almost took the mic.",
  "Testing the new lens on the harbour at dawn.",
  "Montage cut: three cities, one train window.",
  "Sketchbook page, finally scanned properly.",
  "The rehearsal nobody filmed, filmed.",
  "Colour test: teal shadows against warm skin tones.",
  "One continuous shot, tripod held by a stack of books.",
  "Poster frames from the short, week twelve.",
  "Rain on the skylight, recorded for the soundscape track.",
];
const ASPECTS = [[360, 640], [360, 640], [450, 810], [600, 750], [640, 640], [640, 360], [480, 640], [720, 900]];

/** Synthetic library: `count` posts (default 2000). Media URLs are served by
 *  the harness itself (/__fx/...) so no network and no private bytes. */
export function makeFixture(count = 2000, seed = 20261230) {
  const rnd = mulberry32(seed);
  const users = [];
  for (let i = 0; i < 64; i++) users.push(`${FIRST[i % FIRST.length]}_${LAST[Math.floor(i / FIRST.length)] ?? i}`);
  const now = Date.now();
  const posts = [];
  for (let i = 0; i < count; i++) {
    const user = users[Math.floor(rnd() * users.length)];
    const [w, h] = ASPECTS[Math.floor(rnd() * ASPECTS.length)];
    const isVideo = rnd() < 0.55;
    const broken = rnd() < 0.02;
    const hue = Math.floor(rnd() * 360);
    const media = {
      kind: isVideo ? "video" : "photo",
      thumb: `/__fx/p/${i}/${w}x${h}.svg`,
      poster: `/__fx/p/${i}/${w}x${h}.svg`,
      width: w, height: h, aspect: w / h,
      duration: isVideo ? 8 + Math.floor(rnd() * 180) : 0,
      sources: isVideo ? [{ url: broken ? "/__fixtures/missing.webm" : "/__fixtures/clip.webm", type: "video/webm" }] : [],
    };
    posts.push({
      id: `fx-${i}`,
      text: CAPTIONS[Math.floor(rnd() * CAPTIONS.length)],
      createdAt: now - Math.floor(rnd() * 400) * 86400000,
      savedAt: now - Math.floor(rnd() * 380) * 86400000,
      order: i,
      author: { username: user, name: user.replace("_", " "), avatar: `/__fx/a/${user}/${hue}.svg` },
      metrics: { likes: Math.floor(rnd() * 50000), views: Math.floor(rnd() * 900000) },
      media: [media],
      flags: rnd() < 0.08 ? { starred: true } : {},
      hashtags: ["fixture"],
    });
  }
  return { export_version: "xreels-1", posts };
}

function posterSvg(seedIdx, w, h) {
  const rnd = mulberry32(seedIdx * 7919 + 13);
  const hue = Math.floor(rnd() * 360);
  const hue2 = (hue + 60 + Math.floor(rnd() * 120)) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 32%)"/><stop offset="1" stop-color="hsl(${hue2} 60% 16%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${(w * (0.25 + rnd() * 0.5)) | 0}" cy="${(h * (0.3 + rnd() * 0.4)) | 0}" r="${(Math.min(w, h) * 0.18) | 0}" fill="hsl(${hue2} 70% 55% / 0.8)"/><text x="16" y="${h - 18}" fill="#fff" font-family="sans-serif" font-size="${Math.max(13, (w / 14) | 0)}" opacity="0.85">fx-${seedIdx}</text></svg>`;
}
function avatarSvg(user, hue) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="hsl(${hue ?? 210} 45% 30%)"/><text x="48" y="62" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44">${(user[0] || "?").toUpperCase()}</text></svg>`;
}

export async function startServer(fixture) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const p = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      if (p === "/data/posts.js") {
        res.setHeader("Content-Type", "application/javascript");
        return res.end(fixture === null ? "window.XREELS_DATA = null;" : `window.XREELS_DATA = ${JSON.stringify(fixture)};`);
      }
      if (p === "/site.config.js") { res.setHeader("Content-Type", "application/javascript"); return res.end("window.XREELS_SITE = {};"); }
      if (p === "/data/deleted-posts.js") { res.setHeader("Content-Type", "application/javascript"); return res.end("window.XREELS_DELETED_IDS = [];"); }
      if (p.startsWith("/__fx/p/")) {
        const m = p.match(/^\/__fx\/p\/(\d+)\/(\d+)x(\d+)\./);
        if (m) { res.setHeader("Content-Type", "image/svg+xml"); res.setHeader("Cache-Control", "public, max-age=86400"); return res.end(posterSvg(+m[1], +m[2], +m[3])); }
      }
      if (p.startsWith("/__fx/a/")) {
        const m = p.match(/^\/__fx\/a\/([^/]+)\/(\d+)?\.svg$/);
        res.setHeader("Content-Type", "image/svg+xml"); res.setHeader("Cache-Control", "public, max-age=86400");
        return res.end(avatarSvg(m ? m[1] : "?", m && m[2] ? +m[2] : 210));
      }
      if (p.startsWith("/data/")) { res.statusCode = 404; return res.end(); }
      const path = resolve(ROOT, p === "/__fixtures/clip.webm" ? "tests/fixtures/clip.webm" : "." + p);
      if (!path.startsWith(ROOT + sep) && path !== ROOT) { res.statusCode = 403; return res.end(); }
      const body = await readFile(path);
      res.setHeader("Content-Type", MIME[extname(path)] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      if (range) {
        const start = Number(range[1]), end = Math.min(body.length - 1, range[2] ? Number(range[2]) : body.length - 1);
        res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${body.length}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
        return res.end(body.subarray(start, end + 1));
      }
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise((done) => server.listen(0, "0.0.0.0", done));
  return { server, origin: `http://localhost:${server.address().port}` };
}

export const VIEWPORTS = {
  "360x740": { width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  "412x915": { width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  "1440x900": { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
};

export async function launch() {
  const executablePath = process.env.IMPECCABLE_BROWSER || process.env.CHROME_PATH;
  if (!executablePath) throw new Error("Set IMPECCABLE_BROWSER=/path/to/chrome (puppeteer-core does not download a browser).");
  const env = { ...process.env };
  if (process.env.EDITION06_LD_LIBRARY_PATH) env.LD_LIBRARY_PATH = process.env.EDITION06_LD_LIBRARY_PATH;
  const browser = await puppeteer.launch({
    executablePath, headless: true, env,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--mute-audio", "--disable-gpu", "--use-gl=swiftshader",
      "--autoplay-policy=no-user-gesture-required",
      "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"],
  });
  return browser;
}

/** Wait until the outlet's loading skeleton is gone (or timeout), then settle. */
export async function settle(page, ms = 900) {
  try {
    await page.waitForFunction(() => {
      const splash = document.querySelector(".splash");
      const splashDone = !splash || splash.classList.contains("out") || getComputedStyle(splash).visibility === "hidden";
      return splashDone && !document.querySelector(".feature-loading") && !!document.querySelector(".outlet > *");
    }, { timeout: 8000 });
  } catch { /* screenshot anyway; failure will be visible */ }
  await sleep(ms);
}

export async function shot(page, dir, name) {
  const path = resolve(dir, name);
  await page.screenshot({ path, type: "jpeg", quality: 72 });
  return path;
}
