/* Reading the library. Every file is optional; every number in the continuation
   window is probed in parallel and merged by post id, so a gap in x-posts3/4 is
   normal and a new file dropped in is read without a code change.

   Three things keep this quick on a phone:
   - the main window is read first and handed over on its own, so the first
     screen has the library while the rest is still arriving;
   - the fetching and the JSON.parse happen in a worker when the browser has one
     (see catalog.worker.ts), so thirteen megabytes never block a frame;
   - the parsed catalog is cached in IndexedDB under the build's data version, so
     a second visit reads nothing at all (see cache.ts). */

import { readCatalogCache, writeCatalogCache } from './cache'
import { parseExport } from './adapters'
import type { Catalog, CatalogSourceFile, Post } from './types'

const X_MAIN = '/data/x-posts.json'
const X_WINDOW = 24
const REDDIT = '/data/r-posts.json'
/* Every entry the loader will ask for: the main window, the Reddit save and the
   continuation files it probes in parallel. */
export const CATALOG_FILE_COUNT = 2 + (X_WINDOW - 1)
/* A request that produces nothing by then is treated as unreachable: the library
   opens (empty, with the reason) instead of loading forever. */
const STALL_MS = 25_000

export interface LoadProgress {
  done: number
  total: number
  label: string
}

export interface LibraryHandlers {
  onProgress?: (progress: LoadProgress) => void
  /** A catalog from part of the export: paint it, then let the rest arrive. */
  onPartial?: (catalog: Catalog) => void
  /** Ignore the cached copy and read the files again. */
  force?: boolean
}

type LoadedFile = { path: string; posts: Post[]; adapter: string; bytes: number }

async function readJson(path: string): Promise<{ json: unknown; bytes: number } | null> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), STALL_MS)
  try {
    const response = await fetch(path, { cache: 'no-cache', signal: stop.signal })
    if (!response.ok) return null
    const text = await response.text()
    return { json: JSON.parse(text), bytes: text.length }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function mergePosts(target: Map<string, Post>, posts: Post[]): void {
  for (const post of posts) {
    const existing = target.get(post.id)
    if (!existing) {
      target.set(post.id, post)
      continue
    }
    /* Same post captured twice: the later capture wins, but an older capture that
       has media fills a gap in a newer one that lost it. */
    const winner = post.savedAt >= existing.savedAt ? post : existing
    const loser = winner === post ? existing : post
    target.set(post.id, {
      ...winner,
      media: winner.media.length ? winner.media : loser.media,
      text: winner.text || loser.text,
    })
  }
}

/** Merge whatever has arrived into the one catalog the store reads. */
function buildCatalog(files: LoadedFile[], problems: string[]): Catalog {
  const posts = new Map<string, Post>()
  const sources: CatalogSourceFile[] = []
  for (const file of files) {
    mergePosts(posts, file.posts)
    sources.push({
      name: file.path.replace('/data/', ''),
      posts: file.posts.length,
      adapter: file.adapter,
      bytes: file.bytes,
    })
  }
  return {
    posts: [...posts.values()].sort((a, b) => b.savedAt - a.savedAt),
    files: sources.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    loadedAt: Date.now(),
    errors: problems.slice(),
  }
}

/** Read the files one at a time in this thread (no Worker available). */
async function readInline(paths: string[], onFile: (file: LoadedFile) => void, onMiss: (path: string) => void): Promise<void> {
  for (const path of paths) {
    const result = await readJson(path)
    if (!result) {
      onMiss(path)
      continue
    }
    const parsed = parseExport(result.json, path)
    onFile({ path, posts: parsed.posts, adapter: parsed.adapter, bytes: result.bytes })
    /* Let the frame through between files, so the loader stays alive. */
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** The same work in a worker: no frame waits for a parse. */
function readInWorker(
  paths: string[],
  onFile: (file: LoadedFile) => void,
  onMiss: (path: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' })
    } catch (error) {
      reject(error)
      return
    }
    let settled = false
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      worker.terminate()
      if (error) reject(error)
      else resolve()
    }
    worker.onmessage = (event: MessageEvent) => {
      const message = event.data as { type: string; file?: LoadedFile; path?: string; message?: string }
      if (message.type === 'file' && message.file) onFile(message.file)
      else if (message.type === 'miss' && message.path) onMiss(message.path)
      else if (message.type === 'done') finish()
      else if (message.type === 'failed') finish(new Error(message.message || 'the worker failed'))
    }
    worker.onerror = () => finish(new Error('the worker failed'))
    worker.postMessage({ paths })
  })
}

/**
 * Load the shipped library. Resolves with the finished catalog; calls
 * `onPartial` as files land so the app can paint before the last one does.
 */
export async function loadShippedLibrary(handlers: LibraryHandlers = {}): Promise<Catalog> {
  const { onProgress, onPartial, force = false } = handlers

  if (!force) {
    const cached = await readCatalogCache()
    if (cached) {
      onProgress?.({ done: CATALOG_FILE_COUNT, total: CATALOG_FILE_COUNT, label: 'cached library' })
      onPartial?.(cached)
      return cached
    }
  }

  const paths = [X_MAIN, REDDIT, ...Array.from({ length: X_WINDOW - 1 }, (_, i) => `/data/x-posts${i + 2}.json`)]
  const files: LoadedFile[] = []
  const problems: string[] = []
  let done = 0

  const step = (path: string, file?: LoadedFile): void => {
    if (file) {
      files.push(file)
      if (!file.posts.length) problems.push(`${path}: no posts recognised`)
    } else {
      if (path === X_MAIN) problems.push(`${path}: could not be read`)
    }
    done += 1
    onProgress?.({ done, total: CATALOG_FILE_COUNT, label: path })
    onPartial?.(buildCatalog(files, problems))
  }

  const onFile = (file: LoadedFile): void => step(file.path, file)
  const onMiss = (path: string): void => step(path)

  const read = async (list: string[]): Promise<void> => {
    if (typeof Worker === 'undefined') return readInline(list, onFile, onMiss)
    try {
      await readInWorker(list, onFile, onMiss)
    } catch {
      /* Worker blocked by the page's CSP, or a browser that misreports one:
         the inline path reads the same files. Files already read stay read. */
      const seen = new Set(files.map((file) => file.path))
      await readInline(
        list.filter((path) => !seen.has(path)),
        onFile,
        onMiss,
      )
    }
  }

  /* The main window first, so the first paint has the library; the rest is
     probed in parallel and merged as it lands. */
  await read([X_MAIN])
  await read(paths.slice(1))

  const catalog = buildCatalog(files, problems)
  void writeCatalogCache(catalog)
  return catalog
}

/** Merge a dropped/picked export into a catalog (Import screen). */
export function importIntoCatalog(
  catalog: Catalog,
  posts: Post[],
  file: { name: string; bytes: number; adapter: string },
): Catalog {
  const merged = new Map(catalog.posts.map((post) => [post.id, post] as const))
  mergePosts(merged, posts)
  return {
    ...catalog,
    posts: [...merged.values()].sort((a, b) => b.savedAt - a.savedAt),
    files: [...catalog.files.filter((entry) => entry.name !== file.name), { ...file, posts: posts.length }].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    ),
  }
}
