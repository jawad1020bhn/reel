import { Bookmark, ExternalLink, FolderPlus, Play, Volume2, VolumeX } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { VideoPlayer } from '@/components/Media'
import { notify } from '@/lib/notify'
import { posterOf, relative, titleOf } from '@/lib/format'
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

  /* The lock screen should agree with the frame. */
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.playbackState = paused ? 'paused' : 'playing'
    } catch {
      /* a browser that keeps its own counsel */
    }
  }, [paused])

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
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, dispatch, go, state.prefs.muted, state.stars])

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
      className="relative h-[100dvh] w-full touch-none overflow-hidden bg-black select-none"
      onPointerDown={(event) => {
        drag.current = { y: event.clientY, t: Date.now() }
      }}
      onPointerUp={(event) => {
        const start = drag.current
        drag.current = null
        if (!start) return
        const delta = event.clientY - start.y
        const quick = Date.now() - start.t < 400
        if (Math.abs(delta) > 70) {
          go(delta < 0 ? 1 : -1)
          return
        }
        /* A tap on the reel hushes the video, the way a reel does — a tap on a
           control stays that control's. */
        if (!quick || Math.abs(delta) > 12) return
        if (event.target instanceof Element && event.target.closest('button, a, [role="button"], input')) return
        if (media && media.kind !== 'photo') setPaused((value) => !value)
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

      {/* A reel: the media, a hairline of progress while it plays, and the four
          things one actually does — save, put it in a reel, hush it, open it where
          it came from. No caption, no counts, no chrome. */}
      {media && media.kind !== 'photo' && (
        <div aria-hidden className="absolute inset-x-0 top-0 z-20 h-[2px] bg-white/20">
          <div
            className="h-full bg-accent transition-[width] duration-150 ease-linear"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      )}

      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[38%] scrim-b" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-28 scrim-r" />

      {/* Paused by a tap: one glyph, so the frame does not look broken. */}
      {paused && state.prefs.autoplay && media && media.kind !== 'photo' && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
          <span className="fade-in grid size-16 place-items-center rounded-full bg-black/45 text-white/90 backdrop-blur-sm">
            <Play size={22} fill="currentColor" className="ml-0.5" />
          </span>
        </div>
      )}

      {/* who posted it — one line, above the dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+98px)]">
        <div className="flex min-w-0 items-center gap-2.5">
          {current.author.avatar ? (
            <img
              src={current.author.avatar || undefined}
              alt=""
              className="size-9 rounded-full border border-white/20 object-cover"
              loading="lazy"
              decoding="async"
            />
          ) : (
            <span className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/10 text-[11px] text-ink">
              {current.author.username.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-medium text-ink">@{current.author.username}</p>
            <p className="truncate font-mono text-[9.5px] tracking-[0.1em] text-ink-faint uppercase">
              {current.source === 'reddit' ? `r/${current.subreddit || 'saved'}` : 'x bookmark'} · {relative(current.createdAt)}
            </p>
          </div>
        </div>
        {current.media.length > 1 && (
          <div className="mt-2 flex items-center gap-1.5 pl-[46px]">
            {current.media.map((item, itemIndex) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Show media ${itemIndex + 1}`}
                onClick={() => setMediaIndex(itemIndex)}
                className={`pointer-events-auto h-1.5 rounded-full transition-all ${
                  itemIndex === mediaIndex ? 'w-5 bg-ink' : 'w-1.5 bg-white/35'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* the rail — bottom right, where a thumb rests */}
      <div className="absolute right-3 bottom-[calc(env(safe-area-inset-bottom,0px)+104px)] z-20 flex flex-col items-center gap-2.5 md:right-6">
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
      </div>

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
