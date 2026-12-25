import { Bookmark, Check, Film, Images } from 'lucide-react'
import { useState } from 'react'

import type { Post } from '@/data/types'
import { compact, duration, isVideo, posterOf, primaryMedia, titleOf } from '@/lib/format'
import { useStore } from '@/store'

export function PostTile({
  post,
  onOpen,
  onCollect,
  priority = false,
  size = 'md',
}: {
  post: Post
  onOpen: (post: Post) => void
  onCollect?: (post: Post) => void
  priority?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const { state, dispatch } = useStore()
  const media = primaryMedia(post)
  const starred = !!state.stars[post.id]
  const [failed, setFailed] = useState(false)
  const poster = posterOf(post)
  const ratio = media ? Math.min(1.5, Math.max(0.62, 1 / (media.aspect || 1))) : 1.2
  const pad = size === 'sm' ? 'p-2.5' : 'p-3.5'

  return (
    <article
      className="group relative isolate overflow-hidden rounded-2xl border border-white/8 bg-cinema-2/80 transition-colors duration-300 hover:border-white/16"
      style={{ aspectRatio: `1 / ${ratio}` }}
    >
      <button
        type="button"
        onClick={() => onOpen(post)}
        aria-label={`Open ${titleOf(post)}`}
        className="absolute inset-0 z-10 cursor-pointer"
      />

      {poster && !failed ? (
        <>
          <img
            aria-hidden
            src={poster || undefined}
            alt=""
            className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-xl"
            loading="lazy"
          />
          <img
            src={poster || undefined}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => {
              setFailed(true)
              if (!state.unreachable[post.id]) dispatch({ type: 'unreachable', id: post.id, value: true })
            }}
            className="relative size-full object-contain transition-transform duration-500 group-hover:scale-[1.015]"
          />
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col justify-end gap-2 bg-[linear-gradient(150deg,#17171b,#0b0b0d)] p-4">
          <span className="label">{post.source === 'reddit' ? `r/${post.subreddit || 'saved'}` : 'Text post'}</span>
          <p className="line-clamp-4 text-[13px] leading-snug text-ink/85">{post.text || titleOf(post)}</p>
        </div>
      )}

      <div aria-hidden className="pointer-events-none absolute inset-0 scrim-b opacity-95" />

      <div className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 ${pad}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-black/55 px-2 py-0.5 font-mono text-[9px] tracking-[0.16em] text-white/75 uppercase backdrop-blur">
            {post.source === 'reddit' ? 'Reddit' : post.source === 'x' ? 'X' : 'File'}
          </span>
          {media?.kind === 'video' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-white/80 backdrop-blur">
              <Film size={9} /> {duration(media.duration)}
            </span>
          )}
          {post.media.length > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 font-mono text-[9px] text-white/80 backdrop-blur">
              <Images size={9} /> {post.media.length}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label={starred ? 'Remove star' : 'Star this post'}
          aria-pressed={starred}
          onClick={(event) => {
            event.stopPropagation()
            dispatch({ type: 'star', id: post.id })
          }}
          className={`pointer-events-auto grid size-8 place-items-center rounded-full border backdrop-blur transition-colors ${
            starred
              ? 'border-accent/60 bg-accent text-white'
              : 'border-white/15 bg-black/40 text-white/80 hover:bg-black/65 hover:text-white'
          }`}
        >
          {starred ? <Check size={13} /> : <Bookmark size={13} />}
        </button>
      </div>

      <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 ${pad}`}>
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-medium text-ink">@{post.author.username}</p>
          <p className="mt-0.5 truncate font-mono text-[10px] tracking-[0.06em] text-ink-muted">
            {media && isVideo(media) ? 'VIDEO' : 'PHOTO'} · {compact(post.metrics.likes || post.metrics.score)}
            {post.metrics.score ? ' PTS' : ' LIKES'}
          </p>
        </div>
        {onCollect && (
          <button
            type="button"
            aria-label="Add to a collection"
            onClick={(event) => {
              event.stopPropagation()
              onCollect(post)
            }}
            className="pointer-events-auto grid size-8 shrink-0 place-items-center rounded-full border border-white/15 bg-black/40 text-white/80 backdrop-blur transition-colors hover:bg-black/65 hover:text-white"
          >
            <PlusGlyph />
          </button>
        )}
      </div>
    </article>
  )
}

function PlusGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  )
}
