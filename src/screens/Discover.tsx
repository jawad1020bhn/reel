import { ArrowRight, Play, Sparkles, Star } from 'lucide-react'
import { useMemo, useState } from 'react'

import { GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { notify } from '@/lib/notify'
import { Poster } from '@/components/Media'
import { PostTile } from '@/components/PostTile'
import { Rail, RailItem } from '@/components/Rail'
import { Chip, SectionHead, Stat } from '@/components/ui'
import type { Post } from '@/data/types'
import { compact, duration, posterOf, relative, titleOf, smallImage } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useDerived, useStore } from '@/store'

import { CollectDialog, Screen, usePostOpen } from './shared'

type SourceFilter = 'all' | 'x' | 'reddit'

export function DiscoverScreen() {
  const { visible, state, dispatch } = useStore()
  const derived = useDerived()
  const { navigate } = useRouter()
  const open = usePostOpen()
  const [source, setSource] = useState<SourceFilter>('all')
  const [collect, setCollect] = useState<Post | null>(null)

  const pool = useMemo(
    () => (source === 'all' ? visible : visible.filter((post) => post.source === source)),
    [source, visible],
  )

  const withMedia = useMemo(() => pool.filter((post) => post.media.length), [pool])

  const featured = useMemo(() => {
    const videos = withMedia.filter((post) => post.media.some((media) => media.kind === 'video'))
    const ranked = [...(videos.length ? videos : withMedia)].sort(
      (a, b) => b.metrics.likes + b.metrics.score - (a.metrics.likes + a.metrics.score),
    )
    return ranked[0] || null
  }, [withMedia])

  const keepWatching = useMemo(() => {
    const byId = new Map(visible.map((post) => [post.id, post] as const))
    return state.history
      .map((entry) => byId.get(entry.postId))
      .filter((post): post is Post => !!post)
      .slice(0, 12)
  }, [state.history, visible])

  const fresh = useMemo(() => [...withMedia].sort((a, b) => b.savedAt - a.savedAt).slice(0, 14), [withMedia])

  const topCreators = useMemo(() => {
    const counts = new Map<string, { post: Post; count: number }>()
    for (const post of withMedia) {
      const entry = counts.get(post.author.username)
      if (entry) entry.count += 1
      else counts.set(post.author.username, { post, count: 1 })
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12)
  }, [withMedia])

  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const post of pool) for (const tag of post.hashtags) counts.set(tag, (counts.get(tag) || 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
  }, [pool])

  return (
    <Screen wide>
      <SectionHead
        eyebrow="Discover"
        title="What to watch"
        count={`${compact(pool.length)} posts`}
        actions={
          <GlassTabs
            aria-label="Source"
            value={source}
            onValueChange={(value) => setSource(value as SourceFilter)}
            options={[
              { value: 'all', label: 'All' },
              { value: 'x', label: 'X' },
              { value: 'reddit', label: 'Reddit' },
            ]}
          />
        }
      >
        One film at a time. The feature below is the most-watched thing you have saved; the rails are what sits
        around it.
      </SectionHead>

      {featured && (
        <section className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
          <article className="relative isolate overflow-hidden rounded-3xl border border-white/10 bg-black">
            <Poster src={posterOf(featured)} alt="" className="aspect-[16/9] w-full" priority backdrop />
            <div aria-hidden className="pointer-events-none absolute inset-0 scrim-b" />
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 md:p-7">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-accent px-2.5 py-1 font-mono text-[9.5px] tracking-[0.18em] text-white uppercase">
                  Feature
                </span>
                <span className="font-mono text-[10px] tracking-[0.12em] text-ink-muted uppercase">
                  {featured.source === 'reddit' ? `r/${featured.subreddit}` : 'X'} · {relative(featured.savedAt)}
                </span>
              </div>
              <h2 className="display max-w-2xl text-[clamp(1.8rem,4vw,3.1rem)] text-ink">{titleOf(featured)}</h2>
              <p className="max-w-xl line-clamp-2 text-[13px] leading-relaxed text-ink-muted">
                @{featured.author.username} · {compact(featured.metrics.likes || featured.metrics.score)} likes ·{' '}
                {duration(featured.media[0]?.duration || 0)}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => open(featured)}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-[13px] font-semibold text-black transition-colors hover:bg-white/85"
                >
                  <Play size={15} fill="currentColor" /> Watch now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'star', id: featured.id })
                    notify.success(state.stars[featured.id] ? 'Star removed' : 'Starred')
                  }}
                  className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13px] text-ink"
                >
                  <Star size={15} fill={state.stars[featured.id] ? 'currentColor' : 'none'} />
                  {state.stars[featured.id] ? 'Starred' : 'Star'}
                </button>
                <button
                  type="button"
                  onClick={() => setCollect(featured)}
                  className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13px] text-ink"
                >
                  <Sparkles size={15} /> Add to a reel
                </button>
              </div>
            </div>
          </article>

          <aside className="flex flex-col gap-3">
            <div className="glass rounded-3xl p-4">
              <GlassSlideToConfirm
                fillClassName="bg-accent text-white"
                pendingLabel="Shuffling"
                successLabel="Shuffled"
                onConfirm={() => {
                  navigate(`${screenPath.watch()}?shuffle=1`)
                  return Promise.resolve()
                }}
              >
                Slide to shuffle the cinema
              </GlassSlideToConfirm>
              <p className="mt-3 text-[12px] leading-relaxed text-ink-muted">
                A deliberate gesture for the one action that changes the whole evening.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Stat label="In the library" value={compact(pool.length)} hint={`${compact(derived.videos)} with video`} />
              <Stat label="Creators" value={compact(derived.creators)} hint={`${compact(derived.starred)} starred`} />
              <Stat label="Watched" value={compact(derived.watched)} hint="sessions on this device" />
              <Stat label="Reels" value={compact(state.collections.length)} hint="collections you made" />
            </div>

            <div className="glass flex flex-1 flex-col justify-center gap-2 rounded-3xl p-4">
              <p className="label">Top tags</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.slice(0, 10).map(([tag, count]) => (
                  <Chip key={tag} onClick={() => navigate(screenPath.library(tag))} title={`${count} posts`}>
                    #{tag}
                  </Chip>
                ))}
                {!tags.length && <p className="text-[12px] text-ink-faint">No tags in this source.</p>}
              </div>
            </div>
          </aside>
        </section>
      )}

      {keepWatching.length > 0 && (
        <div className="mt-10">
          <Rail title="Keep watching" hint="Where you stopped, in order">
            {keepWatching.map((post) => (
              <RailItem key={post.id}>
                <PostTile post={post} onOpen={open} onCollect={setCollect} size="sm" />
              </RailItem>
            ))}
          </Rail>
        </div>
      )}

      <div className="mt-10">
        <Rail
          title="Fresh finds"
          hint="Newest captures first"
          action={
            <button
              type="button"
              onClick={() => navigate(screenPath.library())}
              className="inline-flex items-center gap-1 text-[12px] text-ink-muted transition-colors hover:text-ink"
            >
              Library <ArrowRight size={13} />
            </button>
          }
        >
          {fresh.map((post) => (
            <RailItem key={post.id}>
              <PostTile post={post} onOpen={open} onCollect={setCollect} />
            </RailItem>
          ))}
        </Rail>
      </div>

      <div className="mt-10">
        <Rail title="Who you keep" hint="Creators with the most saved posts">
          {topCreators.map(({ post, count }) => (
            <RailItem key={post.author.username} width={188}>
              <button
                type="button"
                onClick={() => navigate(screenPath.creator(post.author.username))}
                className="group relative isolate block w-full overflow-hidden rounded-2xl border border-white/8 bg-cinema-2 text-left"
              >
                <Poster src={smallImage(posterOf(post)) || undefined} alt="" className="aspect-[4/5] w-full" />
                <div aria-hidden className="pointer-events-none absolute inset-0 scrim-b" />
                <div className="absolute inset-x-0 bottom-0 p-3">
                  <p className="truncate text-[12.5px] font-medium text-ink">@{post.author.username}</p>
                  <p className="font-mono text-[10px] tracking-[0.1em] text-ink-muted uppercase">{count} posts</p>
                </div>
              </button>
            </RailItem>
          ))}
        </Rail>
      </div>

      <CollectDialog post={collect} onClose={() => setCollect(null)} />
    </Screen>
  )
}
