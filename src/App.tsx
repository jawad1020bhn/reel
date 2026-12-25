import { lazy, Suspense, useEffect, useRef, useState } from 'react'

import { Ambience } from '@/components/Ambience'
import { RouterProvider, useRouter } from '@/router'
import { StoreProvider, useStore } from '@/store'
import { WatchScreen } from '@/screens/Watch'
import { LibraryLoading, LibraryUnreadable } from '@/screens/panels'
import { ErrorBoundary } from '@/shell/ErrorBoundary'
import { Gate } from '@/shell/Gate'
import { handOffBootSplash } from '@/shell/splash'
import { Header } from '@/shell/Header'
import { TabBar } from '@/shell/TabBar'
import { Toaster } from '@/shell/Toaster'

/* Everything but the cinema is fetched when it is first opened: the first paint
   on a phone carries one screen, not ten (and not the command palette, which is
   its own chunk until ⌘K). */
const load = <K extends string, M>(path: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await path())[name] }))

const DiscoverScreen = load(() => import('@/screens/Discover'), 'DiscoverScreen')
const LibraryScreen = load(() => import('@/screens/Library'), 'LibraryScreen')
const CollectionsScreen = load(() => import('@/screens/Collections'), 'CollectionsScreen')
const CreatorsScreen = load(() => import('@/screens/Creators'), 'CreatorsScreen')
const InsightsScreen = load(() => import('@/screens/Insights'), 'InsightsScreen')
const HistoryScreen = load(() => import('@/screens/History'), 'HistoryScreen')
const ImportScreen = load(() => import('@/screens/Import'), 'ImportScreen')
const SettingsScreen = load(() => import('@/screens/Settings'), 'SettingsScreen')
const UnreachableScreen = load(() => import('@/screens/Unreachable'), 'UnreachableScreen')
const paletteChunk = () => import('@/shell/Palette')
const Palette = lazy(async () => ({ default: (await paletteChunk()).Palette }))

export function App() {
  /* Above the gate: a passcode screen is still a painted app, not a splash. */
  useEffect(() => handOffBootSplash(), [])

  return (
    <Gate>
      <RouterProvider>
        <StoreProvider>
          <Cinema />
        </StoreProvider>
      </RouterProvider>
    </Gate>
  )
}

const TITLES: Record<string, string> = {
  watch: 'saves — Watch',
  discover: 'saves — Discover',
  library: 'saves — Library',
  collections: 'saves — Reels',
  creators: 'saves — Creators',
  creator: 'saves — Creators',
  insights: 'saves — Insights',
  history: 'saves — History',
  import: 'saves — Import',
  settings: 'saves — Settings',
  unreachable: 'saves — Unreachable',
}

function ScreenFallback() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <p className="label">Opening…</p>
    </div>
  )
}

function Cinema() {
  const { route, navigate } = useRouter()
  const { preferences, loading, posts, progress, catalog, reload } = useStore()
  const [palette, setPalette] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.motion = preferences.reduceMotion ? 'reduce' : 'full'
    document.documentElement.dataset.density = preferences.density
  }, [preferences.reduceMotion, preferences.density])

  /* No hash on a cold load: honour the opening screen the visitor chose. */
  useEffect(() => {
    if (window.location.hash) return
    if (preferences.defaultScreen === 'watch') return
    navigate(preferences.defaultScreen === 'creator' ? 'creators' : preferences.defaultScreen, { replace: true })
  }, [navigate, preferences.defaultScreen])

  const shown = useRef(route.screen)
  useEffect(() => {
    document.title = TITLES[route.screen] || 'saves'
    /* A new screen starts at its own top; a new filter on the same screen does not. */
    if (shown.current !== route.screen) {
      shown.current = route.screen
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    }
  }, [route.screen])

  /* The palette is its own chunk; fetch it once the first screen has settled, so
     the first ⌘K does not wait for a download. */
  useEffect(() => {
    const warm = (): void => void paletteChunk()
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback
    if (idle) {
      const handle = idle(warm)
      return () => (window as Window & { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback?.(handle)
    }
    const timer = window.setTimeout(warm, 2500)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      const typing = !!target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPalette((open) => !open)
      } else if (event.key === '/' && !typing) {
        event.preventDefault()
        setPalette(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const watch = route.screen === 'watch'

  const screen = (() => {
    switch (route.screen) {
      case 'discover':
        return <DiscoverScreen />
      case 'library':
        return <LibraryScreen />
      case 'collections':
        return <CollectionsScreen />
      case 'creators':
      case 'creator':
        return <CreatorsScreen />
      case 'insights':
        return <InsightsScreen />
      case 'history':
        return <HistoryScreen />
      case 'import':
        return <ImportScreen />
      case 'settings':
        return <SettingsScreen />
      case 'unreachable':
        return <UnreachableScreen />
      case 'watch':
      default:
        return <WatchScreen />
    }
  })()

  const firstRead = loading && posts.length === 0
  /* Nothing read and something said so: an export that is missing, blocked or
     unreachable deserves a retry instead of an empty library. */
  const unreadable = !loading && posts.length === 0 && catalog.errors.length > 0

  return (
    <div className="relative min-h-dvh">
      <Ambience />
      {!watch && <Header onSearch={() => setPalette(true)} />}
      <main className={watch ? '' : 'pt-24 md:pt-28'}>
        <ErrorBoundary>
          <Suspense fallback={<ScreenFallback />}>
            {unreadable ? (
              <LibraryUnreadable errors={catalog.errors} onRetry={reload} />
            ) : firstRead && !watch ? (
              <LibraryLoading label={progress.label} done={progress.done} total={progress.total} />
            ) : (
              screen
            )}
          </Suspense>
        </ErrorBoundary>
      </main>
      <TabBar />
      {palette && (
        <Suspense fallback={null}>
          <Palette open onClose={() => setPalette(false)} />
        </Suspense>
      )}
      <Toaster />
    </div>
  )
}
