import { ChartNoAxesColumn, Compass, Folder, Grid2x2, Play } from 'lucide-react'

import { useRouter, screenPath } from '@/router'

/* The dock. It is CSS glass on purpose: the kit's bar is a WebGL surface that
   re-reads the page behind it as you scroll — lovely, and far too expensive to
   keep mounted on every screen (it was the single biggest cost on a phone, and
   its light material read as a white slab over the dark page).

   The kit still draws every interaction: dialogs, menus, selects, sliders,
   buttons, toasts, slide-to-confirm. This one is chrome, and chrome is CSS. */

interface TabItem {
  value: string
  label: string
  icon: React.ReactNode
  path: string
}

const items: TabItem[] = [
  { value: 'watch', label: 'Watch', icon: <Play size={21} strokeWidth={1.7} />, path: screenPath.watch() },
  { value: 'discover', label: 'Discover', icon: <Compass size={21} strokeWidth={1.7} />, path: screenPath.discover() },
  { value: 'library', label: 'Library', icon: <Grid2x2 size={21} strokeWidth={1.7} />, path: screenPath.library() },
  { value: 'collections', label: 'Reels', icon: <Folder size={21} strokeWidth={1.7} />, path: screenPath.collections() },
  { value: 'insights', label: 'Insights', icon: <ChartNoAxesColumn size={21} strokeWidth={1.7} />, path: screenPath.insights() },
]

export function TabBar() {
  const { route, navigate } = useRouter()

  return (
    <nav
      aria-label="Main sections"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 safe-bottom"
    >
      <div className="glass-deep pointer-events-auto mb-2 w-full max-w-[540px] rounded-full p-1.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]">
        <ul className="grid grid-cols-5 gap-0.5">
          {items.map((item) => {
            const active = route.screen === item.value
            return (
              <li key={item.value} className="min-w-0">
                <a
                  href={`#/${item.path}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(event) => {
                    /* A real link, so it works without the router — but the router
                       keeps the transition when it can. */
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    event.preventDefault()
                    navigate(item.path)
                  }}
                  className={`relative flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium tracking-[0.02em] transition-colors duration-200 ${
                    active ? 'text-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {active && <span aria-hidden className="absolute inset-0 rounded-full bg-accent/16 ring-1 ring-accent/45 ring-inset" />}
                  <span aria-hidden className={`relative grid place-items-center ${active ? 'text-accent-text' : ''}`}>
                    {item.icon}
                  </span>
                  <span className="relative max-w-full truncate px-1">{item.label}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </div>
    </nav>
  )
}
