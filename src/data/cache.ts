/* The library, kept between visits.

   Even with the export parsed in a worker, the first load of a session costs a
   few seconds of network on a phone. The parsed catalog is a plain array of
   objects, so IndexedDB can store it as it is and hand it back in one go on the
   next visit — no fetch, no JSON.parse, nothing to wait for.

   The key carries the build's data version (a hash of the files, injected by
   vite), so replacing the export invalidates the cache by itself. Every call is
   optional: private windows and locked-down browsers simply have no cache. */

import type { Catalog } from './types'

const DB = 'saves'
const STORE = 'library'
const KEY = 'catalog'
const VERSION = typeof __DATA_VERSION__ === 'string' ? __DATA_VERSION__ : 'dev'

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB, 1)
    } catch {
      return resolve(null)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

/** A catalog from an earlier visit, or null when there is none for this build. */
export async function readCatalogCache(): Promise<Catalog | null> {
  const db = await open()
  if (!db) return null
  try {
    const cached = await new Promise<{ version: string; catalog: Catalog } | null>((resolve) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve((request.result as { version: string; catalog: Catalog } | undefined) ?? null)
      request.onerror = () => resolve(null)
    })
    if (!cached || cached.version !== VERSION || !Array.isArray(cached.catalog?.posts) || !cached.catalog.posts.length) {
      return null
    }
    return { ...cached.catalog, loadedAt: Date.now() }
  } catch {
    return null
  } finally {
    db.close()
  }
}

/** Keep this build's catalog for the next visit. Best effort: never awaited long. */
export async function writeCatalogCache(catalog: Catalog): Promise<void> {
  if (!catalog.posts.length) return
  const db = await open()
  if (!db) return
  try {
    const { loadedAt: _ignored, ...rest } = catalog
    await new Promise<void>((resolve) => {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
      const request = store.put({ version: VERSION, catalog: rest }, KEY)
      request.onsuccess = () => resolve()
      request.onerror = () => resolve()
    })
  } catch {
    /* full disk, private mode, a closed database: the session still works */
  } finally {
    db.close()
  }
}
