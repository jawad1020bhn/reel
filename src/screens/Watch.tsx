import { Bookmark, ChevronDown, ChevronUp, ExternalLink, FolderPlus, Maximize2, Shuffle, Volume2, VolumeX, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { VideoPlayer } from '@/components/Media'
import { notify } from '@/lib/notify'
import { duration, excerpt, posterOf, relative, titleOf } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'
import type { Post } from '@/data/types'

/* The dialog and its glass are fetched the first time something is collected;
   until then the cinema does not carry the engine at all. */
const CollectDialog = lazy(async () => ({ default: (await import('./shared')).CollectDialog }))

/* The cinema: one post at a time, the artwork never cropped, chrome floating over
   it. Swipe or drag up for the next, down for the previous; J/K and the arrows do
   the same on a keyboard. */
export function WatchScreen() {
  const { visible, state, dispatch, loading } = useStore()
  const { route, navigate } = useRouter()
  /* The cinema is anchored to a post, not to a number: the library keeps arriving
     (and losing posts that 404) behind the frame, and a feed that reorders must
     not swap what the visitor is watching. */
  const [anchor, setAnchor] = useState<string | null>(null)
  const [mediaIndex, setMediaIndex] = useState(0)
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(!state.prefs.autoplay)
  const [viewer, setViewer] = useState(false)
  const [collect, setCollect] = useState<Post | null>(null)
  const drag = useRef<{ y: number; t: number } | null>(null)
  const recorded = useRef<Set<string>>(new Set())

  const feed = useMemo(() => visible.filter((post) => post.media.length > 0), [visible])
  const index = useMemo(() => {
    if (!feed.length) return 0
    if (!anchor) return 0
    const found = feed.findIndex((post) => post.id === anchor)
    return found < 0 ? 0 : found
  }, [feed, anchor])
  const current = feed[index]
  const media = current ? current.media[Math.min(mediaIndex, current.media.length - 1)] : null
  const poster = current ? posterOf(current) : ''

  /* A deep link (?post=) is read from the route, and only the route: the feed
     changing under it must not move the frame. */
  useEffect(() => {
    const wanted = route.query.get('post')
    if (!wanted) return
    setAnchor((held) => (held === wanted ? held : wanted))
  }, [route.hash])

  useEffect(() => {
    if (!route.query.get('shuffle') || !feed.length) return
    setAnchor(feed[Math.floor(Math.random() * feed.length)].id)
    navigate(screenPath.watch(), { replace: true })
  }, [route.hash, feed, navigate])

  /* The next post, the last one, a new one from the shuffle: the url follows the
     frame the visitor asked for, never a merge in the background. */
  const go = useCallback(
    (delta: number) => {
      if (!feed.length) return
      const next = Math.min(feed.length - 1, Math.max(0, index + delta))
      setAnchor(feed[next].id)
    },
    [feed, index],
  )

  useEffect(() => {
    setMediaIndex(0)
    setProgress(0)
  }, [anchor])

  useEffect(() => {
    if (!current) return
    if (!recorded.current.has(current.id)) {
      recorded.current.add(current.id)
      dispatch({ type: 'watch', id: current.id, progress: 0, duration: media?.duration || 0 })
    }
  }, [current, dispatch, media?.duration])

  useEffect(() => {
    if (!anchor) return
    navigate(screenPath.viewer(anchor), { replace: true })
  }, [anchor, navigate])

  /* Media Session is the lock screen, not a bonus: title, artwork and the four
     actions a phone expects, re-bound to whatever is on screen. */
  useEffect(() => {
    if (!current || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const artwork = posterOf(current)
    session.metadata = new MediaMetadata({
      title: titleOf(current),
      artist: `@${current.author.username}`,
      album: 'saves',
      artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/jpeg' }] : [],
    })
    const bind = (action: MediaSessionAction, handler: (() => void) | null): void => {
      try {
        session.setActionHandler(action, handler)
      } catch {
        /* an action this browser does not know */
      }
    }
    bind('play', () => setPaused(false))
    bind('pause', () => setPaused(true))
    bind('nexttrack', () => go(1))
    bind('previoustrack', () => go(-1))
    return () => {
      for (const action of ['play', 'pause', 'nexttrack', 'previoustrack'] as MediaSessionAction[]) bind(action, null)
    }
  }, [current, go])

  useEffect(() => {
    setPaused(!state.prefs.autoplay)
  }, [index, state.prefs.autoplay])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      /* The palette and the dialogs own the keyboard while they are up. */
      if (target instanceof Element && target.closest('[aria-modal="true"]')) return
      if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J' || event.key === ' ') {
        event.preventDefault()
        go(1)
      } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
        event.preventDefault()
        go(-1)
      } else if (event.key === 'm' || event.key === 'M') {
        dispatch({ type: 'prefs', patch: { muted: !state.prefs.muted } })
      } else if ((event.key === 's' || event.key === 'S') && current) {
        dispatch({ type: 'star', id: current.id })
        notify.success(state.stars[current.id] ? 'Star removed' : 'Starred')
      } else if ((event.key === 'f' || event.key === 'F') && current) {
        setViewer(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, dispatch, go, state.prefs.muted, state.stars])

  const share = async (post: Post): Promise<void> => {
    try {
      if (navigator.share) await navigator.share({ title: titleOf(post), url: post.url })
      else {
        await navigator.clipboard.writeText(post.url)
        notify.success('Link copied')
      }
    } catch {
      notify.error('Could not share that link')
    }
  }

  const recordProgress = (currentTime: number, total: number): void => {
    if (!current || !total) return
    const ratio = currentTime / total
    setProgress(ratio)
    const milestone = Math.floor(ratio * 4) / 4
    if (milestone > 0) dispatch({ type: 'watch', id: current.id, progress: Math.min(1, milestone), duration: total })
  }

  if (loading && !feed.length) {
    return (
      <div className="grid h-[100dvh] place-items-center">
        <p className="label">Opening the cinema…</p>
      </div>
    )
  }

  if (!feed.length) {
    return (
      <div className="grid h-[100dvh] place-items-center px-6">
        <div className="glass max-w-sm rounded-3xl p-7 text-center">
          <p className="display text-3xl text-ink">Nothing to screen</p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
            {visible.length
              ? 'The posts you have saved carry no playable media. Import an export with photos or video.'
              : 'Import a bookmark export to fill the cinema.'}
          </p>
          <button
            type="button"
            onClick={() => navigate(screenPath.import())}
            className="mt-5 h-11 rounded-full bg-accent px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#ff1a25]"
          >
            Import a library
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="relative h-[100dvh] w-full overflow-hidden bg-black"
      onPointerDown={(event) => {
        drag.current = { y: event.clientY, t: Date.now() }
      }}
      onPointerUp={(event) => {
        const start = drag.current
        drag.current = null
        if (!start) return
        const delta = event.clientY - start.y
        if (Math.abs(delta) > 70 && Date.now() - start.t < 900) go(delta < 0 ? 1 : -1)
      }}
    >
      {media && (
        <div key={`${current.id}:${mediaIndex}`} className="absolute inset-0 fade-in">
          {media.kind === 'photo' ? (
            <>
              <img
                aria-hidden
                data-backdrop=""
                src={(media.poster || media.thumb) || undefined}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-2xl"
              />
              <img
                src={(media.sources[0]?.url || media.poster) || undefined}
                alt={media.alt}
                className="relative mx-auto size-full object-contain"
                loading="eager"
                decoding="async"
              />
            </>
          ) : (
            <VideoPlayer
              media={media}
              muted={state.prefs.muted}
              volume={state.prefs.volume}
              autoPlay={state.prefs.autoplay && !paused}
              loop={false}
              className="absolute inset-0 size-full"
              onProgress={recordProgress}
              onEnded={() => go(1)}
            />
          )}
        </div>
      )}

      {/* preload the next poster so a swipe never waits */}
      {feed
        .slice(index + 1, index + 2)
        .filter((post) => !!posterOf(post))
        .map((post) => (
          <img key={post.id} src={posterOf(post) || undefined} alt="" aria-hidden className="hidden" loading="eager" />
        ))}

      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-44 scrim-t" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%] scrim-b" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-32 scrim-r" />

      {/* top strip */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4 safe-top md:p-6">
        <div className="flex items-center gap-2">
          <span className="glass rounded-full px-3 py-1.5 font-mono text-[10px] tracking-[0.16em] text-ink-muted uppercase">
            {String(index + 1).padStart(2, '0')} / {feed.length}
          </span>
          <span className="glass hidden rounded-full px-3 py-1.5 font-mono text-[10px] tracking-[0.16em] text-ink-muted uppercase sm:inline">
            {current.source === 'reddit' ? `r/${current.subreddit || 'saved'}` : 'X bookmark'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate(`${screenPath.watch()}?shuffle=1`)}
          className="glass grid size-10 place-items-center rounded-full text-ink-muted transition-colors hover:text-ink"
          aria-label="Shuffle"
          title="Shuffle"
        >
          <Shuffle size={16} />
        </button>
      </div>

      {/* right rail */}
      <div className="no-scrollbar absolute right-3 top-1/2 z-20 flex max-h-[78dvh] -translate-y-1/2 flex-col items-center gap-2 overflow-y-auto py-1 md:right-6">
        <RailButton
          label={state.stars[current.id] ? 'Unstar' : 'Star'}
          active={!!state.stars[current.id]}
          onClick={() => {
            dispatch({ type: 'star', id: current.id })
            notify.success(state.stars[current.id] ? 'Star removed' : 'Starred')
          }}
        >
          <Bookmark size={17} fill={state.stars[current.id] ? 'currentColor' : 'none'} />
        </RailButton>
        <RailButton label="Add to a reel" onClick={() => setCollect(current)}>
          <FolderPlus size={17} />
        </RailButton>
        <RailButton
          label={state.prefs.muted ? 'Unmute' : 'Mute'}
          onClick={() => dispatch({ type: 'prefs', patch: { muted: !state.prefs.muted } })}
        >
          {state.prefs.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </RailButton>
        <RailButton label="Open the original" onClick={() => window.open(current.url, '_blank', 'noopener,noreferrer')}>
          <ExternalLink size={17} />
        </RailButton>
        <RailButton label="Full screen" onClick={() => setViewer(true)}>
          <Maximize2 size={17} />
        </RailButton>

        <div className="mt-1 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => go(-1)}
            disabled={index === 0}
            aria-label="Previous post"
            className="glass grid size-9 place-items-center rounded-full text-ink-muted transition-colors hover:text-ink disabled:opacity-35"
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            disabled={index >= feed.length - 1}
            aria-label="Next post"
            className="glass grid size-9 place-items-center rounded-full text-ink-muted transition-colors hover:text-ink disabled:opacity-35"
          >
            <ChevronDown size={16} />
          </button>
        </div>
      </div>

      {/* caption */}
      <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-40 md:px-8 md:pb-36">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2.5">
            {current.author.avatar ? (
              <img src={current.author.avatar || undefined} alt="" className="size-8 rounded-full border border-white/20 object-cover" loading="lazy" />
            ) : (
              <span className="grid size-8 place-items-center rounded-full border border-white/15 bg-white/10 text-[11px] text-ink">
                {current.author.username.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-ink">{current.author.name}</p>
              <p className="truncate font-mono text-[10px] tracking-[0.08em] text-ink-muted">
                @{current.author.username} · {relative(current.createdAt)}
              </p>
            </div>
          </div>

          <h1 className="display mt-3 line-clamp-2 text-[clamp(1.6rem,4.4vw,2.6rem)] text-ink">{titleOf(current)}</h1>
          {current.text && (
            <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-ink-muted">{excerpt(current, 220)}</p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {current.hashtags.slice(0, 5).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => navigate(screenPath.library(tag))}
                className="rounded-full border border-white/12 bg-black/35 px-2.5 py-1 font-mono text-[10px] tracking-[0.06em] text-ink-muted backdrop-blur transition-colors hover:text-ink"
              >
                #{tag}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-[10px] tracking-[0.12em] text-ink-muted uppercase">
            <span>{media ? duration(media.duration) : '—'}</span>
            <span>{current.metrics.likes ? `${current.metrics.likes.toLocaleString()} likes` : `${current.metrics.score || 0} points`}</span>
            <span>{current.author.username}</span>
            {current.media.length > 1 && (
              <span className="flex items-center gap-1">
                {current.media.map((item, itemIndex) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Media ${itemIndex + 1}`}
                    onClick={() => setMediaIndex(itemIndex)}
                    className={`h-1.5 rounded-full transition-all ${itemIndex === mediaIndex ? 'w-5 bg-ink' : 'w-1.5 bg-white/30'}`}
                  />
                ))}
              </span>
            )}
          </div>

          <div className="mt-4 h-[3px] w-full max-w-md overflow-hidden rounded-full bg-white/12">
            <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      </div>

      {viewer && <Viewer post={current} mediaIndex={mediaIndex} onMediaIndex={setMediaIndex} onClose={() => setViewer(false)} onCollect={() => setCollect(current)} />}
      {collect && (
        <Suspense fallback={null}>
          <CollectDialog post={collect} onClose={() => setCollect(null)} />
        </Suspense>
      )}
    </div>
  )
}

function RailButton({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string
  children: React.ReactNode
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={`glass grid size-11 place-items-center rounded-full transition-colors ${
        active ? 'text-accent-text' : 'text-ink hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}

/* ── the viewer: one post, as large as the screen allows ─────────────────── */
function Viewer({
  post,
  mediaIndex,
  onMediaIndex,
  onClose,
  onCollect,
}: {
  post: Post
  mediaIndex: number
  onMediaIndex: (index: number) => void
  onClose: () => void
  onCollect: () => void
}) {
  const { state, dispatch } = useStore()
  const media = post.media[Math.min(mediaIndex, post.media.length - 1)]

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') onMediaIndex(Math.min(post.media.length - 1, mediaIndex + 1))
      if (event.key === 'ArrowLeft') onMediaIndex(Math.max(0, mediaIndex - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mediaIndex, onClose, onMediaIndex, post.media.length])

  return (
    <div className="fade-in fixed inset-0 z-[80] flex flex-col bg-black/92 backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3 p-4 safe-top">
        <span className="glass rounded-full px-3 py-1.5 font-mono text-[10px] tracking-[0.16em] text-ink-muted uppercase">
          Viewer · {mediaIndex + 1}/{post.media.length}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => dispatch({ type: 'star', id: post.id })}
            aria-label="Star"
            className={`glass grid size-10 place-items-center rounded-full ${state.stars[post.id] ? 'text-accent-text' : 'text-ink'}`}
          >
            <Bookmark size={16} fill={state.stars[post.id] ? 'currentColor' : 'none'} />
          </button>
          <button type="button" onClick={onCollect} aria-label="Add to a reel" className="glass grid size-10 place-items-center rounded-full text-ink">
            <FolderPlus size={16} />
          </button>
          <button type="button" onClick={onClose} aria-label="Close viewer" className="glass grid size-10 place-items-center rounded-full text-ink">
            <X size={17} />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {media.kind === 'photo' ? (
          <img src={(media.sources[0]?.url || media.poster) || undefined} alt={media.alt} className="size-full object-contain" />
        ) : (
          <VideoPlayer
            media={media}
            muted={state.prefs.muted}
            volume={state.prefs.volume}
            autoPlay
            loop
            className="absolute inset-0"
            onFail={() => dispatch({ type: 'unreachable', id: post.id, value: true })}
          />
        )}
        {post.media.length > 1 && (
          <div className="absolute inset-x-0 bottom-4 flex justify-center gap-1.5">
            {post.media.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Show media ${index + 1}`}
                onClick={() => onMediaIndex(index)}
                className={`h-1.5 rounded-full transition-all ${index === mediaIndex ? 'w-6 bg-ink' : 'w-1.5 bg-white/40'}`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="p-4 pb-6 safe-bottom">
        <p className="truncate text-[13px] text-ink">
          {titleOf(post)} <span className="text-ink-faint">· @{post.author.username}</span>
        </p>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-ink-muted">{excerpt(post, 200)}</p>
      </div>
    </div>
  )
}
