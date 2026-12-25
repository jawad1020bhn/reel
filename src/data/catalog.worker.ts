/* Parsing the library away from the main thread.

   The export is ~13 MB of JSON. Parsing it in the page freezes the frame the
   visitor is looking at — on an Android phone for a second or more — so the
   worker does the fetching and the parsing and hands back posts. Structured
   clone of five thousand plain objects is cheap; JSON.parse of 13 MB is not.

   The main window is read first so the page can paint, then the rest is probed
   in parallel and posted as each one lands. The page falls back to doing this
   inline where `Worker` is missing (jsdom tests, a few locked-down browsers),
   so this file is an optimisation only. */

import { parseExport } from './adapters'

const STALL_MS = 25_000

async function read(path: string): Promise<void> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), STALL_MS)
  try {
    const response = await fetch(path, { cache: 'no-cache', signal: stop.signal })
    if (!response.ok) {
      self.postMessage({ type: 'miss', path })
      return
    }
    const text = await response.text()
    const parsed = parseExport(JSON.parse(text) as unknown, path)
    self.postMessage({ type: 'file', file: { path, posts: parsed.posts, adapter: parsed.adapter, bytes: text.length } })
  } catch {
    self.postMessage({ type: 'miss', path })
  } finally {
    clearTimeout(timer)
  }
}

self.onmessage = async (event: MessageEvent<{ paths: string[] }>) => {
  const [first, ...rest] = event.data.paths
  if (first) await read(first)
  await Promise.all(rest.map(read))
  self.postMessage({ type: 'done' })
}
