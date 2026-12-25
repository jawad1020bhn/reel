/* The one shape the whole rebuilt UI agrees on. Adapters turn any export into
   these; screens never see a vendor field. */

export type SourceId = 'x' | 'reddit' | 'file'

export type MediaKind = 'video' | 'photo' | 'gif'

export interface MediaSource {
  url: string
  bitrate?: number
}

export interface Media {
  id: string
  postId: string
  kind: MediaKind
  /** Still frame used for grids and as a poster. */
  poster: string
  thumb: string
  sources: MediaSource[]
  hls: string
  width: number
  height: number
  aspect: number
  /** Seconds. */
  duration: number
  alt: string
}

export interface Author {
  id: string
  username: string
  name: string
  avatar: string
}

export interface Metrics {
  likes: number
  replies: number
  reposts: number
  views: number
  score: number
  comments: number
}

export interface Post {
  id: string
  source: SourceId
  url: string
  text: string
  title: string
  author: Author
  createdAt: number
  savedAt: number
  media: Media[]
  metrics: Metrics
  hashtags: string[]
  subreddit: string
  domain: string
  nsfw: boolean
  kind: 'tweet' | 'reply' | 'quote' | 'reddit' | 'link'
  quoted: { url: string; text: string; author: string } | null
}

export interface CatalogSourceFile {
  name: string
  posts: number
  adapter: string
  bytes: number
}

export interface Catalog {
  posts: Post[]
  files: CatalogSourceFile[]
  loadedAt: number
  /** Files that were expected but could not be read, for the Import screen. */
  errors: string[]
}

export const EMPTY_CATALOG: Catalog = { posts: [], files: [], loadedAt: 0, errors: [] }
