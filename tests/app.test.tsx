/* An app-level smoke test in jsdom: mount the real App, feed it the real export,
   walk the routes and the palette, and fail on anything React reports.
   No browser, no WebGL: the kit is documented to fall back to plain frosted glass
   when WebGL2 is absent, which is exactly the path this test takes. */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'

const root = process.env.SAVES_ROOT || process.cwd()

const dom = new JSDOM('<!doctype html><html class="dark" data-motion="full"><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})

const { window } = dom
const globalAny = globalThis as any

/* Everything the app (and the vendored glass engine) expects from a browser. */
globalAny.window = window
globalAny.document = window.document
Object.defineProperty(globalAny, 'navigator', { value: window.navigator, configurable: true, writable: true })
globalAny.location = window.location
globalAny.history = window.history
/* jsdom keeps its DOM classes on the window; UI SDK and the kit reference them
   as globals, so copy every HTML/SVG/event class over. */
for (const key of Object.getOwnPropertyNames(window)) {
  if (!/^(HTML|SVG|DOM|CSS|Node|Element|Event|Custom|Mouse|Pointer|Keyboard|Focus|Input|Touch|Wheel|Animation|Range|Text|Document)/.test(key)) continue
  if (key in globalAny) continue
  try {
    globalAny[key] = (window as any)[key]
  } catch {
    /* read-only global: leave Node's own */
  }
}
globalAny.Event = window.Event
globalAny.CustomEvent = window.CustomEvent
globalAny.MouseEvent = window.MouseEvent
globalAny.PointerEvent = window.PointerEvent || window.MouseEvent
globalAny.KeyboardEvent = window.KeyboardEvent
globalAny.FocusEvent = window.FocusEvent
globalAny.DOMRect = window.DOMRect
globalAny.getComputedStyle = window.getComputedStyle.bind(window)
globalAny.requestAnimationFrame = (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16)
globalAny.cancelAnimationFrame = (handle: number) => clearTimeout(handle)
globalAny.localStorage = window.localStorage
globalAny.sessionStorage = window.sessionStorage
globalAny.Image = window.Image
globalAny.matchMedia =
  window.matchMedia ||
  ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }))
window.matchMedia = globalAny.matchMedia

class Observer {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return []
  }
}
globalAny.IntersectionObserver = Observer
globalAny.ResizeObserver = Observer
window.IntersectionObserver = Observer as any
window.ResizeObserver = Observer as any

window.HTMLMediaElement.prototype.play = function play() {
  return Promise.resolve()
}
window.HTMLMediaElement.prototype.pause = function pause() {}
window.HTMLMediaElement.prototype.load = function load() {}
window.scrollTo = (() => {}) as any
window.Element.prototype.scrollBy = function scrollBy() {}
window.Element.prototype.scrollTo = function scrollTo() {}
window.Element.prototype.animate = function animate() {
  return {
    cancel() {},
    finish() {},
    play() {},
    pause() {},
    finished: Promise.resolve(),
    onfinish: null,
    oncancel: null,
    currentTime: 0,
    playState: 'finished',
    effect: { getComputedTiming: () => ({ endTime: 0 }) },
  } as any
}
window.Element.prototype.getAnimations = function getAnimations() {
  return []
}
window.document.getAnimations = () => []
;(window as any).Animation = class {
  cancel(): void {}
  finish(): void {}
}
window.PointerEvent = globalAny.PointerEvent

/* The export, served from disk exactly as the dev server would. */
/* One X file and the Reddit file are enough to mount every screen; the full
   13 MB window is exercised by tests/data.test.ts. */
const files = new Map<string, string>([
  ['/data/x-posts.json', 'x-posts.json'],
  ['/data/r-posts.json', 'r-posts.json'],
])
globalAny.fetch = async (input: string) => {
  const name = files.get(String(input))
  if (!name) return new Response('missing', { status: 404 })
  return new Response(await readFile(`${root}/data/${name}`, 'utf8'), { status: 200 })
}

/* React must not lose a single warning or error. */
const problems: string[] = []
const originalError = console.error
const originalWarn = console.warn
console.error = (...args: unknown[]) => {
  const text = args.map(String).join(' ')
  /* jsdom has no canvas and no WebGL; the kit falls back by design. */
  if (!/Not implemented|getContext|WebGL/.test(text)) problems.push(`error: ${text}`)
  originalError(...args)
}
console.warn = (...args: unknown[]) => {
  const text = args.map(String).join(' ')
  if (!/not wrapped in act|WebGL|getContext|Not implemented/i.test(text)) problems.push(`warn: ${text}`)
  originalWarn(...args)
}

window.addEventListener('unhandledrejection', (event) => problems.push(`rejection: ${String((event as any).reason)}`))
process.on('uncaughtException', (error) => {
  console.log('uncaught:', error)
  process.exit(2)
})

/* A deployment carries a passcode, so the gate is the first thing a visitor sees.
   The boot splash has to be handed over from the boot: if a screen owns it, a gated
   deployment sits on "Opening your library" over the passcode form forever. */
const PASSCODE = 'hunter2'
const SALT = 't3st-salt'
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SALT}:${PASSCODE}`)))]
  .map((byte) => byte.toString(16).padStart(2, '0'))
  .join('')
;(window as any).XREELS_SITE = { closed: false, salt: SALT, hash: digest, hint: '', title: 'saves' }
window.history.replaceState({}, '', '/?gate=1')

const splashNode = window.document.createElement('div')
splashNode.id = 'boot-splash'
splashNode.innerHTML = '<div class="bs-wrap"><p class="bs-label">Opening your library</p></div>'
window.document.body.appendChild(splashNode)

const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  setter.call(field, value)
  field.dispatchEvent(new window.Event('input', { bubbles: true }))
}

const submitForm = (form: HTMLFormElement): void => {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
}

/* The real entry point: ErrorBoundary, splash handoff and App, mounted into #root. */
await import('../src/main')

const container = window.document.getElementById('root')!

const settle = async (ms = 120): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

const text = (): string => window.document.body.textContent || ''

await settle(900)
assert.ok(container.childElementCount > 0, 'the app mounted')

/* The gate, not the app: the splash still has to be gone. */
const splashLeft = window.document.getElementById('boot-splash')
assert.equal(!splashLeft || splashLeft.classList.contains('is-done'), true, 'the boot splash is handed over even while the gate is closed')
assert.match(text(), /one passcode away/i, 'the passcode gate renders')
assert.equal(text().includes('WatchDiscoverLibrary'), false, 'the dock stays closed until the passcode is entered')

const gateForm = window.document.querySelector<HTMLFormElement>('form')!
const passcode = window.document.getElementById('site-passcode') as HTMLInputElement | null
assert.ok(passcode, 'the gate has its field')
type(passcode!, 'not-the-passcode')
submitForm(gateForm)
await settle(320)
assert.match(text(), /not right/i, 'a wrong passcode is refused')

type(passcode!, PASSCODE)
submitForm(gateForm)
await settle(500)
assert.match(text(), /WatchDiscoverLibrary/, 'the right passcode opens the dock')

/* The material is picked before the first paint, and the dock is chrome, not a
   canvas: no WebGL surface is mounted to navigate. */
assert.ok(['low', 'high'].includes(window.document.documentElement.dataset.perf || ''), 'the material is chosen at boot')
const dock = window.document.querySelector('nav[aria-label="Main sections"]')
assert.ok(dock, 'the dock is a landmark')
assert.equal(dock!.querySelectorAll('canvas').length, 0, 'the dock draws no canvas')
assert.equal(dock!.querySelectorAll('a').length, 5, 'the dock is five real links')
assert.ok(dock!.querySelector('[aria-current="page"]'), 'the dock marks the screen in front')

/* The dock navigates like a link, through the router. */
const libraryLink = [...dock!.querySelectorAll('a')].find((link) => (link.textContent || '').includes('Library'))
assert.ok(libraryLink, 'the dock has a Library link')
libraryLink!.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
await settle(400)
assert.equal(window.location.hash, '#/library', 'the dock link drives the route')
assert.ok(dock!.querySelector('[aria-current="page"]'), 'the dock follows the route')
window.location.hash = '#/watch'
window.dispatchEvent(new window.HashChangeEvent('hashchange'))
await settle(260)

const go = async (hash: string): Promise<void> => {
  window.location.hash = hash
  window.dispatchEvent(new window.HashChangeEvent('hashchange'))
  await settle(260)
}

/* The command palette: ⌘K opens it, a search narrows it, Escape closes it. */
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
/* The palette is its own chunk: it arrives on demand. */
await settle(700)
assert.equal(!!window.document.querySelector('[aria-modal="true"]'), true, 'the palette opens on ⌘K')
const input = window.document.querySelector<HTMLInputElement>('input[aria-label="Search the library"]')
assert.ok(input, 'the palette has its field')
const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
setter.call(input, 'library')
input!.dispatchEvent(new window.Event('input', { bubbles: true }))
await settle(160)
const paletteText = text()
assert.match(paletteText, /Everything you saved/, 'the palette narrows to matching sections')
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await settle(160)
const stillModal = window.document.querySelector('[aria-modal="true"]')
assert.equal(!!stillModal, false, 'Escape closes the palette')


/* Walk every screen; each one must render its own heading. */
const screens: [string, RegExp][] = [
  ['#/watch', /@\w+/],
  ['#/discover', /What to watch/i],
  ['#/library', /Everything you saved/i],
  ['#/collections', /Your reels/i],
  ['#/creators', /Who you keep/i],
  ['#/insights', /What the library holds/i],
  ['#/history', /Recently watched/i],
  ['#/import', /Add an export/i],
  ['#/settings', /How it behaves/i],
  ['#/unreachable', /Missing media/i],
]
for (const [hash, pattern] of screens) {
  await go(hash)
  assert.match(text(), pattern, `${hash} renders its heading`)

}

/* Settings toggles reach the document, so the whole app sees the preference. */
await go('#/settings')
const reduceLabel = [...window.document.querySelectorAll('label')].find((label) =>
  (label.textContent || '').includes('Reduce motion'),
)
assert.ok(reduceLabel, 'the reduce-motion switch exists')
const reduce = window.document.getElementById((reduceLabel as HTMLLabelElement).htmlFor)
assert.ok(reduce, 'the switch is tied to its label')
reduce!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await settle(160)
assert.equal(window.document.documentElement.dataset.motion, 'reduce', 'reduced motion reaches <html>')

/* A deep link into one post: the cinema opens on it. */
const catalogPost = window.document.querySelector('a[href*="?post="]')
void catalogPost
await go('#/watch?post=x-2111540412511051949')
await settle(220)
/* The reel keeps essentials only: no caption, no counters, four actions. */
assert.match(text(), /@\w+/, 'the reel names who posted it')
assert.equal(text().includes('likes'), false, 'the reel shows no counts')
assert.ok(window.document.querySelector('button[aria-label="Add to a reel"]'), 'the reel can be filed')
assert.ok(window.document.querySelector('button[aria-label="Open the original"]'), 'the original is one tap away')
assert.equal(!!window.document.querySelector('button[aria-label="Full screen"]'), false, 'no full-screen overlay on a reel')
assert.equal(!!window.document.querySelector('button[aria-label="Next post"]'), false, 'no arrow buttons: a reel is swiped')

/* Toasts wear the CSS material and reach the screen without the kit. */
const { notify } = await import('../src/lib/notify')
notify.success('Starred from the test', { description: 'the toaster is not a canvas' })
await settle(160)
assert.match(text(), /Starred from the test/, 'the toaster shows a toast')
assert.match(text(), /the toaster is not a canvas/, 'the description travels too')
assert.equal(window.document.querySelectorAll('[role="status"]').length >= 1, true, 'a toast is announced')

if (problems.length) console.log(problems.slice(0, 6))
assert.equal(problems.length, 0, 'React reported nothing')

console.log('app ok — the gate opens, every screen mounts, the palette opens, settings reach <html>')
process.exit(0)
