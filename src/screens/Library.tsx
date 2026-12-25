import { Grid2x2, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { GlassTabs } from '@/components/liquid-glass'
import { PostTile } from '@/components/PostTile'
import { Chip, EmptyState, SectionHead } from '@/components/ui'
import type { Post } from '@/data/types'
import { compact } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { CollectDialog, Screen, usePostOpen } from './shared'

type Filter = 'all' | 'video' | 'photo' | 'gif' | 'starred'
type Source = 'all' | 'x' | 'reddit'
type Sort = 'new' | 'old' | 'liked' | 'random'

const PAGE = 54

export function LibraryScreen() {
  const { visible, state } = useStore()
  const { route, navigate } = useRouter()
  const open = usePostOpen()
  const [filter, setFilter] = useState<Filter>('all')
  const [source, setSource] = useState<Source>('all')
  const [sort, setSort] = useState<Sort>('new')
  const [query, setQuery] = useState(route.query.get('q') || '')
  const [limit, setLimit] = useState(PAGE)
  const [collect, setCollect] = useState<Post | null>(null)
  const sentinel = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setQuery(route.query.get('q') || '')
  }, [route.hash])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = visible.filter((post) => {
      if (source !== 'all' && post.source !== source) return false
      if (filter === 'starred' && !state.stars[post.id]) return false
      if (filter !== 'all' && filter !== 'starred' && !post.media.some((media) => media.kind === filter)) return false
      if (!needle) return true
      const haystack = `${post.text} ${post.author.username} ${post.author.name} ${post.hashtags.join(' ')} ${post.subreddit}`.toLowerCase()
      return haystack.includes(needle) || needle.split(/\s+/).every((word) => haystack.includes(word))
    })

    const sorted = [...list]
    if (sort === 'new') sorted.sort((a, b) => b.savedAt - a.savedAt)
    else if (sort === 'old') sorted.sort((a, b) => a.savedAt - b.savedAt)
    else if (sort === 'liked') sorted.sort((a, b) => b.metrics.likes + b.metrics.score - (a.metrics.likes + a.metrics.score))
    else sorted.sort(() => Math.random() - 0.5)
    return sorted
  }, [filter, query, sort, source, state.stars, visible])

  useEffect(() => {
    setLimit(PAGE)
  }, [filter, source, sort, query])

  useEffect(() => {
    const node = sentinel.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((value) => Math.min(value + PAGE, filtered.length))
        }
      },
      { rootMargin: '600px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [filtered.length])

  const clearSearch = (): void => {
    setQuery('')
    navigate(screenPath.library(), { replace: true })
  }

  return (
    <Screen wide>
      <SectionHead
        eyebrow="Library"
        title="Everything you saved"
        count={`${compact(filtered.length)} of ${compact(visible.length)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <GlassSelect
              label="Sort"
              value={sort}
              onValueChange={(value) => setSort((value as Sort) || 'new')}
              options={[
                { value: 'new', label: 'Newest saved' },
                { value: 'old', label: 'Oldest saved' },
                { value: 'liked', label: 'Most liked' },
                { value: 'random', label: 'Shuffled' },
              ]}
            />
          </div>
        }
      >
        Filter by kind, source and word. Every tile is letterboxed — a landscape clip is never cropped to
        fit a portrait grid.
      </SectionHead>

      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="glass flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-3.5 sm:max-w-md">
            <Search size={15} className="shrink-0 text-ink-faint" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') navigate(screenPath.library(query.trim()), { replace: true })
              }}
              placeholder="Search titles, creators, #tags…"
              aria-label="Search the library"
              className="h-full w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
              spellCheck={false}
            />
            {query && (
              <button type="button" onClick={clearSearch} aria-label="Clear search" className="grid size-6 place-items-center rounded-full text-ink-faint hover:text-ink">
                <X size={13} />
              </button>
            )}
          </div>

          <GlassTabs
            aria-label="Kind"
            value={filter}
            onValueChange={(value) => setFilter(value as Filter)}
            options={[
              { value: 'all', label: 'All' },
              { value: 'video', label: 'Video' },
              { value: 'photo', label: 'Photo' },
              { value: 'gif', label: 'GIF' },
              { value: 'starred', label: 'Starred' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label mr-1">Source</span>
          {(['all', 'x', 'reddit'] as Source[]).map((entry) => (
            <Chip key={entry} active={source === entry} onClick={() => setSource(entry)}>
              {entry === 'all' ? 'All sources' : entry === 'x' ? 'X bookmarks' : 'Reddit saved'}
            </Chip>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Grid2x2}
          title="Nothing matches"
          action={
            query ? (
              <button type="button" onClick={clearSearch} className="rounded-full border border-white/12 bg-white/[0.05] px-4 py-2 text-[12.5px] text-ink">
                Clear the search
              </button>
            ) : undefined
          }
        >
          Try a different kind or source, or search for a creator’s handle.
        </EmptyState>
      ) : (
        <>
          <div className={`columns-2 ${state.prefs.density === 'compact' ? 'gap-2' : 'gap-3'} sm:columns-3 xl:columns-4`}>
            {filtered.slice(0, limit).map((post, index) => (
              <div key={post.id} className="mb-3 break-inside-avoid">
                <PostTile post={post} onOpen={open} onCollect={setCollect} priority={index < 6} />
              </div>
            ))}
          </div>
          <div ref={sentinel} className="h-10" />
          {limit < filtered.length && (
            <p className="py-4 text-center font-mono text-[10px] tracking-[0.16em] text-ink-faint uppercase">
              Loading more…
            </p>
          )}
        </>
      )}

      <CollectDialog post={collect} onClose={() => setCollect(null)} />
    </Screen>
  )
}
