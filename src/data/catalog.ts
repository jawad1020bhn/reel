/* Reading the library. Every file is optional; every number in the continuation
   window is probed in parallel and merged by post id, so a gap in x-posts3/4 is
   normal and a new file dropped in is read without a code change. */

import { parseExport } from './adapters'
import type { Catalog, CatalogSourceFile, Post } from './types'

const X_MAIN = '/data/x-posts.json'
const X_WINDOW = 24
const REDDIT = '/data/r-posts.json'
/* Every entry the loader will ask for: the main window, the Reddit save and the
   continuation files it probes in parallel. */
export const CATALOG_FILE_COUNT = 1 + 1 + (X_WINDOW - 1)
/* A request that produces no headers by then is treated as unreachable: the
   library opens (empty, with the reason) instead of loading forever. */
const STALL_MS = 25_000

export interface LoadProgress {
  done: number
  total: number
  label: string
}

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

/**
 * Load the shipped library. `base` lets the caller read a sub-folder of exports
 * (the Import screen uses it for dropped files that live on disk).
 */
export async function loadCatalog(onProgress?: (progress: LoadProgress) => void): Promise<Catalog> {
  const paths = [X_MAIN, REDDIT, ...Array.from({ length: X_WINDOW - 1 }, (_, i) => `/data/x-posts${i + 2}.json`)]
  const total = CATALOG_FILE_COUNT
  let done = 0
  const progress = (label: string): void => {
    done += 1
    onProgress?.({ done, total, label })
  }

  const read = async (path: string) => {
    const result = await readJson(path)
    progress(path)
    return { path, ...(result || {}) }
  }

  onProgress?.({ done: 0, total, label: X_MAIN })

  const main = await read(X_MAIN)
  const rest = await Promise.all([read(REDDIT), ...paths.slice(2).map(read)])
  /* The main file is read first so the first paint has the library; continuations
     are allowed to be missing (404) without turning into an error. */
  const extra = [main, ...rest].filter(
    (entry): entry is { path: string; json: unknown; bytes: number } => !!entry && 'json' in entry && !!entry.json,
  )

  const posts = new Map<string, Post>()
  const files: CatalogSourceFile[] = []
  const errors: string[] = []

  /* The one file the library cannot open without: name it when it is missing. */
  if (!('json' in main) || !main.json) errors.push(`${X_MAIN}: could not be read`)

  for (const entry of extra) {
    const parsed = parseExport(entry.json, entry.path)
    if (!parsed.posts.length) {
      errors.push(`${entry.path}: no posts recognised`)
      continue
    }
    mergePosts(posts, parsed.posts)
    const name = entry.path.replace('/data/', '')
    files.push({
      name,
      posts: parsed.posts.length,
      adapter: parsed.adapter,
      bytes: entry.bytes,
    })
  }

  return {
    posts: [...posts.values()].sort((a, b) => b.savedAt - a.savedAt),
    files: files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    loadedAt: Date.now(),
    errors,
  }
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
