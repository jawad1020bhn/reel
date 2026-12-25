/* Data-layer test: the adapters and the catalog merge, checked against the real
   export files in data/ (no browser, no network). Bundled by tests/run-data.mjs. */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { parseExport } from '../src/data/adapters'
import { CATALOG_FILE_COUNT, loadShippedLibrary } from '../src/data/catalog'
import { bestSource, compact, duration, posterOf, smallImage, titleOf } from '../src/lib/format'
import { getToasts, notify, subscribeToasts } from '../src/lib/notify'

const root = process.env.SAVES_ROOT || process.cwd()

async function readJson(name: string): Promise<any> {
  return JSON.parse(await readFile(`${root}/data/${name}`, 'utf8'))
}

/* ── X export ─────────────────────────────────────────────────────────────── */
const x = await readJson('x-posts.json')
const parsedX = parseExport(x, 'x-posts.json')
assert.equal(parsedX.adapter, 'x', 'x-posts.json is read as an X export')
assert.equal(parsedX.posts.length, x.bookmarks.length, 'every bookmark becomes a post')

const first = parsedX.posts[0]
assert.match(first.id, /^x-/, 'ids are namespaced by source')
assert.ok(first.author.username && first.author.username !== 'unknown', 'the handle survives')
assert.ok(first.savedAt > 0 && first.createdAt > 0, 'timestamps are parsed to ms')
assert.ok(first.url.startsWith('http'), 'a post keeps a real url')

const withVideo = parsedX.posts.find((post) => post.media.some((media) => media.kind === 'video'))
assert.ok(withVideo, 'video posts are recognised')
const video = withVideo!.media.find((media) => media.kind === 'video')!
assert.ok(video.sources.length > 0, 'the mp4 ladder becomes sources')
assert.ok(video.sources.every((source) => source.url.startsWith('https://')), 'sources are absolute urls')
assert.ok(video.duration > 1 && video.duration < 3600, 'duration is converted from ms to seconds')
assert.ok(video.poster.startsWith('https://'), 'a video keeps its poster')
assert.equal(bestSource(video), [...video.sources].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0].url)
assert.ok(posterOf(withVideo!) .length > 0)
assert.ok(titleOf(withVideo!).length > 0)

const photos = parsedX.posts.filter((post) => post.media.some((media) => media.kind === 'photo'))
assert.ok(photos.length > 0, 'photo posts are recognised')
assert.ok(photos[0].media[0].sources[0].url.startsWith('https://'), 'a photo keeps its url')

/* ── Reddit export ────────────────────────────────────────────────────────── */
const reddit = await readJson('r-posts.json')
const parsedReddit = parseExport(reddit, 'r-posts.json')
assert.equal(parsedReddit.adapter, 'reddit')
assert.equal(parsedReddit.posts.length, reddit.posts.length)
const redditPost = parsedReddit.posts[0]
assert.match(redditPost.id, /^reddit-/)
assert.equal(redditPost.source, 'reddit')
assert.ok(redditPost.metrics.score >= 0, 'the score is carried')
assert.ok(redditPost.url.includes('reddit.com'), 'the permalink survives')

const redditVideoPost = parsedReddit.posts.find((post) => post.media.some((media) => media.kind === 'video'))
assert.ok(redditVideoPost, 'a Reddit video is recognised')
const redditVideo = redditVideoPost!.media.find((media) => media.kind === 'video')!
assert.ok(redditVideo.sources.length > 0, 'the mp4 ladder is read from `files`')
assert.ok(redditVideo.sources.every((source) => source.url.endsWith('.mp4')), 'only mp4 files are offered to <video>')
assert.ok(redditVideo.duration > 1, 'Reddit duration is already in seconds')
assert.ok(redditVideo.poster.startsWith('https://'), 'the thumbnail stands in as the poster')
assert.ok(redditVideo.hls.includes('v.redd.it'), 'the HLS playlist is kept as a fallback')
assert.ok(!redditVideo.hls.includes('&amp;'), 'the exported HTML entities are decoded in the playlist url')
assert.ok(!parsedReddit.posts.some((post) => post.media.some((media) => media.poster === '' && media.kind === 'video')), 'no video is left without a poster')

/* ── the app's own export, and a plain array ──────────────────────────────── */
const saves = {
  export_version: 'saves-1',
  posts: [
    {
      id: 'abc',
      url: 'https://example.com/abc',
      text: 'Hello #cinema',
      createdAt: 1700000000000,
      author: { username: 'someone', name: 'Someone', avatar: '' },
      media: [{ kind: 'photo', sources: [{ url: 'https://example.com/a.jpg' }], poster: 'https://example.com/a.jpg' }],
    },
  ],
}
const parsedSaves = parseExport(saves, 'saves.json')
assert.equal(parsedSaves.adapter, 'saves')
assert.equal(parsedSaves.posts[0].hashtags[0], 'cinema', 'hashtags are read from the text')
assert.equal(parsedSaves.posts[0].media[0].kind, 'photo')

const generic = parseExport([{ title: 'A link', url: 'https://example.com', images: ['https://example.com/b.jpg'] }], 'generic.json')
assert.equal(generic.adapter, 'generic')
assert.equal(generic.posts.length, 1)

const unknown = parseExport({ nope: true }, 'nope.json')
assert.equal(unknown.adapter, 'unknown')
assert.equal(unknown.posts.length, 0, 'an unreadable file is reported, not thrown')

/* ── strings ──────────────────────────────────────────────────────────────── */
assert.equal(compact(999), '999')
assert.equal(compact(12_400), '12K')
assert.equal(compact(1_250_000), '1.3M')
assert.equal(duration(83), '1:23')
assert.equal(duration(0), '—')

/* ── the catalog: probe the window, merge by id, skip 404s ────────────────── */
const files = new Map<string, string>([
  ['/data/x-posts.json', 'x-posts.json'],
  ['/data/x-posts2.json', 'x-posts2.json'],
  ['/data/x-posts3.json', 'x-posts3.json'],
  ['/data/r-posts.json', 'r-posts.json'],
])

globalThis.fetch = (async (input: string | URL | Request) => {
  const path = String(input)
  const name = files.get(path)
  if (!name) return new Response('not found', { status: 404 })
  const text = await readFile(`${root}/data/${name}`, 'utf8')
  return new Response(text, { status: 200 })
}) as typeof fetch

/* The loader paints what has arrived: the main window must be handed over on its
   own before the continuation files are merged, and the last call is the whole
   library. */
const partials: string[] = []
let progressCalls = 0
const catalog = await loadShippedLibrary({
  onProgress: ({ total }) => {
    assert.equal(total, CATALOG_FILE_COUNT, 'the progress total matches the files asked for')
    progressCalls += 1
  },
  onPartial: (partial) => {
    partials.push(partial.files.map((file) => file.name).join(','))
    assert.ok(partial.posts.length > 0, 'a partial catalog carries posts')
  },
})
assert.ok(partials.length >= 2, `the library arrives in pieces (${partials.length})`)
assert.match(partials[0], /^x-posts\.json$/, 'the main window is the first piece')
assert.equal(partials.at(-1), catalog.files.map((file) => file.name).join(','), 'the final call is the whole library')
assert.ok(progressCalls > 4, 'progress is reported as files land')
const ids = new Set(catalog.posts.map((post) => post.id))
assert.equal(ids.size, catalog.posts.length, 'no post appears twice')
assert.equal(catalog.files.length, 4, 'the four present files are read')
assert.equal(catalog.errors.length, 0, 'missing continuation numbers are not errors')
assert.ok(catalog.posts.length > 4000, `the library is merged (${catalog.posts.length} posts)`)
assert.ok(
  catalog.posts.every((post) => post.savedAt >= 0 && post.id),
  'every post has an id and a saved date',
)
const sorted = [...catalog.posts].every((post, index, all) => index === 0 || all[index - 1].savedAt >= post.savedAt)
assert.ok(sorted, 'the catalog is ordered newest-saved first')

/* ── thumbnails: the CDN serves the size we ask for ───────────────────────── */
assert.equal(
  smallImage('https://pbs.twimg.com/media/ABC123?format=jpg&name=4096x4096'),
  'https://pbs.twimg.com/media/ABC123?format=jpg&name=small',
  'X images are asked for at thumbnail size',
)
assert.equal(
  smallImage('https://i.redd.it/abc.jpg'),
  'https://i.redd.it/abc.jpg',
  'a host without renditions is left alone',
)
assert.equal(smallImage(''), '', 'an empty url stays empty')

/* ── the worker path: same library, parsed off the main thread ────────────── */
class FakeWorker {
  static created: FakeWorker[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  terminated = false
  constructor(
    public url: URL,
    public options?: unknown,
  ) {
    FakeWorker.created.push(this)
  }
  postMessage(message: { paths: string[] }): void {
    void (async () => {
      const [first, ...rest] = message.paths
      const one = async (path: string): Promise<void> => {
        const response = await fetch(path)
        if (!response.ok) {
          this.onmessage?.({ data: { type: 'miss', path } })
          return
        }
        const text = await response.text()
        const parsed = parseExport(JSON.parse(text) as unknown, path)
        this.onmessage?.({ data: { type: 'file', file: { path, posts: parsed.posts, adapter: parsed.adapter, bytes: text.length } } })
      }
      if (first) await one(first)
      await Promise.all(rest.map(one))
      this.onmessage?.({ data: { type: 'done' } })
    })()
  }
  terminate(): void {
    this.terminated = true
  }
}
;(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker
const workerCatalog = await loadShippedLibrary({ force: true })
assert.equal(FakeWorker.created.length, 2, 'the loader opens a worker for the main window and one for the rest')
assert.ok(FakeWorker.created.every((worker) => worker.terminated), 'the worker is closed when it is done')
assert.equal(workerCatalog.posts.length, catalog.posts.length, 'the worker path reads the same library')
assert.equal(workerCatalog.files.length, catalog.files.length, 'the worker path lists the same files')
delete (globalThis as unknown as { Worker?: unknown }).Worker

/* ── toasts: a tiny store, no engine ─────────────────────────────────────── */
let seen = 0
const unsubscribe = subscribeToasts(() => seen++)
const id = notify.success('Starred', { description: 'In the reel' })
assert.equal(getToasts().length, 1, 'a toast is queued')
assert.equal(getToasts()[0].title, 'Starred', 'the title travels')
assert.ok(seen > 0, 'subscribers hear about it')
notify.dismiss(id)
assert.equal(getToasts().length, 0, 'a toast can be dismissed')
unsubscribe()
notify.info('one')
notify.info('two')
notify.info('three')
notify.info('four')
assert.equal(getToasts().length, 3, 'the stack is capped at three')

console.log(`data ok — ${catalog.posts.length} posts from ${catalog.files.length} files`)
