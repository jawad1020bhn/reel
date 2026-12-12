/* The canonical shapes every layer agrees on — translated from the JSDoc that used to
   be the only contract (src/core/domain/model.js). These are types only: the runtime
   objects are still built by core.domain.model, which imports these. */

/** `photo` is a still and never plays; `video` and `gif` are playable. */
type MediaKind = "photo" | "video" | "gif";

/** One playable or displayable item inside a post. */
interface Media {
  /** `${postId}:${index}` — stable across reloads, used as the DOM/media key. */
  id: string;
  postId: string;
  /** 0-based position inside the post. */
  index: number;
  kind: MediaKind;
  /** Still image URL: the photo itself, or the video's poster. */
  thumb: string;
  poster: string;
  /** Video ladder, best-first. Empty for stills. */
  sources: MediaVariant[];
  hls: string;
  /** Play the HLS stream before the listed sources (see README §1 on m3u8). */
  hlsFirst: boolean;
  /** Synced sound track for video-only sources (Reddit CMAF). */
  audio: string;
  width: number;
  height: number;
  /** width / height, 1 when unknown. */
  aspect: number;
  /** Seconds; 0 for stills. */
  duration: number;
  alt: string;
  /** Only a poster frame survived: the playable file is not known (see adapters/common). */
  posterOnly?: boolean;
  /** Legacy single-source URL some stored exports still carry; scans fall back to it. */
  url?: string;
}

interface MediaVariant {
  url: string;
  type: string;
  bitrate?: number | string;
  /** True for a file on the configured local media folder: it is tried first. */
  local?: boolean;
}

interface PostAuthor {
  id: string;
  username: string;
  name: string;
  avatar: string;
}

interface PostMetrics {
  likes: number;
  reposts: number;
  replies: number;
  views: number;
  bookmarks: number;
}

interface PostFlags {
  sensitive: boolean;
  reply: boolean;
  repostedBy: string;
}

interface QuotedPost {
  id: string;
  username: string;
  name: string;
  text: string;
  url: string;
  /* The caption block reads the raw field names, and xreels passes the export's own
     object through unchanged — so both spellings are in play at runtime. */
  author_name?: string;
  author_username?: string;
}

type Platform = "x" | "reddit";

interface Post {
  id: string;
  url: string;
  /** Cleaned caption; the trailing t.co media link is removed. */
  text: string;
  rawText: string;
  lang: string;
  /** ms, when the post was published. */
  createdAt: number;
  /** ms, when it was bookmarked/captured; falls back to createdAt. */
  savedAt: number;
  /** Capture order, lower = saved earlier. */
  order: number;
  author: PostAuthor;
  metrics: PostMetrics;
  media: Media[];
  hashtags: string[];
  links: string[];
  quoted: QuotedPost | null;
  flags: PostFlags;
  /** Adapter id that produced the post. */
  source: string;
  platform: Platform;
  /** Lowercase search blob; built once by catalog.load, empty before that. */
  haystack: string;
}

/** What an adapter supplies: a Post before the defaults are filled in. */
interface PostPartial {
  id: string | number;
  url?: string;
  text?: string;
  lang?: string;
  createdAt?: number;
  savedAt?: number;
  order?: number;
  author?: Partial<PostAuthor>;
  metrics?: Partial<PostMetrics>;
  media?: MediaPartial[];
  hashtags?: string[];
  links?: string[];
  quoted?: QuotedPost | null;
  flags?: Partial<PostFlags>;
  source?: string;
  platform?: Platform;
  [vendorField: string]: unknown;
}

interface MediaPartial {
  index?: number;
  kind?: MediaKind;
  thumb?: string;
  poster?: string;
  sources?: MediaVariant[];
  hls?: string;
  hlsFirst?: boolean;
  audio?: string;
  width?: number;
  height?: number;
  aspect?: number;
  duration?: number;
  alt?: string;
  [vendorField: string]: unknown;
}

/** Primary classification used by facets and by the query engine's kind filter. */
type PostKind = "all" | "video" | "short" | "long" | "photo" | "carousel" | "gif" | "text";

/** The user's relation to a post — the `state` half of a query. */
type PostState = "all" | "unseen" | "seen" | "starred" | "hidden" | "progress" | "unreachable";

type SortName =
  | "saved" | "newest" | "oldest" | "likes" | "views"
  | "longest" | "shortest" | "random" | "smart" | "creator";

type Orientation = "vertical" | "square" | "landscape";

/* The payload each event carries to its listeners. Kept next to the names so the two
   cannot drift; a listener annotates its argument with the matching payload type. */
interface EventPayloads {
  "dataset:changed": { source: DatasetSource; count: number };
  "unreachable:changed": Record<string, never>;
  "post:deleted": { id: string };
  /* A drag-and-drop import carries the dropped File with the "dropped" phase. */
  "dataset:progress": { phase: string; message: string; progress?: number; file?: File };
  "dataset:error": { error: string | Error };
  "activity:changed": {
    kind: "seen" | "star" | "hide" | "progress" | "collection" | "view" | "bulk";
    ids: string[];
  };
  "prefs:changed": { prefs: Record<string, unknown>; patch: Record<string, unknown> };
  "route:changed": { route: Route; prev: Route | null };
  "viewer:open": { ids: string[]; index: number; label?: string };
  "viewer:closed": Record<string, never>;
  "ui:toast": { message: string; kind?: "info" | "ok" | "warn" | "error"; action?: { label: string; onClick: () => void } };
  "palette:open": Record<string, never>;
  "playback:changed": { muted: boolean; speed: number; active: string };
  "lock:locked": Record<string, never>;
  "lock:unlocked": Record<string, never>;
  /* actions.addToCollection normalises one id into a list before emitting. */
  "collection:pick": { ids: string[] };
  "ui:resize": { width: number; height: number };
}

/* --- the user's activity document (app.activity) -------------------------------- */

interface ProgressEntry { t: number; d: number; at: number }
interface DwellEntry { t: number; n: number; s: number; at: number }
interface HistoryEntry { id: string; at: number; ms: number; ratio: number }
interface DeckRecord { ids: string[]; seed: number; at: number; size?: number; reached?: number }

interface Collection {
  id: string;
  name: string;
  createdAt: number;
  ids: string[];
}

interface SavedView { name: string; spec: QuerySpec; createdAt: number }

interface ActivityData {
  seen: Record<string, number>;
  starred: Record<string, number>;
  hidden: Record<string, number>;
  progress: Record<string, ProgressEntry>;
  collections: Collection[];
  views: SavedView[];
  opens: Record<string, number>;
  creators: Record<string, number>;
  unavailable: Record<string, number>;
  notes: Record<string, unknown>;
  dwell: Record<string, DwellEntry>;
  creatorDwell: Record<string, DwellEntry>;
  creatorsAt: Record<string, number>;
  history: HistoryEntry[];
  deck: DeckRecord | null;
  /** Migration marker: the version of the Reddit dead-mark reset already applied. */
  redditMarksReset?: string;
}

interface QualityStats {
  firstTen: number | null;
  meanAttention: number | null;
  skipRate: number;
  visits: number;
  reached: number | null;
  deckAt: number;
}
