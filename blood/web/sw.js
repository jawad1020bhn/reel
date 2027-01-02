/* sw.js — service worker for the Blood/WebAssembly build of saves.
 *
 * Mirrors the production PWA's strategy (see ../../sw.js), trimmed to what
 * this build serves:
 *   shell-*  the app itself (html, host JS, surface.wasm, ui.wgsl, icons,
 *            library JSON). Stale-while-revalidate.
 *   media-*  twimg/reddit media bytes. Cache-first, full 200s only, so
 *            seeking inside an already-watched clip is free.
 *
 * site.config.js (the deployment passcode config) is NEVER cached: the gate
 * is checked on every boot. Range requests are passed to the network and
 * never stored (they are partial responses). Every handler falls back to
 * the network on any error; unknown requests pass straight through.
 *
 * Bump VERSION whenever the shell changes: with stale-while-revalidate the
 * first load after a deploy serves the previous shell, so a fix can look
 * like it did nothing on an installed PWA until the cache name changes. */

const VERSION = 'blood-v2';
const SHELL_CACHE = `saves-blood-shell-${VERSION}`;
const MEDIA_CACHE = `saves-blood-media-${VERSION}`;
const CURRENT = new Set([SHELL_CACHE, MEDIA_CACHE]);
const MEDIA_MAX_ENTRY = 24 * 1024 * 1024;

/* Same hosts the page CSP already permits for media. */
const MEDIA_HOSTS = [
  'video.twimg.com',
  'pbs.twimg.com',
  'commondatastorage.googleapis.com',
  'v.redd.it',
  'preview.redd.it',
  'i.redd.it',
  'external-preview.redd.it',
];

/* App shell files precached on install (missing ones — e.g. surface.wasm
   in an unbuilt checkout — are skipped, not fatal). */
const PRECACHE = [
  './',
  './index.html',
  './main.js',
  './host.js',
  './abi.js',
  './editor.js',
  './render.js',
  './touch.js',
  './trap.js',
  './viewport.js',
  './window.js',
  './surface.wasm',
  './ui.wgsl',
  './hls.min.js',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

const isMediaRequest = (req) => {
  const url = new URL(req.url);
  if (!MEDIA_HOSTS.includes(url.hostname)) return false;
  return req.destination === 'video' || req.destination === 'audio' || req.destination === 'image' ||
    /\.(mp4|m4a|m4s|webm|ts|jpe?g|png|webp|avif|gif|mp3|aac)(\?|$)/i.test(url.pathname) ||
    req.headers.get('range') !== null;
};

const NEVER_CACHE = [/site\.config\.js$/];

const sameOriginShell = (req) => {
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return false;
  if (NEVER_CACHE.some((re) => re.test(url.pathname))) return false;
  if (url.pathname === '/' || url.pathname === '') return true;
  return /\.(html|js|css|json|webmanifest|wasm|wgsl|woff2?|svg|png|webp|ico)$/i.test(url.pathname);
};

const isFullResponse = (res) =>
  res && res.status === 200 && res.body && !res.headers.get('content-range');

async function putCached(cacheName, req, res) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(req, res.clone());
  } catch { /* quota / opaque — the network response above already served */ }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then((res) => {
    if (isFullResponse(res)) putCached(SHELL_CACHE, req, res);
    return res;
  }).catch(() => null);
  if (cached) {
    network.catch(() => {});
    return cached;
  }
  const res = await network;
  if (res) return res;
  throw new Error('offline and not cached: ' + req.url);
}

async function cacheFirstMedia(req) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  const len = Number(res.headers.get('content-length') || 0);
  if (isFullResponse(res) && (!len || len <= MEDIA_MAX_ENTRY)) putCached(MEDIA_CACHE, req, res);
  return res;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    for (const path of PRECACHE) {
      try {
        const req = new Request(new URL(path, self.location.href), { cache: 'reload' });
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res);
      } catch { /* absent in this deployment — runtime caching will fill it */ }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => !CURRENT.has(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.get('range') !== null) return; // partial media: network owns it
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (NEVER_CACHE.some((re) => re.test(url.pathname))) return;
  if (isMediaRequest(req)) {
    event.respondWith(cacheFirstMedia(req).catch(() => fetch(req)));
    return;
  }
  if (sameOriginShell(req)) {
    event.respondWith(staleWhileRevalidate(req));
  }
});
