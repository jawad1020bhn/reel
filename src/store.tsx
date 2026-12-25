/* The library and everything the visitor decides about it: stars, collections,
   progress, history, prefs. One reducer, one localStorage record, so a reload
   puts the cinema back exactly where it was. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { parseExport } from '@/data/adapters'
import { CATALOG_FILE_COUNT, importIntoCatalog, loadShippedLibrary, type LoadProgress } from '@/data/catalog'
import type { Catalog, Post } from '@/data/types'

const KEY = 'saves.v2.state'

export type ScreenId =
  | 'watch'
  | 'discover'
  | 'library'
  | 'collections'
  | 'creators'
  | 'insights'
  | 'history'
  | 'import'
  | 'settings'
  | 'unreachable'
  | 'creator'

export interface Prefs {
  autoplay: boolean
  muted: boolean
  volume: number
  reduceMotion: boolean
  hideUnreachable: boolean
  density: 'cozy' | 'compact'
  defaultScreen: ScreenId
  ambience: boolean
  tempo: 'default' | 'quick'
}

export interface Collection {
  id: string
  name: string
  postIds: string[]
  createdAt: number
}

export interface WatchEntry {
  postId: string
  at: number
  progress: number
  duration: number
}

export interface State {
  version: number
  prefs: Prefs
  stars: Record<string, boolean>
  collections: Collection[]
  history: WatchEntry[]
  unreachable: Record<string, boolean>
  seen: Record<string, number>
}

export const DEFAULT_PREFS: Prefs = {
  autoplay: true,
  muted: true,
  volume: 0.8,
  reduceMotion: false,
  hideUnreachable: true,
  density: 'cozy',
  defaultScreen: 'watch',
  ambience: true,
  tempo: 'default',
}

const initialState: State = {
  version: 2,
  prefs: DEFAULT_PREFS,
  stars: {},
  collections: [
    { id: 'late-night', name: 'Late night', postIds: [], createdAt: Date.now() },
    { id: 'to-revisit', name: 'To revisit', postIds: [], createdAt: Date.now() },
  ],
  history: [],
  unreachable: {},
  seen: {},
}

type Action =
  | { type: 'star'; id: string }
  | { type: 'collection:create'; name: string }
  | { type: 'collection:rename'; id: string; name: string }
  | { type: 'collection:delete'; id: string }
  | { type: 'collection:restore'; collection: Collection }
  | { type: 'collection:add'; id: string; postIds: string[] }
  | { type: 'collection:remove'; id: string; postId: string }
  | { type: 'watch'; id: string; progress: number; duration: number }
  | { type: 'unreachable'; id: string; value: boolean }
  | { type: 'prefs'; patch: Partial<Prefs> }
  | { type: 'history:clear' }
  | { type: 'reset' }
  | { type: 'hydrate'; state: State }

const unique = (values: string[]): string[] => [...new Set(values)]

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrate':
      return action.state
    case 'star':
      return { ...state, stars: { ...state.stars, [action.id]: !state.stars[action.id] } }
    case 'collection:create': {
      const name = action.name.trim()
      if (!name) return state
      const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`
      return { ...state, collections: [{ id, name, postIds: [], createdAt: Date.now() }, ...state.collections] }
    }
    case 'collection:rename':
      return {
        ...state,
        collections: state.collections.map((collection) =>
          collection.id === action.id ? { ...collection, name: action.name.trim() || collection.name } : collection,
        ),
      }
    case 'collection:delete':
      return { ...state, collections: state.collections.filter((collection) => collection.id !== action.id) }
    case 'collection:restore':
      return {
        ...state,
        collections: [action.collection, ...state.collections.filter((collection) => collection.id !== action.collection.id)],
      }
    case 'collection:add':
      return {
        ...state,
        collections: state.collections.map((collection) =>
          collection.id === action.id
            ? { ...collection, postIds: unique([...action.postIds, ...collection.postIds]) }
            : collection,
        ),
      }
    case 'collection:remove':
      return {
        ...state,
        collections: state.collections.map((collection) =>
          collection.id === action.id
            ? { ...collection, postIds: collection.postIds.filter((id) => id !== action.postId) }
            : collection,
        ),
      }
    case 'watch': {
      const entry: WatchEntry = {
        postId: action.id,
        at: Date.now(),
        progress: action.progress,
        duration: action.duration,
      }
      const history = [entry, ...state.history.filter((item) => item.postId !== action.id)].slice(0, 400)
      return {
        ...state,
        history,
        /* A milestone update is the same viewing; only a fresh start counts. */
        seen:
          action.progress === 0
            ? { ...state.seen, [action.id]: (state.seen[action.id] || 0) + 1 }
            : state.seen,
      }
    }
    case 'unreachable':
      return { ...state, unreachable: { ...state.unreachable, [action.id]: action.value } }
    case 'prefs':
      return { ...state, prefs: { ...state.prefs, ...action.patch } }
    case 'history:clear':
      return { ...state, history: [], seen: {} }
    case 'reset':
      return { ...initialState, collections: [], history: [], stars: {} }
    default:
      return state
  }
}

function hydrate(): State {
  if (typeof localStorage === 'undefined') return initialState
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return initialState
    const parsed = JSON.parse(raw) as State
    if (!parsed || parsed.version !== 2) return initialState
    return {
      ...initialState,
      ...parsed,
      prefs: { ...DEFAULT_PREFS, ...(parsed.prefs || {}) },
      stars: parsed.stars || {},
      history: parsed.history || [],
      unreachable: parsed.unreachable || {},
      seen: parsed.seen || {},
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
    }
  } catch {
    return initialState
  }
}

const stateStore = {
  read: hydrate,
}

export interface StoreValue {
  state: State
  dispatch: (action: Action) => void
  catalog: Catalog
  loading: boolean
  progress: LoadProgress
  posts: Post[]
  byId: Map<string, Post>
  visible: Post[]
  importFile: (file: File) => Promise<{ posts: number; adapter: string }>
  reload: () => Promise<void>
  preferences: Prefs
}

const StoreContext = createContext<StoreValue | null>(null)

function firstRead(): State {
  const state = stateStore.read()
  if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) return state
  /* A device that asked for less motion gets it from the first frame. */
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  return reduce ? { ...state, prefs: { ...state.prefs, reduceMotion: true } } : state
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, firstRead)
  const [catalog, setCatalog] = useState<Catalog>({ posts: [], files: [], loadedAt: 0, errors: [] })
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<LoadProgress>({ done: 0, total: CATALOG_FILE_COUNT, label: 'data/x-posts.json' })
  const saveTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    try {
      window.clearTimeout(saveTimer.current)
      /* Debounced: scrubbing a video must not write on every frame. */
      saveTimer.current = window.setTimeout(() => {
        localStorage.setItem(KEY, JSON.stringify(state))
      }, 220)
    } catch {
      /* private mode: the session still works, it just does not persist */
    }
    return () => window.clearTimeout(saveTimer.current)
  }, [state])

  /* Files land one at a time: the first paint gets the main window, the rest is
     merged behind it. `force` skips the IndexedDB copy for an explicit retry. */
  const run = useCallback(async (force = false) => {
    setLoading(true)
    try {
      const loaded = await loadShippedLibrary({
        force,
        onProgress: setProgress,
        onPartial: (partial) => {
          if (!partial.posts.length) return
          setCatalog(partial)
          setLoading(false)
        },
      })
      setCatalog(loaded)
    } catch {
      /* Whatever is on screen stays; the screens say what is missing. */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void run()
  }, [run])

  const reload = useCallback(async () => {
    await run(true)
  }, [run])

  const importFile = useCallback(async (file: File) => {
    const text = await file.text()
    const json = JSON.parse(text) as unknown
    const { posts: parsed, adapter } = parseExport(json, file.name)
    if (!parsed.length) throw new Error('No posts recognised in that file.')
    setCatalog((current) => importIntoCatalog(current, parsed, { name: file.name, bytes: text.length, adapter }))
    return { posts: parsed.length, adapter }
  }, [])

  const byId = useMemo(() => new Map(catalog.posts.map((post) => [post.id, post] as const)), [catalog.posts])

  const visible = useMemo(
    () => (state.prefs.hideUnreachable ? catalog.posts.filter((post) => !state.unreachable[post.id]) : catalog.posts),
    [catalog.posts, state.prefs.hideUnreachable, state.unreachable],
  )

  const value = useMemo<StoreValue>(
    () => ({
      state,
      dispatch,
      catalog,
      loading,
      progress,
      posts: catalog.posts,
      byId,
      visible,
      importFile,
      reload,
      preferences: state.prefs,
    }),
    [state, catalog, loading, progress, byId, visible, importFile, reload],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used inside StoreProvider')
  return value
}

/** Counts that several screens show; memoised so a rail and a stat agree. */
export function useDerived() {
  const { posts, state } = useStore()
  return useMemo(() => {
    const videos = posts.filter((post) => post.media.some((media) => media.kind === 'video')).length
    const photos = posts.filter((post) => post.media.some((media) => media.kind === 'photo')).length
    const creators = new Set(posts.map((post) => post.author.username)).size
    const starred = posts.filter((post) => state.stars[post.id]).length
    const watched = state.history.length
    const seconds = state.history.reduce((total, entry) => total + (entry.duration || 0) * entry.progress, 0)
    const unreachable = posts.filter((post) => state.unreachable[post.id]).length
    return { videos, photos, creators, starred, watched, seconds, unreachable }
  }, [posts, state])
}
