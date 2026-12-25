/* Adapters: every export format becomes Post[]. Three are read here — the X
   bookmark export this library ships with (x-posts*.json), Reddit saved posts
   (r-posts.json) and the app's own `{ export_version: "saves-…", posts }` file —
   plus a best-effort generic reader for a plain array of posts. */

import type { Author, Media, MediaKind, Post, SourceId } from './types'

const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const ms = (value: unknown): number => {
  if (typeof value === 'number') return value < 1e12 ? value * 1000 : value
  const parsed = Date.parse(str(value))
  return Number.isFinite(parsed) ? parsed : 0
}

const tagsOf = (text: string): string[] => {
  const found = text.match(/#[\p{L}\p{N}_]+/gu) || []
  return [...new Set(found.map((tag) => tag.slice(1).toLowerCase()))].slice(0, 8)
}

const cleanText = (text: string): string =>
  text
    .replace(/https:\/\/t\.co\/\w+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const author = (partial: Partial<Author>): Author => ({
  id: str(partial.id),
  username: (str(partial.username) || 'unknown').replace(/^@/, ''),
  name: str(partial.name) || str(partial.username) || 'Unknown',
  avatar: str(partial.avatar),
})

const media = (
  partial: {
    id?: string
    postId: string
    kind?: string
    poster?: string
    thumb?: string
    url?: string
    sources?: { url: string; bitrate?: number }[]
    hls?: string
    width?: number
    height?: number
    aspect?: number
    duration?: number
    alt?: string
  },
  index: number,
): Media => {
  const kind: MediaKind =
    partial.kind === 'video' ? 'video' : partial.kind === 'gif' || partial.kind === 'animated_gif' ? 'gif' : 'photo'
  const sources = (partial.sources || []).filter((source) => !!source.url)
  if (!sources.length && partial.url && kind !== 'photo') sources.push({ url: partial.url })
  if (!sources.length && partial.url && kind === 'photo') sources.push({ url: partial.url })
  const width = num(partial.width)
  const height = num(partial.height)
  const aspect = num(partial.aspect) || (width && height ? width / height : 1)
  return {
    id: partial.id || `${partial.postId}:${index}`,
    postId: partial.postId,
    kind,
    poster: partial.poster || (kind === 'photo' ? partial.url || '' : ''),
    thumb: partial.thumb || partial.poster || partial.url || '',
    sources,
    hls: str(partial.hls),
    width,
    height,
    aspect: aspect || 1,
    duration: Math.max(0, num(partial.duration)),
    alt: str(partial.alt),
  }
}

const emptyMetrics = () => ({ likes: 0, replies: 0, reposts: 0, views: 0, score: 0, comments: 0 })

/* ── X bookmarks (x-posts.json, the exporter's `bookmarks` array) ─────────── */
type XMedia = {
  type?: string
  url?: string
  mp4?: string
  hls?: string
  poster?: string
  width?: number
  height?: number
  aspect?: number
  duration?: number
  alt?: string | null
  mp4_variants?: { bitrate?: number; url?: string }[]
}

type XPost = {
  tweet_id?: string | number
  original_tweet_id?: string | number
  id?: string | number
  tweet_url?: string
  canonical_url?: string
  url?: string
  text?: string
  tweet_created_at?: string
  captured_at?: string
  first_seen_at?: string
  author_id?: string
  author_username?: string
  author_name?: string
  author_profile_image_url?: string
  like_count_at_capture?: number
  reply_count_at_capture?: number
  retweet_count_at_capture?: number
  view_count_at_capture?: number
  media_items?: XMedia[]
  type?: string
  quoted_tweet?: { url?: string; text?: string; username?: string; name?: string } | null
}

const looksLikeX = (json: any): boolean =>
  !!json && Array.isArray(json.bookmarks) && (json.source === 'x' || 'export_version' in json)

function normalizeX(json: any, label: string): Post[] {
  const items: XPost[] = Array.isArray(json?.bookmarks) ? json.bookmarks : Array.isArray(json?.posts) ? json.posts : []
  return items.flatMap((item, index): Post[] => {
    const id = String(item.tweet_id || item.original_tweet_id || item.id || `${label}-${index}`)
    const username = str(item.author_username).replace(/^@/, '') || 'unknown'
    const text = cleanText(str(item.text))
    const mediaList = (item.media_items || []).map((raw, i) =>
      media(
        {
          postId: id,
          kind: raw.type,
          poster: raw.poster || raw.url,
          thumb: raw.poster || raw.url,
          url: raw.mp4 || raw.url,
          hls: raw.hls,
          sources: (raw.mp4_variants || []).flatMap((variant) =>
            variant.url ? [{ url: variant.url, bitrate: num(variant.bitrate) }] : [],
          ),
          width: num(raw.width),
          height: num(raw.height),
          aspect: num(raw.aspect),
          duration: num(raw.duration) / 1000,
          alt: raw.alt || '',
        },
        i,
      ),
    )
    return [
      {
        id: `x-${id}`,
        source: 'x' as SourceId,
        url: str(item.tweet_url) || str(item.canonical_url) || `https://x.com/${username}/status/${id}`,
        text,
        title: '',
        author: author({
          id: str(item.author_id),
          username,
          name: str(item.author_name),
          avatar: str(item.author_profile_image_url),
        }),
        createdAt: ms(item.tweet_created_at),
        savedAt: ms(item.captured_at) || ms(item.first_seen_at) || ms(item.tweet_created_at),
        media: mediaList,
        metrics: {
          ...emptyMetrics(),
          likes: num(item.like_count_at_capture),
          replies: num(item.reply_count_at_capture),
          reposts: num(item.retweet_count_at_capture),
          views: num(item.view_count_at_capture),
        },
        hashtags: tagsOf(text),
        subreddit: '',
        domain: 'x.com',
        nsfw: /nsfw|porn|xxx|explicit/i.test(text),
        kind: item.type === 'reply' ? 'reply' : item.type === 'quote' ? 'quote' : 'tweet',
        quoted: item.quoted_tweet
          ? {
              url: str(item.quoted_tweet.url),
              text: cleanText(str(item.quoted_tweet.text)),
              author: str(item.quoted_tweet.username) || str(item.quoted_tweet.name),
            }
          : null,
      },
    ]
  })
}

/* ── Reddit saved posts (r-posts.json) ────────────────────────────────────── */
type RedditMedia = {
  kind?: string
  url?: string
  poster?: string
  width?: number
  height?: number
  duration?: number
  hls?: string
  files?: { url?: string; height?: number }[]
}

type RedditPost = {
  id?: string
  fullname?: string
  title?: string
  author?: string
  subreddit?: string
  domain?: string
  url?: string
  permalink?: string
  created_at?: string
  captured_at?: string
  score?: number
  comments?: number
  nsfw?: boolean
  thumbnail?: string
  media?: RedditMedia[]
}

const looksLikeReddit = (json: any): boolean =>
  !!json && Array.isArray(json.posts) && (json.source === 'reddit' || !!json.account || !!json.scan)

function normalizeReddit(json: any): Post[] {
  const items: RedditPost[] = Array.isArray(json?.posts) ? json.posts : []
  return items.map((item, index): Post => {
    const id = str(item.id) || String(index)
    const text = cleanText(str(item.title))
    const link = str(item.permalink) || str(item.url)
    const mediaList = (item.media || []).flatMap((raw, i) => {
      /* A gallery is a page, not a file: the export carries no direct stills. */
      if (raw.kind === 'gallery') return []
      const kind = raw.kind === 'video' ? 'video' : raw.kind === 'gif' ? 'gif' : 'photo'
      /* Reddit video: `url` is the id, the ladder is `files`, the poster is the
         post's own thumbnail (the export keeps no full-size still). */
      const ladder = (raw.files || []).flatMap((file) =>
        file.url ? [{ url: file.url, bitrate: num(file.height) * 1000 }] : [],
      )
      const unique = [...new Map(ladder.map((source) => [source.url, source])).values()]
      const sources = kind === 'video' ? unique : []
      const playable = kind === 'video' ? sources.length > 0 : !!raw.url
      if (!playable && !raw.hls) return []
      const poster = raw.poster || (kind === 'photo' ? raw.url : '') || item.thumbnail || ''
      return [
        media(
          {
            postId: id,
            kind,
            poster,
            thumb: poster,
            url: kind === 'photo' ? raw.url : undefined,
            sources,
            hls: str(raw.hls).replaceAll('&amp;', '&'),
            width: raw.width,
            height: raw.height,
            duration: raw.duration,
          },
          i,
        ),
      ]
    })
    return {
      id: `reddit-${id}`,
      source: 'reddit',
      url: link || `https://www.reddit.com/comments/${id}`,
      text,
      title: str(item.title),
      author: author({ username: str(item.author), name: str(item.author) }),
      createdAt: ms(item.created_at),
      savedAt: ms(item.captured_at) || ms(item.created_at),
      media: mediaList,
      metrics: { ...emptyMetrics(), score: num(item.score), comments: num(item.comments) },
      hashtags: tagsOf(text),
      subreddit: str(item.subreddit),
      domain: str(item.domain) || 'reddit.com',
      nsfw: !!item.nsfw,
      kind: 'reddit',
      quoted: null,
    }
  })
}

/* ── the app's own export ─────────────────────────────────────────────────── */
const looksLikeSaves = (json: any): boolean =>
  !!json && Array.isArray(json.posts) && typeof json.export_version === 'string'

function normalizeSaves(json: any): Post[] {
  return (json.posts as any[]).map(
    (post, index): Post => ({
      id: str(post.id) || `file-${index}`,
      source: (post.source === 'reddit' ? 'reddit' : 'file') as SourceId,
      url: str(post.url),
      text: cleanText(str(post.text)),
      title: str(post.title),
      author: author(post.author || {}),
      createdAt: ms(post.createdAt),
      savedAt: ms(post.savedAt) || ms(post.createdAt),
      media: (post.media || []).map((raw: any, i: number) =>
        media(
          {
            id: raw.id,
            postId: str(post.id),
            kind: raw.kind,
            poster: raw.poster,
            thumb: raw.thumb,
            url: raw.sources?.[0]?.url,
            sources: raw.sources,
            hls: raw.hls,
            width: raw.width,
            height: raw.height,
            aspect: raw.aspect,
            duration: raw.duration,
            alt: raw.alt,
          },
          i,
        ),
      ),
      metrics: { ...emptyMetrics(), ...(post.metrics || {}) },
      hashtags: Array.isArray(post.hashtags) ? post.hashtags : tagsOf(str(post.text)),
      subreddit: str(post.subreddit),
      domain: str(post.domain),
      nsfw: !!post.nsfw,
      kind: 'link',
      quoted: post.quoted || null,
    }),
  )
}

/* A plain array of posts, or `{ posts: [...] }` with no export_version: read the
   handful of field names every bookmark tool agrees on. */
const looksLikeGeneric = (json: any): boolean =>
  Array.isArray(json) || (!!json && Array.isArray(json.posts) && !looksLikeSaves(json) && !looksLikeReddit(json))

function normalizeGeneric(json: any): Post[] {
  const items: any[] = Array.isArray(json) ? json : json.posts
  return items.map((item, index): Post => {
    const text = cleanText(str(item.text || item.title || item.caption))
    const id = str(item.id || item.tweet_id || item.url) || `generic-${index}`
    const mediaUrls: string[] = Array.isArray(item.media)
      ? item.media.flatMap((m: any) => (typeof m === 'string' ? [m] : [m?.url || m?.src || '']))
      : Array.isArray(item.images)
        ? item.images
        : []
    return {
      id: `file-${id}`,
      source: 'file',
      url: str(item.url || item.permalink),
      text,
      title: str(item.title),
      author: author({
        username: item.author?.username || item.author || item.username,
        name: item.author?.name || item.author_name,
        avatar: item.author?.avatar || item.author_profile_image_url,
      }),
      createdAt: ms(item.createdAt || item.created_at || item.created_at_iso),
      savedAt: ms(item.savedAt || item.saved_at) || ms(item.createdAt || item.created_at),
      media: mediaUrls.filter(Boolean).map((url, i) =>
        media(
          {
            postId: String(id),
            kind: /\.(mp4|webm|m3u8)(\?|$)/i.test(url) ? 'video' : 'photo',
            poster: url,
            url,
          },
          i,
        ),
      ),
      metrics: emptyMetrics(),
      hashtags: tagsOf(text),
      subreddit: '',
      domain: '',
      nsfw: false,
      kind: 'link',
      quoted: null,
    }
  })
}

export interface ParsedExport {
  posts: Post[]
  adapter: 'x' | 'reddit' | 'saves' | 'generic' | 'unknown'
  fileCount: number
}

/** One JSON value, whichever export it came from. */
export function parseExport(json: unknown, label = 'import'): ParsedExport {
  if (looksLikeX(json)) return { posts: normalizeX(json, label), adapter: 'x', fileCount: 1 }
  if (looksLikeReddit(json)) return { posts: normalizeReddit(json), adapter: 'reddit', fileCount: 1 }
  if (looksLikeSaves(json)) return { posts: normalizeSaves(json), adapter: 'saves', fileCount: 1 }
  if (looksLikeGeneric(json)) return { posts: normalizeGeneric(json), adapter: 'generic', fileCount: 1 }
  return { posts: [], adapter: 'unknown', fileCount: 0 }
}
