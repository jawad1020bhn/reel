/* Hash routing, because the app is still a static folder: `#/library?q=rain`.
   A direction is kept so a screen can settle in from the side it came from. */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type ScreenName =
  | 'watch'
  | 'discover'
  | 'library'
  | 'collections'
  | 'creators'
  | 'creator'
  | 'insights'
  | 'history'
  | 'import'
  | 'settings'
  | 'unreachable'

export interface Route {
  screen: ScreenName
  param: string
  query: URLSearchParams
  hash: string
}

const SCREENS: ScreenName[] = [
  'watch',
  'discover',
  'library',
  'collections',
  'creators',
  'creator',
  'insights',
  'history',
  'import',
  'settings',
  'unreachable',
]

function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [pathname, search = ''] = raw.split('?')
  const parts = pathname.split('/').filter(Boolean)
  const name = (parts[0] || 'watch') as ScreenName
  const screen = SCREENS.includes(name) ? name : 'watch'
  return {
    screen,
    param: decodeURIComponent(parts[1] || ''),
    query: new URLSearchParams(search),
    hash: raw,
  }
}

export interface RouterValue {
  route: Route
  navigate: (path: string, options?: { replace?: boolean }) => void
  back: () => void
  direction: 'forward' | 'back'
}

const RouterContext = createContext<RouterValue | null>(null)

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash))
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')

  useEffect(() => {
    const onChange = (): void => {
      setDirection('forward')
      setRoute(parse(window.location.hash))
    }
    const onPop = (): void => {
      setDirection('back')
      setRoute(parse(window.location.hash))
    }
    window.addEventListener('hashchange', onChange)
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('hashchange', onChange)
      window.removeEventListener('popstate', onPop)
    }
  }, [])

  const navigate = useCallback((path: string, options?: { replace?: boolean }) => {
    const next = `#/${path.replace(/^#?\/?/, '')}`
    if (window.location.hash === next) return
    setDirection('forward')
    if (options?.replace) window.history.replaceState(null, '', next)
    else window.location.hash = next
    setRoute(parse(next))
  }, [])

  const back = useCallback(() => {
    window.history.back()
  }, [])

  const value = useMemo(() => ({ route, navigate, back, direction }), [route, navigate, back, direction])
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext)
  if (!value) throw new Error('useRouter must be used inside RouterProvider')
  return value
}

export const screenPath = {
  watch: (): string => 'watch',
  discover: (): string => 'discover',
  library: (query?: string): string => (query ? `library?q=${encodeURIComponent(query)}` : 'library'),
  collections: (id?: string): string => (id ? `collections/${id}` : 'collections'),
  creators: (): string => 'creators',
  creator: (username: string): string => `creator/${encodeURIComponent(username)}`,
  insights: (): string => 'insights',
  history: (): string => 'history',
  import: (): string => 'import',
  settings: (): string => 'settings',
  unreachable: (): string => 'unreachable',
  viewer: (id: string): string => `watch?post=${encodeURIComponent(id)}`,
}
