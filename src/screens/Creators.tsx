import { ArrowLeft, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'

import { GlassTabs } from '@/components/liquid-glass'
import { PostTile } from '@/components/PostTile'
import { EmptyState, SectionHead } from '@/components/ui'
import type { Post } from '@/data/types'
import { compact, posterOf, smallImage } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { CollectDialog, Screen, usePostOpen } from './shared'

interface Creator {
  username: string
  name: string
  avatar: string
  posts: Post[]
  media: number
  likes: number
  last: number
}

export function CreatorsScreen() {
  const { visible } = useStore()
  const { route, navigate } = useRouter()
  const open = usePostOpen()
  const [sort, setSort] = useState<'posts' | 'recent' | 'likes'>('posts')
  const [query, setQuery] = useState('')
  const [collect, setCollect] = useState<Post | null>(null)
  const [limit, setLimit] = useState(48)

  const creators = useMemo(() => {
    const map = new Map<string, Creator>()
    for (const post of visible) {
      const entry = map.get(post.author.username)
      if (entry) {
        entry.posts.push(post)
        entry.media += post.media.length
        entry.likes += post.metrics.likes + post.metrics.score
        entry.last = Math.max(entry.last, post.savedAt)
      } else {
        map.set(post.author.username, {
          username: post.author.username,
          name: post.author.name,
          avatar: post.author.avatar,
          posts: [post],
          media: post.media.length,
          likes: post.metrics.likes + post.metrics.score,
          last: post.savedAt,
        })
      }
    }
    const list = [...map.values()]
    if (sort === 'posts') list.sort((a, b) => b.posts.length - a.posts.length)
    else if (sort === 'recent') list.sort((a, b) => b.last - a.last)
    else list.sort((a, b) => b.likes - a.likes)
    return list
  }, [sort, visible])

  const current = route.param ? creators.find((creator) => creator.username === route.param) : undefined

  if (route.param && current) {
    return (
      <Screen wide>
        <button
          type="button"
          onClick={() => navigate(screenPath.creators())}
          className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12px] text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft size={13} /> All creators
        </button>

        <div className="mb-6 flex flex-wrap items-center gap-4">
          {current.avatar ? (
            <img src={current.avatar || undefined} alt="" className="size-16 rounded-full border border-white/15 object-cover" />
          ) : (
            <span className="grid size-16 place-items-center rounded-full border border-white/15 bg-white/10 font-display text-2xl text-ink">
              {current.username.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="label">Creator</p>
            <h1 className="display text-[clamp(1.9rem,4vw,2.8rem)] text-ink">@{current.username}</h1>
            <p className="text-[12.5px] text-ink-muted">
              {current.name} · {compact(current.posts.length)} saved posts · {compact(current.media)} media ·{' '}
              {compact(current.likes)} likes
            </p>
          </div>
        </div>

        <div className="columns-2 gap-3 sm:columns-3 xl:columns-4">
          {current.posts.map((post, index) => (
            <div key={post.id} className="mb-3 break-inside-avoid">
              <PostTile post={post} onOpen={open} onCollect={setCollect} priority={index < 4} />
            </div>
          ))}
        </div>

        <CollectDialog post={collect} onClose={() => setCollect(null)} />
      </Screen>
    )
  }

  const matching = creators.filter((creator) => {
    const needle = query.trim().toLowerCase()
    if (!needle) return true
    return creator.username.toLowerCase().includes(needle) || creator.name.toLowerCase().includes(needle)
  })

  return (
    <Screen>
      <SectionHead
        eyebrow="Creators"
        title="Who you keep"
        count={`${creators.length} creators`}
        actions={
          <GlassTabs
            aria-label="Sort creators"
            value={sort}
            onValueChange={(value) => setSort(value as typeof sort)}
            options={[
              { value: 'posts', label: 'Most saved' },
              { value: 'recent', label: 'Recent' },
              { value: 'likes', label: 'Most liked' },
            ]}
          />
        }
      >
        Every account whose work you have kept, and how much of it. Open one to see their shelf.
      </SectionHead>

      <div className="glass mb-5 flex h-11 items-center gap-2 rounded-full px-3.5 sm:max-w-sm">
        <Search size={15} className="text-ink-faint" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search a handle or a name…"
          aria-label="Search creators"
          className="h-full w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
        />
      </div>

      {matching.length === 0 ? (
        <EmptyState icon={Users} title="No creators match">
          Try a shorter search.
        </EmptyState>
      ) : (
        <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {matching.slice(0, limit).map((creator) => (
            <button
              key={creator.username}
              type="button"
              onClick={() => navigate(screenPath.creator(creator.username))}
              className="group flex flex-col overflow-hidden rounded-3xl border border-white/8 bg-cinema-2/70 p-3 text-left transition-colors hover:border-white/18"
            >
              <div className="flex items-center gap-3">
                {creator.avatar ? (
                  <img src={creator.avatar || undefined} alt="" loading="lazy" className="size-11 rounded-full border border-white/12 object-cover" />
                ) : (
                  <span className="grid size-11 place-items-center rounded-full border border-white/12 bg-white/8 font-display text-lg text-ink">
                    {creator.username.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-ink">{creator.name}</p>
                  <p className="truncate font-mono text-[10.5px] tracking-[0.08em] text-ink-muted">@{creator.username}</p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 font-mono text-[10px] text-ink-muted">
                  {compact(creator.posts.length)}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {creator.posts.slice(0, 3).map((post) => (
                  <img
                    key={post.id}
                    src={smallImage(posterOf(post)) || undefined}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="aspect-square w-full rounded-lg bg-black object-contain opacity-85"
                  />
                ))}
              </div>
              <div className="mt-2.5 flex items-center justify-between font-mono text-[10px] tracking-[0.1em] text-ink-faint uppercase">
                <span>{compact(creator.media)} media</span>
                <span>{compact(creator.likes)} likes</span>
              </div>
            </button>
          ))}
        </div>
        {limit < matching.length && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setLimit((value) => value + 48)}
              className="h-10 rounded-full border border-white/12 bg-white/[0.05] px-4 text-[12.5px] text-ink-muted transition-colors hover:text-ink"
            >
              Show {Math.min(48, matching.length - limit)} more creators
            </button>
          </div>
        )}
        </>
      )}

      <CollectDialog post={collect} onClose={() => setCollect(null)} />
    </Screen>
  )
}
