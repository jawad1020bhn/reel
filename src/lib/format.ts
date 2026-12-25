import type { Media, Post } from '@/data/types'

/** A number the way a cinema poster would set it: 12.4K, 1.2M. */
export function compact(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value < 1000) return String(Math.round(value))
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`
  return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

export function duration(seconds: number): string {
  if (!seconds || seconds < 1) return '—'
  const total = Math.round(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  if (mins >= 60) {
    const hours = Math.floor(mins / 60)
    return `${hours}:${String(mins % 60).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function relative(timestamp: number): string {
  if (!timestamp) return 'unknown'
  const delta = Date.now() - timestamp
  const mins = Math.round(delta / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.round(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.round(months / 12)}y ago`
}

export function day(timestamp: number): string {
  if (!timestamp) return 'Undated'
  return new Date(timestamp).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

export function month(timestamp: number): string {
  if (!timestamp) return '—'
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
}

/**
 * The same picture at thumbnail size. X's CDN serves any size from one url
 * (`?name=`), so a grid of fifty tiles can read 50 × 680 px instead of
 * 50 × 4 MP — the difference between a phone that scrolls and one that does not.
 * Every other host is returned untouched.
 */
export function smallImage(url: string, size: 'small' | 'medium' = 'small'): string {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    if (parsed.hostname === 'pbs.twimg.com' || parsed.hostname.endsWith('.pbs.twimg.com')) {
      parsed.searchParams.set('name', size)
      return parsed.toString()
    }
    return url
  } catch {
    return url
  }
}

export const isVideo = (media: Media): boolean => media.kind === 'video' || media.kind === 'gif'

export function primaryMedia(post: Post): Media | null {
  if (!post.media.length) return null
  return post.media.find((media) => media.kind === 'video') || post.media[0]
}

/** Best stream for a `<video>`: the largest mp4 that is not the tiny fallback. */
export function bestSource(media: Media): string {
  const sources = [...media.sources].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
  return sources[0]?.url || ''
}

export function posterOf(post: Post): string {
  const media = primaryMedia(post)
  return media?.poster || media?.thumb || ''
}

export function titleOf(post: Post): string {
  if (post.title) return post.title
  const firstLine = post.text.split('\n')[0].replace(/#[\p{L}\p{N}_]+/gu, '').trim()
  if (firstLine) return firstLine.slice(0, 120)
  return post.source === 'reddit' ? post.subreddit || 'Saved post' : `@${post.author.username}`
}

export function excerpt(post: Post, max = 180): string {
  const text = post.text.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function hasMedia(post: Post): boolean {
  return post.media.length > 0
}
