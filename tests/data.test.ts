/* Data-layer test: the adapters and the catalog merge, checked against the real
   export files in data/ (no browser, no network). Bundled by tests/run-data.mjs. */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { parseExport } from '../src/data/adapters'
import { loadCatalog } from '../src/data/catalog'
import { bestSource, compact, duration, posterOf, titleOf } from '../src/lib/format'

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

const catalog = await loadCatalog()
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

console.log(`data ok — ${catalog.posts.length} posts from ${catalog.files.length} files`)
