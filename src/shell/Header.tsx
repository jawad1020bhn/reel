import { Ellipsis, Search, Shuffle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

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
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLDivElement | null>(null)

  /* A little menu of links: CSS, not a canvas over the page. Escape closes it and
     hands the focus back to the button, a tap outside closes it. */
  useEffect(() => {
    if (!menu) return
    const onDown = (event: PointerEvent): void => {
      if (box.current && !box.current.contains(event.target as Node)) setMenu(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(false)
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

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

          <div className="relative" ref={box}>
            <button
              type="button"
              aria-label="More sections"
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((open) => !open)}
              className={`glass grid size-12 place-items-center rounded-full transition-colors ${menu ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
            >
              <Ellipsis size={18} />
            </button>
            {menu && (
              <div
                role="menu"
                aria-label="Sections"
                className="page-enter absolute top-[calc(100%+8px)] right-0 z-50 w-60 rounded-2xl border border-white/10 bg-cinema-2/97 p-1.5 shadow-[0_30px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl"
              >
                <p className="label px-2.5 pt-1.5 pb-1">Sections</p>
                {secondary.map((destination) => (
                  <button
                    key={destination.value}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false)
                      navigate(destination.path)
                    }}
                    className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-ink-muted transition-colors hover:bg-white/[0.07] hover:text-ink"
                  >
                    {destination.label}
                  </button>
                ))}
                <div aria-hidden className="my-1.5 h-px bg-white/8" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false)
                    navigate(screenPath.settings())
                  }}
                  className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-ink-muted transition-colors hover:bg-white/[0.07] hover:text-ink"
                >
                  {state.collections.length} collections · Settings
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
