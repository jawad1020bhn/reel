/* The shape of every module's public surface, as the XR factory receives it.

   These interfaces are what the translated .ts files annotate their factory parameter
   with. They are written from the module's own `return { ... }` and from how callers use
   it, and they are the reason the translation is worth doing: a call to a method that
   does not exist is a build error, not a runtime "is not a function".

   Only translated modules are declared here. A module still written in .js is typed
   `any` at its call sites, so the translation can proceed one file at a time. */

interface UtilModule {
  fnv1a(str: string): string;
  seededRandom(seed: number): () => number;
  shuffle<T>(list: readonly T[], seed?: number): T[];
  daySeed(date?: Date): number;
  parseDate(value: unknown): number;
  monthKey(ms: number): string;
  sameMonthDay(ms: number, ref?: number): boolean;
  hourOf(ms: number): number;
  parseDurationSpec(str: unknown): number;
  MONTHS: readonly string[];
  extractHashtags(text: string): string[];
  cleanText(text: unknown): string;
  truncate(str: unknown, n?: number): string;
  slug(str: unknown): string;
  toNumber(v: unknown): number;
  clamp(n: number, lo: number, hi: number): number;
  uniq<T>(list: readonly T[], keyFn?: (item: T) => unknown): T[];
  groupBy<T, K>(list: readonly T[], keyFn: (item: T) => K): Map<K, T[]>;
  debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void;
  throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void;
  uid(): string;
  seekCoalescer(apply: (t: number) => void, opts?: {
    frame?: (fn: () => void) => number;
    cancelFrame?: (h: number) => void;
  }): {
    request(t: number): void;
    flush(): void;
    cancel(): void;
    readonly pending: number | null;
  };
}

interface ModelModule {
  SHORT_MAX_SECONDS: number;
  KINDS: readonly MediaKind[];
  createMedia(partial: MediaPartial): Media;
  createPost(partial: PostPartial): Post;
  haystack(p: Post): string;
  platformLabel(post: Post | null | undefined): string;
  hasMedia(post: Post): boolean;
  isCarousel(post: Post): boolean;
  primary(post: Post): Media | null;
  hasVideo(post: Post): boolean;
  isGif(post: Post): boolean;
  duration(post: Post): number;
  isShort(post: Post, max?: number): boolean;
  isLong(post: Post, max?: number): boolean;
  orientation(media: Media | null | undefined): Orientation;
  kindOf(post: Post, shortMax?: number): PostKind;
}

/* --- core.query.search --------------------------------------------------------- */

interface SearchToken {
  /** A free word, a "quoted phrase", or a FIELDS key (is/dur/likes/views/…). */
  type: string;
  value: string;
  neg: boolean;
}

interface SearchHints {
  /** `sort:smart` in the query text overrides the spec's sort. */
  sort: string | null;
  /** Every `@creator` mentioned; used to preselect facets. */
  from: string[];
}

interface CompiledSearch {
  predicate: (p: Post, ctx: any) => boolean;
  tokens: SearchToken[];
  hints: SearchHints;
  /** True when the text contained no narrowing term at all. */
  empty: boolean;
}

/** What every query predicate may ask about a post and the user's relation to it. */
interface QueryContext {
  kindOf(post: Post): PostKind;
  isSeen(id: string): boolean;
  isStarred(id: string): boolean;
  isHidden(id: string): boolean;
  inCollection(collectionId: string, postId: string): boolean;
  progressOf(post: Post): number;   // 0 when never opened; activity.progressOf never returns null
  progressAt(post: Post): number;
  duration(post: Post): number;
  [extra: string]: any;
}

interface SearchModule {
  tokenize(input: string): SearchToken[];
  compile(input: string): CompiledSearch;
  parseNumber(str: string): number;
  rangePredicate(spec: string, parse: (s: string) => number): ((x: number) => boolean) | null;
}

/* --- core.query.engine --------------------------------------------------------- */

interface QuerySpec {
  /** Free text in the search language (core.query.search). */
  q?: string;
  kind?: PostKind;
  state?: PostState;
  creator?: string;
  collection?: string;
  /** YYYY-MM of the post date. */
  month?: string;
  /** YYYY-MM of the capture date. */
  savedMonth?: string;
  sort?: SortName;
  seed?: number;
  /** 0 = every match. */
  limit?: number;
  explain?: boolean;
}

/** A QuerySpec after normalizeSpec: every field present and valid. */
interface NormalizedSpec {
  q: string;
  kind: PostKind;
  state: PostState;
  creator: string;
  collection: string;
  month: string;
  savedMonth: string;
  sort: SortName;
  seed: number;
  limit: number;
}

interface ExplainEntry {
  weight: number;
  notes: string[];
  lead?: boolean;
  broke?: string[];
}

interface QueryResult {
  items: Post[];
  /** Matches before `limit` was applied. */
  total: number;
  spec: NormalizedSpec;
  explain: Map<string, ExplainEntry> | null;
}

interface FacetCounts {
  all: number; video: number; short: number; long: number; photo: number;
  carousel: number; gif: number; text: number; unseen: number; seen: number;
  starred: number; hidden: number; progress: number; unavailable: number; dup: number;
}

/** The learned signals the smart shuffle reads, all optional. */
interface SmartSignals {
  mode?: "fresh" | "balanced" | "discovery";
  attentionOf?(id: string): number;
  skipRateOf?(id: string): number;
  affinityOf?(user: string): number;
  /** May be a getter, so the deck is only read when a shuffle runs. */
  lastDeck?: string[] | (() => string[] | null) | null;
  sessionSeen?: string[] | null;
}

interface SmartContext extends QueryContext {
  signals?: SmartSignals;
  isUnavailable?(id: string): boolean;
  isExcluded?(id: string): boolean;
  isDuplicate?(id: string): boolean;
}

interface EngineModule {
  run(posts: Post[], spec: QuerySpec, ctx: SmartContext): QueryResult;
  facets(posts: Post[], ctx: QueryContext): FacetCounts;
  normalizeSpec(spec?: QuerySpec): NormalizedSpec;
  toParams(spec: QuerySpec): Record<string, string>;
  fromParams(params: Record<string, unknown> | null | undefined): NormalizedSpec;
  describe(spec: QuerySpec): string;
  smartShuffle(items: Post[], seed: number, ctx: SmartContext, options?: { want?: number; explain?: boolean }): Post[];
  KINDS: string[];
  STATES: string[];
  SORTS: string[];
  DEFAULT: Readonly<NormalizedSpec>;
}

/* --- core.domain.events -------------------------------------------------------- */

/** Where the loaded library came from (a file in data/, or a restore). */
interface DatasetSource {
  id: string;
  label: string;
  count?: number;
  loadedAt?: number;
  error?: string;
}

type EventName =
  | "dataset:changed" | "unreachable:changed" | "post:deleted" | "dataset:progress"
  | "dataset:error" | "activity:changed" | "prefs:changed" | "route:changed"
  | "viewer:open" | "viewer:closed" | "ui:toast" | "palette:open"
  | "playback:changed" | "lock:locked" | "lock:unlocked" | "collection:pick" | "ui:resize";

interface EventsModule {
  readonly DATASET_CHANGED: "dataset:changed";
  readonly UNREACHABLE_CHANGED: "unreachable:changed";
  readonly POST_DELETED: "post:deleted";
  readonly DATASET_PROGRESS: "dataset:progress";
  readonly DATASET_ERROR: "dataset:error";
  readonly ACTIVITY_CHANGED: "activity:changed";
  readonly PREFS_CHANGED: "prefs:changed";
  readonly ROUTE_CHANGED: "route:changed";
  readonly VIEWER_OPEN: "viewer:open";
  readonly VIEWER_CLOSED: "viewer:closed";
  readonly TOAST: "ui:toast";
  readonly PALETTE_OPEN: "palette:open";
  readonly PLAYBACK_CHANGED: "playback:changed";
  readonly LOCKED: "lock:locked";
  readonly UNLOCKED: "lock:unlocked";
  readonly COLLECTION_PICK: "collection:pick";
  readonly RESIZE: "ui:resize";
}

/* --- core.availability --------------------------------------------------------- */

interface AvailabilityConfigRaw {
  enabled?: boolean | number | string;
  seed?: string | number;
  graceMinutes?: number | string;
  forceTries?: number | string;
  forceMinutes?: number | string;
}

interface AvailabilityConfig {
  enabled: boolean;
  seed: string;
  /** Minutes to finish after a window closes. */
  graceMinutes: number;
  /** Correct passcodes in a row that force a closed library open (0 = never). */
  forceTries: number;
  forceMinutes: number;
}

interface DayWindow { start: number; end: number }

interface MonthWeek { index: number; from: number; to: number; quota: number }

interface MonthPlan {
  year: number;
  month: number;
  days: number[];
  set: Set<number>;
  weeks: Array<MonthWeek & { days: number[] }>;
}

interface DayPlan {
  year: number;
  month: number;
  day: number;
  /** A working day: `windows` are the blackouts. */
  working: boolean;
  windows: DayWindow[];
  open: DayWindow[];
}

interface WeekContext {
  before: number[];
  after: number[];
  beforeWeekdays: Set<number> | null;
  afterWeekdays: Set<number> | null;
}

type AvailabilityPhase = "open" | "soon" | "hours" | "later" | "tomorrow" | "today";

interface AvailabilityStatus {
  open: boolean;
  working: boolean;
  window: DayWindow | null;
  until: Date | null;
  remaining: number;
  daysAhead: number;
}

interface AvailabilityModule {
  normalize(raw: AvailabilityConfigRaw | null | undefined): AvailabilityConfig;
  monthPlan(seed: string, year: number, month: number): MonthPlan;
  dayPlan(seed: string, year: number, month: number, day: number): DayPlan;
  status(seed: string, now?: Date): AvailabilityStatus;
  phase(s: AvailabilityStatus | null | undefined): AvailabilityPhase;
  isWorkingDay(seed: string, year: number, month: number, day: number): boolean;
  constants: Record<string, number | readonly number[]>;
  _internal: Record<string, (...args: any[]) => any>;
}

/* --- core.ranking.rails -------------------------------------------------------- */

interface Rail {
  id: string;
  family: string;
  /** i18n key; `{x}`/`{n}` placeholders are filled from params. */
  title: string;
  hint: string;
  params?: Record<string, string | number>;
  items: Post[];
  /** What "Explore all" opens in Library, so rail and full list cannot disagree. */
  spec: QuerySpec | null;
  specDisabled?: boolean;
  watchable: boolean;
  layout: string;
  min?: number;
}

/** The context a rail builder receives. */
interface BuildContext {
  posts: Post[];
  ctx: QueryContext & SmartContext;
  q(spec: QuerySpec): Post[];
  qw(spec: QuerySpec, salt?: number): Post[];
  rnd(): number;
  seed: number;
  now: number;
  limit: number;
  /** Creators/tags already spotlighted on this page. */
  used: { creators: Set<string>; tags: Set<string> };
}

interface RailDefinition {
  id: string;
  family: string;
  weight: number;
  build(B: BuildContext): Partial<Rail> | null;
}

interface RailsModule {
  build(posts: Post[], ctx: QueryContext & SmartContext, opts?: { now?: number; seed?: number; limit?: number; count?: number }): Rail[];
  /** The post to feature at the top of Discover (not a rail). */
  spotlight(posts: Post[], ctx: QueryContext, opts?: { seed?: number }): Post | null;
  POOL: RailDefinition[];
  LIMIT: number;
  COUNT: number;
}

/** A collection as the rails see it. */
interface CollectionRef { id: string; name: string; ids: string[] }

/** A month bucket with its post count (catalog.months / catalog.savedMonths). */
interface MonthCount { key: string; count: number; label: string }

/* --- core.adapters.* ----------------------------------------------------------- */

/** A video variant exactly as some export format names it (vendor fields included). */
interface VendorVariant {
  url?: string;
  src?: string;
  type?: string;
  contentType?: string;
  content_type?: string;
  bitrate?: number | string;
  bit_rate?: number | string;
  [vendorField: string]: unknown;
}

/** One import format. Adding a format = one file that calls registry.register(). */
interface Adapter {
  id: string;
  label: string;
  /** 0..1 confidence that this JSON is the format the adapter understands. */
  score(json: unknown): number;
  /** Posts, already normalised through core.domain.model. */
  normalize(json: unknown): PostPartial[];
}

interface NormalizeResult {
  posts: Post[];
  /** Id of the adapter that won. */
  adapter: string;
  label: string;
  /** Rows skipped: no id, or a duplicate. */
  dropped: number;
  /** Posts with no media at all. */
  textOnly: number;
}

interface RegistryModule {
  register(adapter: Adapter): Adapter;
  detect(json: unknown): { adapter: Adapter; score: number } | null;
  normalize(input: unknown, options?: { platform?: Platform; keepTextOnly?: boolean }): NormalizeResult;
  normalizeAsync(input: unknown, options?: { platform?: Platform; keepTextOnly?: boolean; chunk?: number }, onProgress?: ((done: number, total: number) => void) | null): Promise<NormalizeResult>;
  parseInput(input: unknown): unknown;
  list(): Adapter[];
}

interface CommonAdapterModule {
  videoSources(input: { mp4?: string; variants?: VendorVariant[]; hls?: string }): { sources: MediaVariant[]; hls: string };
  guessType(url: string): string;
  bareImageUrl(url: string | null | undefined): string;
  isVideoThumb(url: string | null | undefined): boolean;
  isVideoFile(url: string | null | undefined): boolean;
  mediaFromUrl(url: string, index: number): MediaPartial;
  statusUrl(username: string | null | undefined, id: string): string;
  idFromUrl(url: unknown): string;
  usernameFromUrl(url: unknown): string;
  pick(obj: Record<string, any> | null | undefined, ...keys: string[]): any;
}
