import { useMemo } from 'react'

import { SectionHead, Stat } from '@/components/ui'
import type { Post } from '@/data/types'
import { compact, month, titleOf } from '@/lib/format'
import { useDerived, useStore } from '@/store'

import { Screen, usePostOpen } from './shared'

export function InsightsScreen() {
  const { posts, state, byId } = useStore()
  const derived = useDerived()
  const open = usePostOpen()

  const months = useMemo(() => {
    const buckets = new Map<string, { key: string; label: string; count: number; at: number }>()
    const now = new Date()
    for (let index = 11; index >= 0; index -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1)
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      buckets.set(key, { key, label: month(date.getTime()), count: 0, at: date.getTime() })
    }
    for (const post of posts) {
      const date = new Date(post.savedAt || post.createdAt)
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      const bucket = buckets.get(key)
      if (bucket) bucket.count += 1
    }
    return [...buckets.values()]
  }, [posts])

  const peak = Math.max(1, ...months.map((bucket) => bucket.count))

  const topCreators = useMemo(() => {
    const counts = new Map<string, number>()
    for (const post of posts) counts.set(post.author.username, (counts.get(post.author.username) || 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [posts])

  const mix = useMemo(() => {
    let video = 0
    let photo = 0
    let gif = 0
    let text = 0
    for (const post of posts) {
      if (!post.media.length) text += 1
      else if (post.media.some((media) => media.kind === 'video')) video += 1
      else if (post.media.some((media) => media.kind === 'gif')) gif += 1
      else photo += 1
    }
    return { video, photo, gif, text, total: posts.length || 1 }
  }, [posts])

  const mostWatched = useMemo(() => {
    return [...Object.entries(state.seen)]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, count]) => ({ post: byId.get(id), count }))
      .filter((entry): entry is { post: Post; count: number } => !!entry.post)
  }, [byId, state.seen])

  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const post of posts) for (const tag of post.hashtags) counts.set(tag, (counts.get(tag) || 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  }, [posts])

  const hours = Math.round((derived.seconds / 3600) * 10) / 10
  const segments = [
    { label: 'Video', value: mix.video, colour: '#e50914' },
    { label: 'Photo', value: mix.photo, colour: '#54b9c5' },
    { label: 'GIF', value: mix.gif, colour: '#ffb547' },
    { label: 'Text', value: mix.text, colour: '#4b4b55' },
  ]
  let cursor = 0
  const gradient = segments
    .map((segment) => {
      const start = cursor
      cursor += (segment.value / mix.total) * 100
      return `${segment.colour} ${start}% ${cursor}%`
    })
    .join(', ')

  return (
    <Screen>
      <SectionHead eyebrow="Insights" title="What the library holds" count={`${compact(posts.length)} posts`}>
        A reading of the export as it stands: what it is made of, when it was gathered, and what you actually
        watched.
      </SectionHead>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Posts" value={compact(posts.length)} hint={`${compact(derived.creators)} creators`} />
        <Stat label="Video" value={compact(derived.videos)} hint={`${compact(derived.photos)} photo posts`} />
        <Stat label="Starred" value={compact(derived.starred)} hint="pressed, not saved elsewhere" />
        <Stat label="Watched" value={compact(derived.watched)} hint="entries in history" />
        <Stat label="Screen time" value={`${hours}h`} hint="from recorded progress" />
        <Stat label="Missing" value={compact(derived.unreachable)} hint="flagged unreachable" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <section className="glass rounded-3xl p-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="label">Captured per month</p>
              <p className="mt-1 font-display text-xl tracking-wide text-ink uppercase">The last twelve</p>
            </div>
            <p className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">peak {peak}</p>
          </div>
          <div className="mt-5 flex items-end gap-1.5">
            {months.map((bucket) => (
              <div key={bucket.key} className="group flex flex-1 flex-col items-center gap-1.5">
                <span className="font-mono text-[9px] text-ink-faint opacity-0 transition-opacity group-hover:opacity-100">
                  {bucket.count}
                </span>
                <div
                  className="w-full rounded-t-[4px] bg-gradient-to-t from-accent/35 to-accent transition-[height] duration-500"
                  style={{ height: `${Math.max(4, Math.round((bucket.count / peak) * 132))}px` }}
                  title={`${bucket.label}: ${bucket.count} posts`}
                />
                <span className="font-mono text-[9px] tracking-[0.02em] text-ink-faint">{bucket.label.split(' ')[0]}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="glass flex flex-col justify-between rounded-3xl p-5">
          <div>
            <p className="label">The mix</p>
            <p className="mt-1 font-display text-xl tracking-wide text-ink uppercase">What it is made of</p>
          </div>
          <div className="mt-4 flex items-center gap-5">
            <div
              className="relative size-28 shrink-0 rounded-full"
              style={{ background: `conic-gradient(${gradient})` }}
              role="img"
              aria-label={segments.map((segment) => `${segment.label}: ${segment.value}`).join(', ')}
            >
              <div className="absolute inset-[13px] grid place-items-center rounded-full bg-cinema">
                <span className="font-display text-xl text-ink">{compact(posts.length)}</span>
              </div>
            </div>
            <ul className="flex-1 space-y-1.5">
              {segments.map((segment) => (
                <li key={segment.label} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="flex items-center gap-2 text-ink-muted">
                    <span className="size-2 rounded-full" style={{ background: segment.colour }} />
                    {segment.label}
                  </span>
                  <span className="font-mono text-[11px] text-ink">{Math.round((segment.value / mix.total) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="glass rounded-3xl p-5">
          <p className="label">Most kept</p>
          <p className="mt-1 font-display text-xl tracking-wide text-ink uppercase">Creators</p>
          <ul className="mt-4 space-y-2.5">
            {topCreators.map(([username, count]) => (
              <li key={username} className="flex items-center gap-3">
                <span className="w-28 truncate text-[12px] text-ink-muted">@{username}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${(count / (topCreators[0]?.[1] || 1)) * 100}%` }}
                  />
                </span>
                <span className="w-8 text-right font-mono text-[10.5px] text-ink-faint">{count}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="glass rounded-3xl p-5">
          <p className="label">Replayed</p>
          <p className="mt-1 font-display text-xl tracking-wide text-ink uppercase">Most watched</p>
          {mostWatched.length === 0 ? (
            <p className="mt-4 text-[12.5px] leading-relaxed text-ink-muted">
              Nothing watched twice yet. The cinema learns from what you open.
            </p>
          ) : (
            <ul className="mt-3 space-y-1">
              {mostWatched.map(({ post, count }) => (
                <li key={post.id}>
                  <button
                    type="button"
                    onClick={() => open(post)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-left text-[12px] text-ink-muted transition-colors hover:bg-white/6 hover:text-ink"
                  >
                    <span className="min-w-0 truncate">{titleOf(post)}</span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-faint">{count}×</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass rounded-3xl p-5">
          <p className="label">Recurring</p>
          <p className="mt-1 font-display text-xl tracking-wide text-ink uppercase">Tags</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map(([tag, count]) => (
              <span
                key={tag}
                className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10.5px] text-ink-muted"
              >
                #{tag} <span className="text-ink-faint">{count}</span>
              </span>
            ))}
            {!tags.length && <p className="text-[12.5px] text-ink-muted">No hashtags in this library.</p>}
          </div>
        </section>
      </div>

      <p className="mt-6 text-center font-mono text-[10px] tracking-[0.14em] text-ink-faint uppercase">
        {state.prefs.hideUnreachable ? 'Unreachable posts are left out of these numbers' : 'Unreachable posts are counted'}
      </p>
    </Screen>
  )
}
