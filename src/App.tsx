import { useEffect, useState } from 'react'

import { GlassToaster } from '@/components/liquid-glass/glass-toast'
import { Ambience } from '@/components/Ambience'
import { RouterProvider, useRouter } from '@/router'
import { StoreProvider, useStore } from '@/store'
import { CollectionsScreen } from '@/screens/Collections'
import { CreatorsScreen } from '@/screens/Creators'
import { DiscoverScreen } from '@/screens/Discover'
import { HistoryScreen } from '@/screens/History'
import { ImportScreen } from '@/screens/Import'
import { InsightsScreen } from '@/screens/Insights'
import { LibraryScreen } from '@/screens/Library'
import { SettingsScreen } from '@/screens/Settings'
import { UnreachableScreen } from '@/screens/Unreachable'
import { WatchScreen } from '@/screens/Watch'
import { LibraryLoading } from '@/screens/shared'
import { ErrorBoundary } from '@/shell/ErrorBoundary'
import { Gate } from '@/shell/Gate'
import { Header } from '@/shell/Header'
import { Palette } from '@/shell/Palette'
import { TabBar } from '@/shell/TabBar'

export function App() {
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

function Cinema() {
  const { route, navigate } = useRouter()
  const { preferences, loading, posts, progress } = useStore()
  const [palette, setPalette] = useState(false)

  /* The splash in index.html hands the first frame over as soon as React has
     painted; the in-app loader then reports the export being read. */
  useEffect(() => {
    const splash = document.getElementById('boot-splash')
    if (!splash) return
    const frame = requestAnimationFrame(() => {
      splash.classList.add('is-done')
      window.setTimeout(() => splash.remove(), 420)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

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

  useEffect(() => {
    document.title = TITLES[route.screen] || 'saves'
  }, [route.screen])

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

  return (
    <div className="relative min-h-dvh">
      <Ambience />
      {!watch && <Header onSearch={() => setPalette(true)} />}
      <main className={watch ? '' : 'pt-24 md:pt-28'}>
        <ErrorBoundary>{firstRead && !watch ? <LibraryLoading label={progress.label} done={progress.done} total={progress.total} /> : screen}</ErrorBoundary>
      </main>
      <TabBar />
      <Palette open={palette} onClose={() => setPalette(false)} />
      <GlassToaster side="top" align="end" offset={84} title="saves" />
    </div>
  )
}
