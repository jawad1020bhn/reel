import { useEffect, useRef, useState } from 'react'

import type { Media } from '@/data/types'
import { bestSource } from '@/lib/format'

/* ── artwork ────────────────────────────────────────────────────────────────
   Media is never cropped: a landscape clip is letterboxed on a blurred copy of
   itself, so a portrait feed and a wide film can share one row. */

export function Poster({
  src,
  alt = '',
  className = '',
  priority = false,
  onFail,
  fit = 'contain',
  children,
}: {
  src?: string
  alt?: string
  className?: string
  priority?: boolean
  onFail?: () => void
  fit?: 'contain' | 'cover'
  children?: React.ReactNode
}) {
  const [failed, setFailed] = useState(!src)
  const source = src || ''
  useEffect(() => setFailed(!source), [source])

  return (
    <div className={`relative isolate overflow-hidden bg-cinema-2 ${className}`}>
      {source && !failed && (
        <img
          aria-hidden
          src={source}
          alt=""
          className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-45 blur-2xl"
        />
      )}
      {source && !failed ? (
        <img
          src={source}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => {
            setFailed(true)
            onFail?.()
          }}
          className={`relative size-full ${fit === 'cover' ? 'object-cover' : 'object-contain'}`}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-[linear-gradient(140deg,#141418,#0a0a0c)]">
          <span className="font-mono text-[10px] tracking-[0.2em] text-ink-faint uppercase">No preview</span>
        </div>
      )}
      {children}
    </div>
  )
}

declare global {
  interface Window {
    Hls?: new (config?: unknown) => {
      loadSource: (url: string) => void
      attachMedia: (media: HTMLMediaElement) => void
      on: (event: string, handler: () => void) => void
      destroy: () => void
    }
  }
}

let hlsPromise: Promise<void> | null = null
function loadHls(): Promise<void> {
  if (window.Hls) return Promise.resolve()
  if (!hlsPromise) {
    hlsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = '/vendor/hls.min.js'
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('hls.js could not be loaded'))
      document.head.appendChild(script)
    })
  }
  return hlsPromise
}

export interface VideoProps {
  media: Media
  muted: boolean
  volume?: number
  autoPlay?: boolean
  loop?: boolean
  className?: string
  onProgress?: (current: number, duration: number) => void
  onEnded?: () => void
  onFail?: () => void
  active?: boolean
}

/** A `<video>` that prefers the export's mp4 ladder and falls back to its HLS
    playlist through the vendored hls.js (a `.m3u8` is never handed to `<video>`). */
export function VideoPlayer({
  media,
  muted,
  volume = 0.8,
  autoPlay = false,
  loop = true,
  className = '',
  onProgress,
  onEnded,
  onFail,
  active = true,
}: VideoProps) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const fail = useRef(onFail)
  const [blocked, setBlocked] = useState(false)
  const [ready, setReady] = useState(false)
  const mp4 = bestSource(media)
  fail.current = onFail

  useEffect(() => {
    const element = ref.current
    if (!element) return
    element.muted = muted
    element.volume = Math.min(1, Math.max(0, volume))
  }, [muted, volume])

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (autoPlay && active) {
      const attempt = element.play()
      if (attempt) attempt.catch(() => setBlocked(true))
    } else {
      element.pause()
    }
  }, [autoPlay, active, mp4])

  useEffect(() => {
    const element = ref.current
    if (!element || mp4 || !media.hls) return
    let destroy = (): void => {}
    let cancelled = false
    void loadHls()
      .then(() => {
        if (cancelled || !ref.current || !window.Hls) return
        const instance = new window.Hls()
        instance.loadSource(media.hls)
        instance.attachMedia(ref.current)
        instance.on('hlsError', () => fail.current?.())
        destroy = () => instance.destroy()
      })
      .catch(() => fail.current?.())
    return () => {
      cancelled = true
      destroy()
    }
  }, [media.hls, mp4])

  return (
    <div className={`relative isolate overflow-hidden bg-black ${className}`}>
      {media.poster && <Poster src={media.poster} alt={media.alt} className="absolute inset-0 size-full" />}
      <video
        ref={ref}
        src={mp4 || undefined}
        poster={media.poster || undefined}
        playsInline
        loop={loop}
        muted={muted}
        preload="metadata"
        onLoadedData={() => setReady(true)}
        onError={() => fail.current?.()}
        onEnded={onEnded}
        onTimeUpdate={(event) => {
          const element = event.currentTarget
          if (element.duration && Number.isFinite(element.duration)) {
            onProgress?.(element.currentTime, element.duration)
          }
        }}
        className={`relative size-full object-contain transition-opacity duration-500 ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
      {blocked && (
        <button
          type="button"
          onClick={() => {
            setBlocked(false)
            void ref.current?.play()
          }}
          aria-label="Play"
          className="absolute inset-0 grid place-items-center bg-black/30"
        >
          <span className="glass grid size-16 place-items-center rounded-full text-ink">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden>
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </button>
      )}
    </div>
  )
}

export function DurationBadge({ seconds, kind }: { seconds: number; kind: Media['kind'] }) {
  if (!seconds && kind === 'photo') return null
  return (
    <span className="rounded-full bg-black/65 px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.08em] text-white/90 backdrop-blur">
      {kind === 'photo' ? 'PHOTO' : formatSeconds(seconds)}
    </span>
  )
}

function formatSeconds(seconds: number): string {
  if (!seconds) return 'LOOP'
  const total = Math.round(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}
