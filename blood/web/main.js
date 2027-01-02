// saves — browser bootstrap for the Blood/WebAssembly build.
//
// Flow: prefetch the local-first library JSON, then `mount()` the vendored
// pkg/ui/web host with an `open` hook that (synchronously, before the first
// frame) opens the surface, ingests every export file, and restores the
// localStorage snapshot. After that the host drives all input/rendering; this
// module only places real <img>/<video> elements into Blood's `v.surface`
// portal slots (via the `__savesFrame` hook patched into host.js), forwards
// video progress back with `set_progress`, and persists snapshots.
import { mount } from './host.js'

const SNAPSHOT_KEY = 'saves-blood-snapshot-v1'
const SLOT_WATCH = 1
const SLOT_VIEWER = 2
const SLOT_HERO = 3
const URL_CAP = 16384
const SNAP_CAP0 = 1 << 21 // 2 MiB, grown on demand

const bootEl = document.getElementById('boot')
const fatalEl = document.getElementById('fatal')
const portalsEl = document.getElementById('portals')
let bootStage = 'Starting…'
let bootDone = false
const setBoot = text => { bootStage = text; if (bootEl) bootEl.textContent = text }
const showFatal = err => {
  console.error(err)
  if (bootEl) { bootEl.hidden = true }
  if (fatalEl) {
    fatalEl.hidden = false
    fatalEl.textContent = `saves failed to start: ${err?.message ?? err}`
  }
}

// ---------------------------------------------------------------------------
// Wasm bridge state. All scratch buffers are allocated once inside `open`
// (before the first step, so any linear-memory growth is harmless) and reused
// for every call — the frame hook must never trigger fresh growth, which
// would detach the host's borrowed plane views.
// ---------------------------------------------------------------------------
let api = null // { e, handle, bindingPtr, flagsPtr, urlPtr, snapPtr, snapCap }
const decoder = new TextDecoder()
const encoder = new TextEncoder()

function alloc(e, bytes) {
  const ptr = e.blood_alloc(bytes, 16) >>> 0
  if (!ptr) throw Error(`Wasm allocation failed (${bytes} bytes)`)
  return ptr
}

function callBytes(e, fn, handle, bytes) {
  const ptr = alloc(e, Math.max(bytes.length, 1))
  new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes)
  try {
    return fn(handle, ptr, bytes.length)
  } finally {
    e.blood_free(ptr, Math.max(bytes.length, 1))
  }
}

function readWords(ptr, n) {
  const buf = api.e.memory.buffer
  const dv = new DataView(buf, ptr, n * 4)
  const out = []
  for (let i = 0; i < n; i++) out.push(dv.getUint32(i * 4, true))
  return out
}

function readBinding(slotId) {
  try {
    if (!api.e.portal_binding(api.handle, slotId >>> 0, api.bindingPtr, 4)) return null
  } catch (err) {
    api.dead = true
    showFatal(err)
    return null
  }
  return readWords(api.bindingPtr, 4) // [kind, postIx, mediaIx, durationMs]
}

function readFlags() {
  try {
    if (!api.e.app_flags(api.handle, api.flagsPtr, 4)) return null
  } catch (err) {
    api.dead = true
    showFatal(err)
    return null
  }
  return readWords(api.flagsPtr, 4) // [playing, muted, loop, prefsBits]
}

function readMediaUrl(postIx, mediaIx, which) {
  let n = 0
  try {
    n = api.e.media_url(api.handle, postIx >>> 0, mediaIx >>> 0, which >>> 0, api.urlPtr, URL_CAP) >>> 0
  } catch (err) {
    api.dead = true
    showFatal(err)
    return ''
  }
  if (!n) return ''
  return decoder.decode(new Uint8Array(api.e.memory.buffer, api.urlPtr, Math.min(n, URL_CAP)))
}

function reportProgress(video) {
  if (!api || api.dead || !(video.duration > 0)) return
  const ratio = video.currentTime / video.duration
  if (!(ratio >= 0 && ratio <= 1)) return
  try {
    api.e.set_progress(api.handle, ratio)
  } catch (err) {
    api.dead = true
    showFatal(err)
  }
}

// ---------------------------------------------------------------------------
// Library prefetch. Candidates cover serving from the repo root
// (../../data), next to dist (../data), and a deployed site (./data).
// `?data=<url>` or window.__SAVES_DATA_BASE overrides the search.
// ---------------------------------------------------------------------------
async function fetchBytes(url) {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

async function prefetchLibrary() {
  const override = new URLSearchParams(location.search).get('data') || globalThis.__SAVES_DATA_BASE
  const candidates = override ? [override] : ['../../data/', '../data/', './data/']
  for (const base of candidates) {
    const main = await fetchBytes(`${base}x-posts.json`)
    if (!main) continue
    const files = [{ fn: 'load_library', bytes: main }]
    for (let i = 2; i <= 24; i++) {
      const cont = await fetchBytes(`${base}x-posts${i}.json`)
      if (cont) files.push({ fn: 'load_continuation', bytes: cont })
    }
    const reddit = await fetchBytes(`${base}r-posts.json`)
    if (reddit) files.push({ fn: 'load_reddit', bytes: reddit })
    return files
  }
  return []
}

// ---------------------------------------------------------------------------
// Snapshot persistence (stars, seen, progress, collections, history, prefs).
// ---------------------------------------------------------------------------
function saveSnapshot() {
  if (!api || api.dead) return
  try {
    let n = api.e.snapshot_state(api.handle, api.snapPtr, api.snapCap) >>> 0
    if (n >= api.snapCap && api.snapCap < 64 * 1024 * 1024) {
      api.e.blood_free(api.snapPtr, api.snapCap)
      api.snapCap *= 4
      api.snapPtr = alloc(api.e, api.snapCap)
      n = api.e.snapshot_state(api.handle, api.snapPtr, api.snapCap) >>> 0
    }
    const text = decoder.decode(new Uint8Array(api.e.memory.buffer, api.snapPtr, n))
    try { localStorage.setItem(SNAPSHOT_KEY, text) } catch { /* private mode */ }
  } catch (err) {
    api.dead = true
    showFatal(err)
  }
}

// ---------------------------------------------------------------------------
// Portal media elements, keyed by Blood surface slot id.
// slot 1 = Watch stage, 2 = Viewer, 3 = Discover hero, >=1000 = tile (1000+postIx)
// ---------------------------------------------------------------------------
const pool = new Map() // slotId -> { wrap, media, sig, lastProgress }

function makeMedia(kind, isStage) {
  let el
  if (kind === 2) {
    el = document.createElement('video')
    el.playsInline = true
    el.preload = isStage ? 'auto' : 'metadata'
  } else {
    el = document.createElement('img')
    el.alt = ''
    el.loading = 'lazy'
    el.decoding = 'async'
  }
  el.className = 'portal-media'
  return el
}

function syncMedia(entry, slotId, binding, flags) {
  const [kind, postIx, mediaIx] = binding
  const isStage = slotId === SLOT_WATCH || slotId === SLOT_VIEWER
  const isHero = slotId === SLOT_HERO
  let url = ''
  let poster = ''
  if (kind === 1) {
    poster = readMediaUrl(postIx, mediaIx, 0)
    url = poster || readMediaUrl(postIx, mediaIx, 1)
  } else if (kind === 3) {
    poster = readMediaUrl(postIx, mediaIx, 0)
    url = readMediaUrl(postIx, mediaIx, 1) || poster
  } else if (kind === 2) {
    if (slotId >= 1000) {
      url = readMediaUrl(postIx, mediaIx, 0) // tiles: poster stills only
      return syncStill(entry, kind, url, '')
    }
    poster = readMediaUrl(postIx, mediaIx, 0)
    url = readMediaUrl(postIx, mediaIx, 1) || readMediaUrl(postIx, mediaIx, 2)
    if (url.includes('.m3u8')) url = readMediaUrl(postIx, mediaIx, 2)
  }
  if (!url && !poster) return
  const sig = `${kind}:${postIx}:${mediaIx}:${url}:${poster}`
  if (entry.sig !== sig) {
    entry.sig = sig
    if (entry.hls) { try { entry.hls.destroy() } catch { /* ignore */ } entry.hls = null }
    const el = makeMedia(kind, isStage)
    // X "GIFs" are really short mp4s: they need a <video>, not an <img>.
    const wantsVideo = kind === 2 || /\.(mp4|webm|mov|m3u8)(\?|#|$)/i.test(url)
    if (wantsVideo) {
      const video = el.tagName === 'VIDEO' ? el : makeMedia(2, isStage)
      // HLS needs MSE on Chrome/Firefox (hls.js, lazy-loaded like the
      // production player); Safari plays .m3u8 natively.
      if (/\.m3u8(\?|#|$)/i.test(url) && !nativeHls(video)) {
        const sigNow = sig
        loadHls().then(Hls => {
          if (entry.sig !== sigNow || entry.media !== video) return
          if (!Hls) { video.src = url; return }
          const hls = new Hls({ enableWorker: false, lowLatencyMode: false, maxBufferLength: 30, backBufferLength: 10, capLevelToPlayerSize: true, startLevel: -1 })
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (!data || !data.fatal) return
            try {
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.loadSource(url)
              else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError()
            } catch { /* ignore */ }
          })
          hls.loadSource(url)
          hls.attachMedia(video)
          entry.hls = hls
        }).catch(() => { if (entry.sig === sigNow) video.src = url })
      } else {
        video.src = url
      }
      if (poster) video.poster = poster
      video.loop = !!(flags && flags[2])
      video.muted = !!(flags && flags[1])
      const entryRef = entry
      video.addEventListener('timeupdate', () => {
        if (!isStage) return
        const now = performance.now()
        if (now - (entryRef.lastProgress || 0) < 2000) return
        entryRef.lastProgress = now
        reportProgress(video)
      })
      video.addEventListener('pause', () => { if (isStage) reportProgress(video) })
      video.addEventListener('ended', () => { if (isStage) reportProgress(video) })
      entry.media = video
    } else {
      el.src = url
      entry.media = el
    }
    entry.wrap.replaceChildren(entry.media)
  }
  const media = entry.media
  if (media && media.tagName === 'VIDEO') {
    const wantMuted = !!(flags && flags[1])
    if (media.muted !== wantMuted) media.muted = wantMuted
    const wantLoop = !!(flags && flags[2])
    if (media.loop !== wantLoop) media.loop = wantLoop
    const wantPlaying = !!(flags && flags[0])
    if (wantPlaying && media.paused) media.play().catch(() => {})
    else if (!wantPlaying && !media.paused) media.pause()
    void isHero
  }
}

function syncStill(entry, kind, url, poster) {
  if (!url) return
  const sig = `${kind}:still:${url}`
  if (entry.sig === sig) return
  entry.sig = sig
  if (entry.hls) { try { entry.hls.destroy() } catch { /* ignore */ } entry.hls = null }
  const el = makeMedia(1, false)
  el.src = url
  if (poster) el.dataset.poster = poster
  entry.media = el
  entry.wrap.replaceChildren(el)
}

// Called by the patched host after every committed frame (see host.js).
function syncFrame(frame) {
  if (!api || api.dead || !frame || !frame.surfaces) return
  const flags = readFlags()
  const seen = new Set()
  for (const s of frame.surfaces) {
    if (!s.visible) continue
    const [x, y, w, h] = s.rect
    if (!(w > 0 && h > 0)) continue
    seen.add(s.slotId)
    let entry = pool.get(s.slotId)
    if (!entry) {
      const wrap = document.createElement('div')
      wrap.className = 'portal-slot'
      portalsEl.appendChild(wrap)
      entry = { wrap, media: null, sig: '', lastProgress: 0, hls: null }
      pool.set(s.slotId, entry)
    }
    entry.wrap.style.display = ''
    entry.wrap.style.width = `${w}px`
    entry.wrap.style.height = `${h}px`
    entry.wrap.style.transform = `translate3d(${x}px, ${y}px, 0)`
    entry.wrap.style.borderRadius = `${Math.max(0, (s.radii && s.radii[0]) || 0)}px`
    const binding = readBinding(s.slotId)
    if (!binding || binding[0] === 0) {
      entry.sig = ''
      if (entry.hls) { try { entry.hls.destroy() } catch { /* ignore */ } entry.hls = null }
      entry.wrap.replaceChildren()
      entry.media = null
      continue
    }
    syncMedia(entry, s.slotId, binding, flags)
  }
  for (const [slotId, entry] of pool) {
    if (!seen.has(slotId)) entry.wrap.style.display = 'none'
  }
}
globalThis.__savesFrame = syncFrame

// ---------------------------------------------------------------------------
// HLS: native on Safari, hls.js (MSE) everywhere else. The 415 KB vendor
// script is fetched lazily on first need, mirroring the production player.
// ---------------------------------------------------------------------------
let hlsLoading = null
function nativeHls(video) {
  try { return !!video.canPlayType && video.canPlayType('application/vnd.apple.mpegurl') !== '' } catch { return false }
}
function hlsApi() {
  return typeof window !== 'undefined' && window.Hls && window.Hls.isSupported && window.Hls.isSupported() ? window.Hls : null
}
function loadHls() {
  const ready = hlsApi()
  if (ready || (typeof window !== 'undefined' && window.Hls)) return Promise.resolve(ready)
  if (hlsLoading) return hlsLoading
  hlsLoading = (async () => {
    // dist/ carries hls.min.js next to main.js (build.sh copies it from
    // ../../vendor); the second candidate covers serving blood/web directly.
    for (const candidate of ['./hls.min.js', '../../vendor/hls.min.js']) {
      const ok = await new Promise(resolve => {
        const script = document.createElement('script')
        script.src = candidate
        script.async = true
        script.onload = () => resolve(true)
        script.onerror = () => resolve(false)
        document.head.appendChild(script)
      })
      if (ok) break
    }
    const api2 = hlsApi()
    if (!api2) hlsLoading = null
    return api2
  })()
  return hlsLoading
}

// ---------------------------------------------------------------------------
// Deployment gate (site.config.js -> window.XREELS_SITE), mirroring the
// production PWA: `closed` refuses to boot; a configured hash/password asks
// on every load (nothing is stored); a file:// copy is never gated. The
// production build's opening-hours windows are not ported (see README).
// ---------------------------------------------------------------------------
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
}

function deploymentGate() {
  const cfg = globalThis.XREELS_SITE || {}
  const gateEl = document.getElementById('gate')
  const formEl = document.getElementById('gate-form')
  const inputEl = document.getElementById('gate-input')
  const hintEl = document.getElementById('gate-hint')
  const errorEl = document.getElementById('gate-error')
  const titleEl = document.getElementById('gate-title')
  if (titleEl) titleEl.textContent = String(cfg.title || 'saves')
  if (cfg.closed === true) {
    if (gateEl) {
      gateEl.hidden = false
      if (hintEl) { hintEl.hidden = false; hintEl.textContent = String(cfg.closedNotice || 'This library has been closed by its owner.') }
      if (formEl) formEl.hidden = true
    }
    return Promise.resolve(false)
  }
  const enabled = !!(cfg.hash || cfg.password)
  if (!enabled || location.protocol === 'file:' || !gateEl || !formEl || !inputEl) return Promise.resolve(true)
  if (cfg.hint && hintEl) { hintEl.hidden = false; hintEl.textContent = String(cfg.hint) }
  gateEl.hidden = false
  return new Promise(resolve => {
    const onSubmit = e => {
      e.preventDefault()
      void (async () => {
        const pw = inputEl.value
        let ok = false
        try {
          ok = cfg.hash
            ? (await sha256Hex(`${cfg.salt || ''}:${pw}`)) === String(cfg.hash).toLowerCase()
            : pw === String(cfg.password)
        } catch { ok = false }
        if (ok) {
          gateEl.hidden = true
          formEl.removeEventListener('submit', onSubmit)
          resolve(true)
        } else {
          if (errorEl) errorEl.hidden = false
          inputEl.value = ''
          inputEl.focus()
        }
      })()
    }
    formEl.addEventListener('submit', onSubmit)
    inputEl.focus()
  })
}

// ---------------------------------------------------------------------------
// Drag-and-drop import: dropping export JSON anywhere ingests it through the
// same exports the prefetch path uses. Format is sniffed from the payload
// shape (X bookmarks carry tweet_id items; Reddit carries fullname/author).
// ---------------------------------------------------------------------------
function sniffFormat(bytes) {
  try {
    const parsed = JSON.parse(decoder.decode(bytes))
    const arr = Array.isArray(parsed) ? parsed : (parsed?.bookmarks || parsed?.posts || parsed?.rows || [])
    const first = arr[0] && typeof arr[0] === 'object' ? arr[0] : {}
    const src = String(parsed?.source || '')
    if (src.includes('reddit') || 'fullname' in first) return 'load_reddit'
    if ('tweet_id' in first || Array.isArray(parsed?.bookmarks)) return 'load_library'
    if ('author' in first && ('media' in first || 'score' in first || 'comments' in first)) return 'load_reddit'
    return 'load_generic'
  } catch { return 'load_generic' }
}

function installDropImport() {
  let depth = 0
  addEventListener('dragover', e => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' })
  addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('dropping') })
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping') })
  addEventListener('drop', async e => {
    e.preventDefault()
    depth = 0
    document.body.classList.remove('dropping')
    if (!api || api.dead) return
    const files = Array.from(e.dataTransfer?.files || []).filter(f => /\.json$/i.test(f.name))
    if (!files.length) return
    let total = 0
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const fn = sniffFormat(bytes)
        total = Number(callBytes(api.e, api.e[fn], api.handle, bytes)) || total
      } catch (err) { console.warn('drop import failed:', file.name, err) }
    }
    if (total) { setBoot(`${total} posts in library`); saveSnapshot() }
  })
}

// ---------------------------------------------------------------------------
// Boot.
// ---------------------------------------------------------------------------
async function boot() {
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register(new URL('sw.js', import.meta.url)).catch(() => {})
  }
  if (!(await deploymentGate())) return
  const watchdog = setTimeout(() => {
    if (!bootDone) showFatal(Error(`The app did not start within 20 seconds (stuck at “${bootStage}”). Hard-refresh once (Ctrl+Shift+R) to clear the cached shell, and try a current Chrome/Edge with WebGPU enabled.`))
  }, 20000)
  setBoot('Loading library…')
  const files = await prefetchLibrary()
  let loadedPosts = 0

  const open = (e, width, height, reduced) => {
    const handle = e.open_surface(width, height, reduced)
    if (!handle) throw Error('open_surface returned a null handle')
    api = {
      e, handle, dead: false,
      bindingPtr: alloc(e, 16),
      flagsPtr: alloc(e, 16),
      urlPtr: alloc(e, URL_CAP),
      snapPtr: alloc(e, SNAP_CAP0),
      snapCap: SNAP_CAP0,
    }
    for (const f of files) {
      loadedPosts = Number(callBytes(e, e[f.fn], handle, f.bytes)) || loadedPosts
    }
    let saved = null
    try { saved = localStorage.getItem(SNAPSHOT_KEY) } catch { /* ignore */ }
    if (saved) callBytes(e, e.restore_state, handle, encoder.encode(saved))
    return handle
  }

  const root = document.getElementById('app')
  const wasmUrl = new URL('surface.wasm', import.meta.url).href
  const probe = await fetch(wasmUrl, { method: 'HEAD' }).catch(() => null)
  if (!probe || !probe.ok) {
    throw Error('surface.wasm is not deployed yet — build the Blood app (blood/web/build.sh) so the deployment contains it.')
  }
  setBoot('Starting renderer…')
  await Promise.race([
    mount(root, {
      wasm: wasmUrl,
      open,
      captureScroll: true,
      backend: 'auto',
      onError: showFatal,
    }),
    new Promise((_, reject) => setTimeout(() => reject(Error('Renderer did not start within 20 seconds — WebGPU may be unavailable or blocked in this browser. Try a current Chrome/Edge.')), 20000)),
  ])
  bootDone = true
  clearTimeout(watchdog)
  setBoot(files.length ? `${loadedPosts} posts loaded` : 'No library files found — open Import for help')
  setInterval(saveSnapshot, 4000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSnapshot() })
  addEventListener('pagehide', saveSnapshot)
  installDropImport()
}

boot().catch(showFatal)
