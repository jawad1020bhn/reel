import { Ellipsis, Search, Shuffle } from 'lucide-react'

import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuLabel, GlassMenuSeparator, GlassMenuTrigger } from '@/components/liquid-glass/glass-menu'
import { DESTINATIONS } from '@/components/ui'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

/** A floating bar of glass. Primary destinations travel the strip; the secondary
    ones (insights, creators, history, import, settings) live in one menu so the
    header never crowds. Watch hides it: the cinema is the whole frame. */
export function Header({ onSearch }: { onSearch: () => void }) {
  const { route, navigate } = useRouter()
  const { state } = useStore()
  const primary = DESTINATIONS.filter((destination) => destination.group === 'dock')
  const secondary = DESTINATIONS.filter((destination) => destination.group === 'more')

  const openRandom = (): void => {
    navigate(`${screenPath.watch()}?shuffle=1`)
  }

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 safe-top">
      <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-3 pt-3 md:px-6">
        <div className="glass pointer-events-auto flex h-14 items-center gap-1 rounded-full pl-2.5 pr-2">
          <button
            type="button"
            onClick={() => navigate(screenPath.watch())}
            className="flex items-center gap-2 rounded-full px-2 py-1.5"
            aria-label="saves — go to Watch"
          >
            <span className="grid size-8 place-items-center rounded-[10px] bg-accent/15">
              <svg viewBox="0 0 64 64" width="17" height="17" aria-hidden>
                <path d="M20 12 H44 V48 L32 38.5 L20 48 Z" fill="#e50914" />
              </svg>
            </span>
            <span className="font-display text-[1.6rem] leading-none tracking-[0.03em] text-ink">saves</span>
          </button>

          <nav aria-label="Sections" className="ml-2 hidden items-center gap-0.5 lg:flex">
            {primary.map((destination) => {
              const active = route.screen === destination.value
              return (
                <button
                  key={destination.value}
                  type="button"
                  onClick={() => navigate(destination.path)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative rounded-full px-3 py-2 text-[13px] font-medium transition-colors duration-200 ${
                    active ? 'text-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {active && <span aria-hidden className="absolute inset-0 rounded-full border border-white/10 bg-white/[0.07]" />}
                  <span className="relative">{destination.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onSearch}
            className="glass flex h-12 items-center gap-2 rounded-full px-3.5 text-ink-muted transition-colors hover:text-ink"
            aria-label="Search the library"
          >
            <Search size={16} />
            <span className="hidden text-[12.5px] md:inline">Search</span>
            <kbd className="hidden rounded border border-white/12 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.08em] text-ink-faint md:inline">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={openRandom}
            className="glass hidden size-12 place-items-center rounded-full text-ink-muted transition-colors hover:text-ink sm:grid"
            aria-label="Shuffle: play something at random"
            title="Shuffle"
          >
            <Shuffle size={16} />
          </button>

          <GlassMenu>
            <GlassMenuTrigger aria-label="More sections" className="w-12 px-0">
              <Ellipsis size={18} />
            </GlassMenuTrigger>
            <GlassMenuContent align="end">
              <GlassMenuLabel>Sections</GlassMenuLabel>
              {secondary.map((destination) => (
                <GlassMenuItem key={destination.value} onSelect={() => navigate(destination.path)}>
                  {destination.label}
                </GlassMenuItem>
              ))}
              <GlassMenuSeparator />
              <GlassMenuItem onSelect={() => navigate(screenPath.settings())}>
                {state.collections.length} collections · Settings
              </GlassMenuItem>
            </GlassMenuContent>
          </GlassMenu>
        </div>
      </div>
    </header>
  )
}
