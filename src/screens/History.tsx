import { Bookmark, History as HistoryIcon, Play } from 'lucide-react'
import { useMemo, useState } from 'react'

import { GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { notify } from '@/lib/notify'
import type { Post } from '@/data/types'
import { day, posterOf, relative, titleOf, smallImage } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { EmptyState } from '@/components/ui'
import { Screen } from './shared'

type Filter = 'all' | 'progress' | 'starred'

export function HistoryScreen() {
  const { state, dispatch, byId } = useStore()
  const { navigate } = useRouter()
  const [filter, setFilter] = useState<Filter>('all')

  const rows = useMemo(() => {
    return state.history
      .map((entry) => ({ entry, post: byId.get(entry.postId) }))
      .filter((row): row is { entry: (typeof state.history)[number]; post: Post } => !!row.post)
      .filter(({ entry, post }) => {
        if (filter === 'progress') return entry.progress > 0 && entry.progress < 1
        if (filter === 'starred') return !!state.stars[post.id]
        return true
      })
  }, [byId, filter, state.history, state.stars])

  const groups = useMemo(() => {
    const map = new Map<string, typeof rows>()
    for (const row of rows) {
      const key = day(row.entry.at)
      const list = map.get(key) || []
      list.push(row)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [rows])

  return (
    <Screen>
      <div className="page-enter mx-auto w-full max-w-[1400px]">
        <header className="flex flex-col gap-4 pb-6 pt-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="label">History</p>
            <h1 className="display mt-1.5 text-[clamp(2.2rem,5vw,3.4rem)] text-ink">Recently watched</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-muted">
              Kept on this device only, one entry per post, newest first. Progress is what the player reported
              before you left.
            </p>
          </div>
          <GlassTabs
            aria-label="History filter"
            value={filter}
            onValueChange={(value) => setFilter(value as Filter)}
            options={[
              { value: 'all', label: 'Everything' },
              { value: 'progress', label: 'Unfinished' },
              { value: 'starred', label: 'Starred' },
            ]}
          />
        </header>

        {rows.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title="Nothing watched yet"
            action={
              <button
                type="button"
                onClick={() => navigate(screenPath.watch())}
                className="rounded-full bg-accent px-4 py-2 text-[12.5px] font-semibold text-white"
              >
                Open the cinema
              </button>
            }
          >
            Watch a few posts and they will line up here with how far you got.
          </EmptyState>
        ) : (
          <div className="space-y-7">
            {groups.map(([label, entries]) => (
              <section key={label}>
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="font-display text-xl tracking-wide text-ink uppercase">{label}</h2>
                  <span className="h-px flex-1 bg-white/8" />
                  <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
                    {entries.length} {entries.length === 1 ? 'post' : 'posts'}
                  </span>
                </div>
                <ul className="glass divide-y divide-white/6 overflow-hidden rounded-2xl">
                  {entries.map(({ entry, post }) => (
                    <li key={`${post.id}-${entry.at}`} className="flex items-center gap-3 p-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => navigate(screenPath.viewer(post.id))}
                        className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-black"
                        aria-label={`Play ${titleOf(post)}`}
                      >
                        <img src={smallImage(posterOf(post)) || undefined} alt="" loading="lazy" decoding="async" className="size-full object-cover opacity-85" />
                        <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
                          <Play size={16} fill="currentColor" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => navigate(screenPath.viewer(post.id))}
                          className="block w-full truncate text-left text-[13px] text-ink hover:underline"
                        >
                          {titleOf(post)}
                        </button>
                        <p className="mt-0.5 truncate font-mono text-[10.5px] tracking-[0.06em] text-ink-muted">
                          @{post.author.username} · {relative(entry.at)}
                        </p>
                        <div className="mt-1.5 h-1 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${Math.max(3, Math.round(entry.progress * 100))}%` }}
                          />
                        </div>
                      </div>

                      <span className="hidden shrink-0 font-mono text-[10px] tracking-[0.1em] text-ink-faint uppercase sm:block">
                        {Math.round(entry.progress * 100)}%
                      </span>

                      <button
                        type="button"
                        aria-label={state.stars[post.id] ? 'Unstar' : 'Star'}
                        onClick={() => dispatch({ type: 'star', id: post.id })}
                        className={`grid size-9 shrink-0 place-items-center rounded-full border transition-colors ${
                          state.stars[post.id]
                            ? 'border-accent/60 bg-accent/15 text-accent-text'
                            : 'border-white/10 bg-white/[0.04] text-ink-muted hover:text-ink'
                        }`}
                      >
                        <Bookmark size={14} fill={state.stars[post.id] ? 'currentColor' : 'none'} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            <div className="max-w-xl">
              <GlassSlideToConfirm
                fillClassName="bg-accent text-white"
                pendingLabel="Clearing"
                successLabel="Cleared"
                onConfirm={() => {
                  dispatch({ type: 'history:clear' })
                  notify.success('History cleared')
                }}
              >
                Slide to clear the history
              </GlassSlideToConfirm>
            </div>
          </div>
        )}
      </div>
    </Screen>
  )
}
