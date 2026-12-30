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
  isScriptLoaded(src: string): boolean;
  markScriptLoaded(src: string): void;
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
  /** Cheap identity for the loaded file, used to skip a redundant reload. */
  fingerprint?: string;
  /** Which adapter read it, and which storage key it came from. */
  adapter?: string;
  cached?: boolean;
  at?: number;
  library?: LibraryEntry;
  parts?: LibraryPartSummary[];
  /** Reddit's own load state, so Settings can explain a broken r-posts.json. */
  reddit?: RedditStatus;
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
  /** The hint's own placeholders (e.g. a month name); hintParams ?? params. */
  hintParams?: Record<string, string | number>;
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

/* --- app.ports ---------------------------------------------------------------- */

/** The storage port. Bound to infra.storage.auto (localStorage / IndexedDB / memory). */
interface StoragePort {
  kind: string;
  get(key: string): Promise<any>;
  set(key: string, value: any): Promise<unknown>;
  remove(key: string): Promise<unknown>;
  keys?(): Promise<string[]>;
  /** Drop everything this tier holds (the PIN gate erases local data with it). */
  clear(): Promise<unknown>;
  /** Bytes in use and the quota, as the storage tiers report it. */
  estimate(): Promise<{ used: number; quota: number } | null>;
}

/* --- app.prefs ----------------------------------------------------------------- */

interface Prefs {
  language: "auto" | "en";
  density: "compact" | "cozy" | "comfortable";
  accentColor: "red" | "blue" | "violet" | "green" | "orange";
  tileShape: "natural" | "portrait" | "square";
  tileInfo: "hover" | "always" | "never";
  hoverPreview: boolean;
  reduceMotion: "system" | "on" | "off";
  leanEffects: boolean;
  landing: "discover" | "library" | "watch";
  autoplay: boolean;
  startMuted: boolean;
  loopShorts: boolean;
  autoAdvance: boolean;
  imageSeconds: number;
  fit: "auto" | "contain" | "cover";
  rememberProgress: boolean;
  preload: boolean;
  preloadDepth: "near" | "deep";
  offlineCache: boolean;
  speed: number;
  shortMaxSeconds: number;
  tileOpens: "auto";
  shuffleMode: "fresh" | "balanced" | "discovery";
  shuffleLearn: boolean;
  shuffleFreshDeck: boolean;
  wheelStep: boolean;
  blur: boolean;
  seenDim: boolean;
  discreet: boolean;
  hideSensitive: boolean;
  lockMinutes: number;
  showX: boolean;
  showReddit: boolean;
  redditImagesOnly: boolean;
  dataPriority: "file";
  keepTextOnly: boolean;
  hideUnreachable: boolean;
  localMediaDir: string;
}

interface PrefsModule {
  DEFAULTS: Readonly<Prefs>;
  load(): Promise<Prefs>;
  get<K extends keyof Prefs>(key: K): Prefs[K];
  get(): Prefs;
  set(patch: Partial<Prefs>): Prefs;
  reset(): void;
  onChange(fn: (payload: { prefs: Prefs; patch: Partial<Prefs>; initial?: boolean; reset?: boolean }) => void): () => void;
  isLoaded(): boolean;
  KEY: string;
}

/* --- core.events (the type surface moved here so .ts modules can reference it) --- */

/** The bus as modules receive it. `on` is generic over the event name so the handler's
    payload comes from EventPayloads (types/domain.d.ts), not from `any`. */
interface EventBus {
  on<K extends keyof EventPayloads>(name: K, fn: (payload: EventPayloads[K]) => void): () => void;
  on(name: string, fn: (payload: any) => void): () => void;
  off(name: string, fn: (payload: any) => void): void;
  once<K extends keyof EventPayloads>(name: K, fn: (payload: EventPayloads[K]) => void): () => void;
  once(name: string, fn: (payload: any) => void): () => void;
  /** Returns how many handlers ran — used by tests and the diagnostics tap. */
  emit<K extends keyof EventPayloads>(name: K, payload: EventPayloads[K]): number;
  emit(name: string, payload?: any): number;
  /** Observe every emit (diagnostics). Returns an unsubscribe. */
  tap(fn: (name: string, payload: any) => void): () => boolean;
}

interface EventsBusModule {
  createBus(): EventBus & { _handlers: Map<string, Set<(payload: any) => void>> };
  bus: EventBus & { _handlers: Map<string, Set<(payload: any) => void>> };
}

/* --- app.ports.router ---------------------------------------------------------- */

interface RouterPort {
  /** Current raw location (hash path + query). */
  current(): string;
  navigate(path: string, opts?: { replace?: boolean }): void;
  back(): void;
  /** +1 forward, -1 when the last move was a Back. */
  readonly direction: number;
  onChange(fn: (raw: string) => void): () => void;
}

/* --- app.nav ------------------------------------------------------------------- */

interface Route {
  name: string;
  params: Record<string, string>;
  query: Record<string, string>;
  path: string;
  /** The raw location this was parsed from, query string included. */
  raw: string;
}

interface CompiledRoute {
  name: string;
  pattern: string;
  keys: string[];
  regex: RegExp;
}

interface NavModule {
  register(name: string, pattern: string): void;
  start(defaultName?: string): Route | null;
  go(name: string, params?: Record<string, string | number | undefined>, query?: Record<string, unknown>, opts?: { replace?: boolean }): void;
  goPath(path: string, opts?: { replace?: boolean }): void;
  setQuery(query: Record<string, unknown>, opts?: { replace?: boolean }): void;
  back(fallbackName?: string): void;
  build(name: string, params?: Record<string, string | number | undefined>, query?: Record<string, unknown>): string;
  parse(raw: string): Route;
  direction(): 1 | -1;
  readonly current: Route | null;
  routes(): CompiledRoute[];
}

/* --- app.activity -------------------------------------------------------------- */

interface ActivityModule {
  load(): Promise<ActivityData>;
  KEY: string;
  isSeen(id: string): boolean;
  markSeen(id: string, on?: boolean): void;
  noteOpen(post: Post): void;
  creatorAffinity(): Map<string, number>;
  recentOpens(n?: number): string[];
  isStarred(id: string): boolean;
  toggleStar(id: string, on?: boolean): boolean;
  starredAt(id: string): number;
  isHidden(id: string): boolean;
  toggleHidden(id: string, on?: boolean): boolean;
  isUnavailable(id: string): boolean;
  markUnavailable(ids: string[], on?: boolean): void;
  unavailableIds(): string[];
  clearUnavailable(): void;
  saveProgress(mediaId: string, t: number, d: number): void;
  progressEntry(mediaId: string): ProgressEntry | null;
  clearProgress(mediaId: string): void;
  progressOf(post: Post): number;
  progressAt(post: Post): number;
  noteDwell(id: string, ms: number, opts?: { ratio?: number; creator?: string }): void;
  dwellOf(id: string): DwellEntry | null;
  dwellStats(id: string): { mean: number; visits: number; skips: number; skipRate: number; at: number } | null;
  attentionOf(id: string, target?: number): number;
  /** Signed, time-decayed creator pull (roughly −3…+15); the engine maps it to a multiplier. */
  creatorSignalOf(user: string, now?: number): number;
  creatorSignals(limit?: number): Array<{ user: string; score: number; opens: number } & Partial<DwellEntry>>;
  history(n?: number): HistoryEntry[];
  recentWatches(n?: number): HistoryEntry[];
  historyOf(id: string): HistoryEntry[];
  clearHistory(): HistoryEntry[] | null;
  restoreHistory(list: HistoryEntry[]): boolean;
  HISTORY_MAX: number;
  rememberDeck(seed: number, ids: string[], opts?: { reached?: number }): void;
  noteDeckProgress(index: number): void;
  lastDeck(): DeckRecord | null;
  clearDeck(): void;
  clearSignals(): void;
  quality(): QualityStats;
  learnedCount(): number;
  collections(): Collection[];
  collection(id: string): Collection | null;
  createCollection(name: string): Collection;
  renameCollection(id: string, name: string): void;
  deleteCollection(id: string): void;
  addToCollection(id: string, postIds: string | string[]): boolean;
  removeFromCollection(id: string, postIds: string | string[]): void;
  inCollection(id: string, postId: string): boolean;
  collectionsOf(postId: string): Collection[];
  views(): SavedView[];
  saveView(name: string, spec: QuerySpec): void;
  deleteView(name: string): void;
  bulk(fn: () => void): void;
  counts(): { seen: number; starred: number; hidden: number; progress: number; collections: number; watched: number; opened: number };
  exportState(): ActivityData & { version: number; exportedAt: string };
  importState(obj: Partial<ActivityData> & Record<string, unknown>, opts?: { merge?: boolean }): void;
  resetAll(): Promise<void>;
  flush(): Promise<unknown>;
}

/* --- app.unreachable ----------------------------------------------------------- */

interface UnreachableRunOptions { posts?: Post[] }

interface UnreachableRunResult { unreachable: number; cancelled?: boolean; [extra: string]: unknown }

/** app.unreachable — the media-availability ledger and the scan that fills it. */
interface UnreachableModule {
  load(): Promise<void>;
  isExcluded(id: string): boolean;
  excluder(): (p: Post) => boolean;
  unreachableIds(): string[];
  counts(posts?: Post[]): UnreachableCounts;
  run(opts?: UnreachableRunOptions): Promise<UnreachableRunResult>;
  cancel(): void;
  isRunning(): boolean;
  setFilter(on: boolean): void;
  forget(id: string): void;
  clear(): void;
  state(): { reachable?: Record<string, boolean | null>; filter?: boolean; [extra: string]: unknown };
  on(fn: () => void): () => void;
  readonly lastScan: number;
  readonly loaded: boolean;
}

/* --- app.catalog --------------------------------------------------------------- */

interface Creator {
  username: string;
  name: string;
  avatar: string;
  id: string;
  platform: Platform;
  count: number;
  videos: number;
  photos: number;
  lastSavedAt: number;
  likes: number;
  ids: string[];
}

interface CatalogState {
  all: Post[];
  posts: Post[];
  byId: Map<string, Post>;
  mediaById: Map<string, Media>;
  creators: Map<string, Creator>;
  months: MonthCount[];
  savedMonths: MonthCount[];
  hashtags: Map<string, number>;
  dupOf: Map<string, string[]>;
  dupGroups: string[][];
  source: DatasetSource;
  ready: boolean;
}

/** The context the catalog hands core.query: user state resolved through app.activity. */
interface CatalogContext extends SmartContext {
  duration(post: Post): number;
  creatorAffinity(): Map<string, number>;
  collections(): Collection[];
  hashtags(n: number): Array<[string, number]>;
  months(): MonthCount[];
  savedMonths(): MonthCount[];
  recentlyOpened(n?: number): Post[];
  related(id: string, n?: number): Post[];
}

interface CatalogStats {
  posts: number;
  withMedia: number;
  textOnly: number;
  videos: number;
  photos: number;
  gifs: number;
  carousels: number;
  shorts: number;
  longs: number;
  seconds: number;
  likes: number;
  creators: number;
  seen: number;
  starred: number;
  hidden: number;
  progress: number;
  collections: number;
}

interface CatalogModule {
  load(input: Post[], source: DatasetSource): Promise<DatasetSource | null>;
  query(spec: QuerySpec, ctx?: CatalogContext): QueryResult;
  facets(): FacetCounts;
  describe(spec: QuerySpec): string;
  post(id: string): Post | null;
  media(id: string): Media | null;
  postsByIds(ids: string[]): Post[];
  creator(username: string): Creator | null;
  creators(sort?: "count" | "recent" | "name"): Creator[];
  topHashtags(n?: number): Array<[string, number]>;
  buildRails(opts?: { now?: number; seed?: number; limit?: number; count?: number }): Rail[];
  spotlight(opts?: { seed?: number }): Post | null;
  stats(): CatalogStats;
  related(postId: string, limit?: number): Post[];
  ctx: CatalogContext;
  withSessionSeen(ids: string[] | null): CatalogContext;
  duplicatesOf(id: string): string[];
  shuffle(posts: Post[], opts?: { seed?: number; limit?: number }): Post[];
  resumeSeed(seed: number): number;
  countByPlatform(): { x: number; reddit: number };
  readonly dupGroups: string[][];
  readonly posts: Post[];
  readonly all: Post[];
  readonly months: MonthCount[];
  readonly savedMonths: MonthCount[];
  readonly source: DatasetSource;
  readonly ready: boolean;
  readonly size: number;
}

/* --- app.feedContext ------------------------------------------------------------ */

interface FeedContext {
  /** Post ids in play order. */
  ids: string[];
  /** Current position in `ids`. */
  index: number;
  label: string;
  spec: QuerySpec | null;
  origin: string;
  at: number;
}

/* --- app.shuffle ---------------------------------------------------------------- */

interface ShuffleRow {
  rank: number;
  id: string;
  post: Post;
  creator: string;
  kind: PostKind;
  weight: number;
  /** The deck's lead slot: first pick, weighted hardest. */
  lead: boolean;
  notes: string[];
  broke: string[];
}

interface ShuffleDeck {
  seed: number;
  total: number;
  items: Post[];
  rows: ShuffleRow[];
  explain: Map<string, unknown> | null;
}

interface ShuffleModule {
  explain(opts?: { limit?: number; spec?: QuerySpec; seed?: number; remember?: boolean }): ShuffleDeck;
  describeRow(row: ShuffleRow): string;
  newSeed(): number;
}

/* --- app.media ------------------------------------------------------------------ */

/** Anything fit can measure: a Media, or the stub the cell rebuilds from the stream. */
interface MediaShape { width?: number; height?: number; aspect?: number }

interface FitModule {
  MODES: readonly string[];
  /** What the Fit button cycles through (not the same order as MODES). */
  ORDER: readonly string[];
  normalize(mode?: string): string;
  cycle(mode?: string): string;
  /** Short human name for the mode, shown in the Fit button's flash. */
  label(mode?: string): string;
  aspectOf(m?: { width?: number; height?: number; aspect?: number } | null): number;
  /** Whether the item says how big it is. Unmeasured media is never cropped blind. */
  knownShape(m?: { width?: number; height?: number; aspect?: number } | null): boolean;
  /** The object-fit to draw with, for this mode and this shape. */
  /** Second argument: a media shape or a bare aspect ratio. */
  resolve(mode?: string, mediaOrAspect?: { width?: number; height?: number; aspect?: number } | number | null): string;
}

interface MediaResolverPort {
  thumb(media: Media, size: "small" | "medium" | "large", opts?: { localDir?: string }): string;
  poster(media: Media, size: "small" | "medium" | "large", opts?: { localDir?: string }): string;
  full(media: Media, opts?: { localDir?: string }): string;
  original(media: Media): string;
  avatar(url: string, px?: number): string;
  download(media: Media): string;
  sources(media: Media, opts?: { localDir?: string }): MediaVariant[];
  /** Only for Reddit: the playable file is silent and the sound rides a separate track. */
  audio?(media: Media, opts?: { localDir?: string }): MediaVariant[];
  /** The HLS playlist URL, when the item has one. */
  hls(media: Media): string;
  canHls(): boolean;
  /** Rewrite a pbs.twimg.com URL to a named size. */
  sized(url: string | undefined, size: string): string;
}

interface PlatformPort {
  copy(text: string): Promise<boolean>;
  share(data: Record<string, unknown>): Promise<boolean>;
  download(urlOrBlob: string | Blob, filename?: string): Promise<boolean>;
  openExternal(url: string): void;
  isTouch(): boolean;
  isMobileView(): boolean;
  /** Ask for fullscreen (and a landscape lock) over this element, on phones. */
  landscapeFullscreen(el: HTMLElement | null | undefined, video?: HTMLVideoElement | null): Promise<boolean | void>;
  canHover(): boolean;
  canShare(): boolean;
  reducedMotion(): boolean;
  prefersDark(): boolean;
  dpr(): number;
  vibrate(pattern: number | number[]): boolean;
  sha256(text: string): Promise<string>;
  randomId(bytes?: number): string;
  /** No argument: reports whether the page itself is a file:// copy. */
  isFile(): boolean;
}

interface MediaModule {
  thumb(media: Media, widthPx?: number): string;
  poster(media: Media, widthPx?: number): string;
  full(media: Media): string;
  /** Only the author avatar URL is read, so a stub post is fine. */
  avatar(post: { author: { avatar: string } }, px?: number): string;
  downloadUrl(media: Media): string;
  lazy(img: HTMLImageElement, src: string): HTMLImageElement;
  unlazy(img: Element): void;
  open(media: Media): void;
  sizeFor(widthPx: number): "small" | "medium" | "large";
  /** Responsive still: src/srcset/sizes for a slot cssWidth px wide (Edition 06). */
  still(media: Media, cssWidth?: number, poster?: boolean): { src: string; srcset: string; sizes: string };
}

/* --- app.migrations ------------------------------------------------------------- */

interface Migration {
  name: string;
  from: number;
  to: number;
  up(storage: StoragePort): Promise<void>;
}

interface MigrationsModule {
  register(m: Migration): Migration;
  run(): Promise<{ applied: string[]; state: Record<string, number> }>;
  versionOf(name: string): Promise<number>;
  list(): Migration[];
  KEY: string;
}

/* --- app.lazyIntent ------------------------------------------------------------- */

interface LazyIntentModule {
  open(id: string, eventName: EventName, payload?: Record<string, unknown>): Promise<boolean>;
  readonly loading: boolean;
}

/* --- app.startupIntent ---------------------------------------------------------- */

interface StartupIntent {
  /** A route path from the allow-list, or null. */
  path: string | null;
  shuffle: boolean;
}

interface StartupIntentModule {
  parse(search?: string): StartupIntent;
  present(search?: string): boolean;
  VIEWS: Record<string, string>;
  ALLOWED_VIEWS: string[];
}

/* --- app.features --------------------------------------------------------------- */

/** One palette row a feature contributes (see features.palette). */
interface FeatureCommand {
  id: string;
  title: string;
  hint?: string;
  icon?: string;
  keys?: string;
  run(): void;
}

interface FeatureManifest {
  id: string;
  title?: string;
  icon?: string;
  route?: string;
  nav?: boolean;
  order?: number;
  lazy?: boolean;
  scripts?: string[];
  styles?: string[];
  mount?(outlet: HTMLElement, route: Route): void;
  unmount?(): void;
  update?(route: Route): void;
  commands?(): FeatureCommand[];
  shortcuts?: Record<string, () => void>;
  init?(): void;
  [extra: string]: any;
}

/** A manifest after register(): nav/order/icon/title are always filled in. */
interface RegisteredFeature extends FeatureManifest {
  nav: boolean;
  order: number;
  icon: string;
  title: string;
}

interface FeaturesModule {
  register(manifest: FeatureManifest): RegisteredFeature;
  registerAll(): RegisteredFeature[];
  get(id: string): RegisteredFeature | undefined;
  all(): RegisteredFeature[];
  navItems(): RegisteredFeature[];
  commands(): FeatureCommand[];
  load(id: string): Promise<RegisteredFeature>;
  loadAll(): Promise<Array<RegisteredFeature | null>>;
}

/* --- app.feedContext module surface --- */

interface FeedContextModule {
  set(ids: string[], index?: number, meta?: { label?: string; spec?: QuerySpec | null; origin?: string }): FeedContext;
  get(): FeedContext | null;
  setIndex(i: number): void;
  clear(): void;
}

/* --- app.lock ------------------------------------------------------------------- */

/** Only a salted SHA-256 of the PIN is stored: there is nothing to recover. */
interface LockRecord {
  salt: string;
  hash: string;
  hint: string;
  createdAt: number;
}

interface LockModule {
  load(): Promise<boolean>;
  isEnabled(): boolean;
  isLocked(): boolean;
  enable(pin: string, hint?: string): Promise<boolean>;
  disable(pin: string): Promise<boolean>;
  verify(pin: string): Promise<boolean>;
  unlock(pin: string): Promise<boolean>;
  lock(): void;
  forceReset(): Promise<void>;
  watch(doc?: Document): void;
  hint(): string;
}

/* --- app.actions ---------------------------------------------------------------- */

interface ActionsModule {
  star(post: Post): boolean;
  hide(post: Post): boolean;
  openOnX(post: Post): void;
  openLabel(post: Post): string;
  copyLink(post: Post): Promise<void>;
  copyText(post: Post): Promise<void>;
  canShare(): boolean;
  share(post: Post): Promise<boolean>;
  download(post: Post, index?: number): void;
  watch(ids: string[], index?: number, meta?: { label?: string; spec?: QuerySpec | null; origin?: string }): void;
  view(ids: string[], index?: number, meta?: { label?: string; spec?: QuerySpec | null; origin?: string }): void;
  open(ids: string[] | string, index?: number, meta?: { label?: string; spec?: QuerySpec | null; origin?: string }, prefOpens?: "auto" | "watch" | "viewer"): void;
  goCreator(username: string): void;
  goTag(tag: string): void;
  goCollection(id: string): void;
  goLibrary(query?: Record<string, string>): void;
  addToCollection(postIds: string | string[]): void;
  shufflePlay(limit?: number, spec?: QuerySpec): void;
  toast(message: string, kind?: "info" | "success" | "error", extra?: { icon?: string; timeout?: number; action?: { label: string; run(): void } }): void;
}

/* --- app.diagnostics ------------------------------------------------------------ */

/** The browser's own view of the same boot; null where the API does not exist. */
interface NavigationTiming {
  fetchMs: number | null;
  scriptEvalMs: number | null;
  domContentLoadedMs: number | null;
  firstPaintMs: number | null;
  firstContentfulPaintMs: number | null;
  transferKB: number | null;
}

interface BootBudget {
  budgetMs: number;
  /** False when the boot stopped before the last step: a shorter, faster-looking number. */
  complete: boolean;
  totalMs: number;
  phases: Array<{ from: string; to: string; ms: number }>;
  slowest: { from: string; to: string; ms: number } | null;
  withinBudget: boolean | null;
  overByMs: number;
  /** Script fetch, reported beside the app cost rather than folded into it. */
  networkMs: number | null;
  appMs: number;
  toFirstScreenMs: number;
  steps: Array<{ name: string; at: number }>;
}

interface DiagnosticsSnapshot {
  when: string;
  env: DiagnosticsEnv;
  marks: Array<{ name: string; at: number }>;
  timings: Array<{ name: string; durationMs: number }>;
  events: Array<{ at: number; name: string; info: string }>;
  storageEstimate: { used: number; quota: number } | null;
  [extra: string]: unknown;
}

interface DiagnosticsEnv {
  version: string;
  protocol: string;
  storage: string;
  touch: boolean;
  dpr: number;
  reducedMotion: boolean;
  viewport: string;
  ua: string;
  memory: string;
  hls: boolean;
  h264: string;
}

interface DiagnosticsModule {
  mark(name: string): void;
  markAt(at: number, name: string): void;
  marks(): Array<{ name: string; at: number }>;
  log(): Array<{ at: number; name: string; info: string }>;
  env(): DiagnosticsEnv;
  snapshot(extra?: Record<string, unknown>): Promise<DiagnosticsSnapshot>;
  timingSummary(): Array<{ name: string; durationMs: number }>;
  bootBudget(opts?: { budgetMs?: number; navigation?: NavigationTiming | null }): BootBudget;
  navigationTiming(): NavigationTiming | null;
  bootReport(opts?: { budgetMs?: number }): { budget: BootBudget; navigation: NavigationTiming | null; env: DiagnosticsEnv };
}

/* --- site.config.js ------------------------------------------------------------- */

interface SiteConfig {
  closed?: boolean;
  closedNotice?: string;
  salt?: string;
  hash?: string;
  password?: string;
  hint?: string;
  title?: string;
  availability?: AvailabilityConfigRaw;
}

/** Where the clock stands: open, and until when. `always` = no schedule configured. */
interface SiteStatus {
  open: boolean;
  working: boolean;
  window: unknown;
  until: Date | null;
  remaining: number;
  daysAhead: number;
  always?: boolean;
  forced?: boolean;
}

interface SiteCheck {
  ok: boolean;
  reason: null | "wrong" | "closed";
  status: SiteStatus | null;
  /** Consecutive right passcodes entered while closed; 1 on the first. Only present on
      the "right passcode, wrong time" verdict — an accepted passcode carries neither. */
  streak?: number;
  tries?: number;
  forced?: boolean;
}

interface SiteModule {
  config(): SiteConfig;
  isClosed(): boolean;
  closedNotice(): string;
  isEnabled(): boolean;
  applies(): boolean;
  isLocalFile(): boolean;
  hint(): string;
  title(): string;
  salt(): string;
  digest(password: string): Promise<string>;
  expected(): Promise<string>;
  check(password: string, now?: Date): Promise<SiteCheck>;
  verify(password: string, now?: Date): Promise<boolean>;
  schedule(): AvailabilityConfig;
  scheduled(): boolean;
  seed(): string;
  graceMinutes(): number;
  status(now?: Date): SiteStatus;
  phase(s?: SiteStatus | null): AvailabilityPhase;
  forceTries(): number;
  forceMinutes(): number;
  forced(now?: Date): SiteStatus | null;
  streak(): number;
}

/* --- core.unreachable.policy / core.unreachable.scan ---------------------------- */

/** id → true (proof it loads) | false (proof it does not) | null (a timeout, no evidence). */
type ReachableMap = Record<string, boolean | null>;

interface UnreachableFilterState {
  filterOn: boolean;
  /** null until the stored verdicts have loaded: the filter cannot be applied before that. */
  reachable: ReachableMap | null;
}

interface UnreachableCounts {
  total: number;
  unreachable: number;
  timeouts: number;
  lastScan: number;
  scanned: number;
}

interface ScanOutcome { id: string; reachable: boolean | null; reason?: string; at?: number; error?: string }

interface ScanReport {
  checked: number;
  cancelled: boolean;
  results: ScanOutcome[];
  total: number;
  unreachable: number;
  timeouts: number;
  lastScan: number;
  scanned: number;
}

interface UnreachablePolicyModule {
  severity(reason: string): number;
  scannable(posts: Post[], hasMedia?: (p: Post) => boolean): Post[];
  summarise(results: Array<{ id: string; reason: string; at?: number }>): Array<{ id: string; reason: string; at: number }>;
  isExcluded(state: UnreachableFilterState | null, id: string): boolean;
  excluder(state: UnreachableFilterState | null): (p: Post) => boolean;
  headline(s: { total: number; unreachable: number; lastScan: number }): string;
}

/** true = loads, false = gone, null = no answer (a timeout is not a finding). */
type ProbeResult = boolean | null;

interface ProbeDeps {
  image?: (url: string, timeout?: number) => Promise<ProbeResult>;
  video?: (url: string, timeout?: number) => Promise<ProbeResult>;
  timeout?: number;
}

interface ScanRun { checked: number; results: ScanOutcome[]; cancelled: boolean }

interface UnreachableScanModule {
  /** Raw probe run. app.unreachable folds these into a ScanReport. */
  scan(list: Post[], opts: { concurrency?: number; signal?: { cancelled: boolean }; onProgress?: (done: number, total: number, dead: number) => void; deps?: ProbeDeps }): Promise<ScanRun>;
  probeImage(url: string, timeout?: number): Promise<ProbeResult>;
  probeVideo(url: string, timeout?: number): Promise<ProbeResult>;
  probePost(post: Post, deps?: ProbeDeps): Promise<ScanOutcome>;
  /** The file a probe should ask for: the first non-playlist source. */
  sourceUrl(media: Media): string;
  TIMEOUT: number;
}

/** The app.unreachable surface (declared earlier as a stub; completed here). */
interface UnreachableAppModule {
  load(): Promise<{ reachable: ReachableMap; lastScan: number }>;
  isExcluded(id: string): boolean;
  excluder(): (p: Post) => boolean;
  unreachableIds(): string[];
  counts(posts?: Post[]): UnreachableCounts;
  run(opts?: { posts?: Post[]; onProgress?: (done: number, total: number, dead: number) => void }): Promise<ScanReport>;
  cancel(): void;
  isRunning(): boolean;
  setFilter(on: boolean): void;
  forget(id: string): void;
  clear(): void;
  state(): UnreachableFilterState;
  on(): boolean;
  readonly lastScan: number;
  readonly loaded: boolean;
}

/* --- app.playback --------------------------------------------------------------- */

interface PlayerAttachment {
  /** Resolves to false when no source in the ladder can play. */
  ready: Promise<boolean> | null;
  media?: Media;
  sources?: MediaVariant[];
  idx?: number;
  hls?: unknown;
  hlsUrl?: string;
  [extra: string]: any;
}

interface PlayerEnginePort {
  attach(video: HTMLVideoElement, media: Media, opts?: { localDir?: string }): PlayerAttachment;
  detach(video: HTMLVideoElement): void;
  /** The live attachment for a pooled element, or null. Never clears src. */
  reuse(video: HTMLVideoElement): PlayerAttachment | null;
  currentSource(video: HTMLVideoElement): MediaVariant | null;
  canHls(): boolean;
}

interface MediaPrefetchPort {
  warm(video: HTMLVideoElement, url: string, opts?: Record<string, unknown>): unknown;
  warmAhead(video: HTMLVideoElement, url: string, opts?: { duration?: number; bitrate?: number }): unknown;
  [extra: string]: any;
}

interface PlaybackWireOptions {
  post?: Post;
  loop?: boolean;
  onEnded?(handle: PlaybackHandle): void;
  onProgress?(currentTime: number, duration: number): void;
  resume?: boolean;
  preload?: "none" | "metadata" | "auto";
  posterSize?: "small" | "medium" | "large";
}

interface PlaybackState {
  muted: boolean;
  speed: number;
  active: PlaybackHandle | null;
  /** Once the user has ever unmuted, an autoplay retry must not force mute again. */
  userUnmuted: boolean;
}

/** The lifecycle of one <video>: attach, play, pool, destroy. */
interface PlaybackHandle {
  video: HTMLVideoElement;
  media: Media;
  post: Post | null;
  readonly isActive: boolean;
  /** Attach through the PlayerEngine port. Idempotent: the decoder survives a repeat. */
  attach(): PlayerAttachment | null;
  play(): Promise<unknown>;
  pause(): void;
  toggle(): Promise<unknown> | void;
  seek(sec: number): void;
  seekBy(delta: number): void;
  activate(): Promise<unknown>;
  deactivate(): void;
  /** Fully release: unbinds the element and detaches the source. */
  destroy(): void;
  /** Release the handle but keep the element and its decoder warm (ui.videoPool). */
  poolDetach(): void;
  syncAudioTrack?(): void;
}

interface PlaybackModule {
  wire(video: HTMLVideoElement, media: Media, opts?: PlaybackWireOptions): PlaybackHandle;
  pauseAll(): void;
  resumeActive(): void;
  setMuted(on: boolean): void;
  toggleMuted(): void;
  setSpeed(s: number): void;
  readonly muted: boolean;
  readonly speed: number;
  readonly active: PlaybackHandle | null;
  MIN_PROGRESS_SECONDS: number;
}

/* --- app.ports.dataSources ------------------------------------------------------- */

/** Where a library comes from: the bundled files, a picked file, pasted text, a URL. */
interface DataSource {
  id: string;
  label: string;
  kind: "auto" | "file" | "text" | "url" | "reddit";
  available(): boolean;
  /** `parts` = one library spread over several files; the importer merges them by post id. */
  load(arg?: unknown): Promise<DataSourceResult | null>;
}

interface DataSourcePart { json?: unknown; text?: string; label?: string }

interface DataSourceResult {
  json?: unknown;
  text?: string;
  label: string;
  parts?: DataSourcePart[];
}

interface DataSourcesPort {
  get(kind: string): DataSource | null | undefined;
  all(): DataSource[];
  clearGlobals?(): void;
  setRevalidate?(on: boolean): void;
  /** Loads alternate export adapters on demand after the common formats fail detection. */
  ensureAdapters?(): Promise<void>;
  deletionState(): Promise<{ enabled: boolean; deletedIds: string[] } | null>;
  deletePost(id: string, password: string): Promise<{ deleted: boolean; id: string; deletedIds: string[] }>;
}

/* --- app.importer ---------------------------------------------------------------- */

type RedditState = "unavailable" | "missing" | "ready" | "error";

interface RedditStatus {
  id: "reddit";
  label: string;
  count: number;
  state: RedditState;
  fingerprint?: string;
  cached?: boolean;
  error?: string;
}

interface LibraryPartSummary { label: string; count: number; adapter?: string; error?: string }

/** One entry in the libraries index (xreels.datasets.v1). `auto` is implicit, never stored. */
interface LibraryEntry {
  id: string;
  label: string;
  key?: string;
  count?: number;
  adapter?: string;
  fingerprint?: string;
  at?: number;
  builtin?: boolean;
  parts?: LibraryPartSummary[];
  /** Reddit's own load state, so Settings can explain a broken r-posts.json. */
  reddit?: RedditStatus;
}

interface LibrariesIndex {
  active: string;
  items: LibraryEntry[];
}

/** A library read from disk or from its cache, before it reaches the catalog. */
interface LoadedLibrary {
  posts: Post[];
  source: DatasetSource;
}

interface NormalizeOutcome {
  json: unknown;
  result: { posts: Post[]; adapter: string; label?: string; dropped: number; textOnly: number };
  detected: { adapter: Adapter; score: number } | null;
}

interface CatalogDiff {
  added: number;
  missing: number;
  changed: number;
  same: number;
  addedIds: string[];
  missingIds: string[];
  changedIds: string[];
  /** True when nothing is loaded yet, so every post is "added". */
  empty: boolean;
}

interface ImportAnalysis {
  posts: Post[];
  adapter: string;
  dropped: number;
  textOnly: number;
  label: string;
  fingerprint: string;
  withMedia: number;
  videos: number;
  creators: number;
  diff: CatalogDiff;
  detected?: unknown;
}

interface CommitOptions {
  mode?: "replace" | "merge" | "new";
  merge?: boolean;
  name?: string;
}

interface ImporterModule {
  boot(): Promise<DatasetSource | null>;
  analyze(input: unknown, opts?: { label?: string }): Promise<ImportAnalysis>;
  commit(an: ImportAnalysis, opts?: CommitOptions): Promise<DatasetSource | null>;
  importFile(file: File): Promise<ImportAnalysis>;
  importText(text: string, label?: string): Promise<ImportAnalysis>;
  importUrl(url: string): Promise<ImportAnalysis>;
  diffAgainstCatalog(posts: Post[]): CatalogDiff;
  libraries(): Promise<LibraryEntry[]>;
  activeId(): Promise<string>;
  switchTo(id: string): Promise<DatasetSource | null>;
  renameLibrary(id: string, name: string): Promise<void>;
  removeLibrary(id: string): Promise<DatasetSource | null | void>;
  forgetImported(): Promise<DatasetSource | null | void>;
  clearCache(): Promise<void>;
  reload(): Promise<DatasetSource | null>;
  deletionReady(): Promise<void>;
  deletePost(id: string, password: string): Promise<void>;
  exportPosts(posts: Post[], opts?: { asScript?: boolean }): string;
  fingerprintOf(json: unknown): string;
  mergeParts(lists: Post[][]): Post[];
  KEY_AUTO: string;
  KEY_INDEX: string;
  KEY_REDDIT: string;
  keyFor(id: string): string;
  libraryPosts(): Post[];
  redditStatus(): RedditStatus;
}

/* --- app.ports ------------------------------------------------------------------- */

interface PortsModule {
  SHAPES: Record<string, string[]>;
  /** Fail fast at boot when a bound implementation misses a method. */
  assertPort<T>(name: string, impl: T): T;
}

/* --- infrastructure.storage tiers ----------------------------------------------- */

/** The in-memory tier and the localStorage tier both answer this. */
interface TierPort {
  readonly kind: string;
  available?(): boolean;
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<boolean>;
  keys?(): Promise<string[]>;
  clear?(): Promise<boolean>;
  estimate(): Promise<{ used: number; quota: number } | null>;
}

interface MemoryStoragePort extends TierPort {
  keyOf?: never;
}

interface LocalStoragePort extends TierPort {
  available(): boolean;
}

interface IdbStoragePort extends TierPort {
  /** Resolves true when a write/read/delete round-trip works. */
  probe(): Promise<boolean>;
}

/** What app.ports.storage is bound to (infra.storage.auto). */
interface AutoStoragePort extends TierPort {
  kind: string;
  ready: Promise<TierPort>;
}

/* --- platform extras ------------------------------------------------------------ */

/** Chromium's beforeinstallprompt: a single-use prompt the caller decides to replay. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallModule {
  start(): void;
  prompt(): Promise<string | null>;
  dismiss(): void;
  markInstalled(): void;
  readonly available: boolean;
  readonly dismissed: boolean;
  readonly installed: boolean;
  readonly shouldOffer: boolean;
}

interface BadgeModule {
  set(count: number): Promise<boolean>;
  /** A boolean, not a function: the getter has always shadowed the method. */
  readonly supported: boolean;
}

interface SwUpdateModule {
  watch(): boolean;
  check(url?: string): Promise<boolean>;
  readonly reloaded: boolean;
}

/* --- infra.media.offline -------------------------------------------------------- */

interface OfflineState {
  registered: boolean;
  controlled: boolean;
  /** The in-flight registration promise; omitted from the public `state` getter. */
  ready: Promise<OfflineState> | null;
}

interface OfflineConfig {
  shell: string[];
  shellCache: string;
  mediaCache: string;
  version: string;
}

interface OfflineUsage {
  bytes?: number;
  entries?: number;
  ok?: boolean;
}

interface OfflineCachePort {
  start(opts?: { enabled?: boolean }): Promise<OfflineState>;
  warmShell(): Promise<boolean>;
  usage(): Promise<OfflineUsage | null>;
  clearMedia(): Promise<boolean>;
  config(): OfflineConfig;
  readonly supported: boolean;
  readonly state: Omit<OfflineState, "ready"> & { ready: undefined };
}

/* --- infra.media.player --------------------------------------------------------- */

interface HlsErrorData { fatal: boolean; type: string; details?: string; [extra: string]: unknown }

interface HlsApi {
  new (config?: Record<string, unknown>): HlsInstance;
  isSupported?(): boolean;
  Events: { ERROR: string };
  ErrorTypes: { NETWORK_ERROR: string; MEDIA_ERROR: string; [extra: string]: string };
}

interface HlsInstance {
  loadSource(url: string): void;
  attachMedia(video: HTMLVideoElement): void;
  on(event: string, fn: (event: unknown, data: HlsErrorData) => void): void;
  recoverMediaError(): void;
  destroy(): void;
}

/** The per-element failure ladder: which source is playing, and what was tried. */
interface PlayerRecord extends PlayerAttachment {
  sources: MediaVariant[];
  idx: number;
  hls: HlsInstance | null;
  hlsUrl: string;
  hlsFirst: boolean;
  triedHls: boolean;
  hlsRetries?: number;
  awaitingHls?: boolean;
  /** The user asked for playback; a src swap must re-issue it once the next source has data. */
  wantsPlay?: boolean;
  onError?: () => void;
  onPlay?: () => void;
  onResumeReady?: () => void;
  onPlaying?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
}

/* --- infra.media.prefetch ------------------------------------------------------- */

interface PrefetchEntry {
  blob: Blob;
  url: string;
  size: number;
  type: string;
  at: number;
}

interface PrefetchOptions {
  type?: string;
  /** bitrate × duration, when both are known: lets an oversized clip be refused up front. */
  expectedBytes?: number;
}

interface PrefetchJob {
  url: string;
  opts: PrefetchOptions;
  resolve(value: string | null): void;
  promise: Promise<string | null>;
  controller: AbortController;
  started: boolean;
}

interface PrefetchStats {
  entries: number;
  bytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
  warmed: number;
  warmedBytes: number;
  pending: number;
  queued: number;
  hitRate: number;
}

/* --- ui math (the pure halves of the gesture and wall modules) ------------------- */

interface ZoomState { scale: number; x: number; y: number }
interface ZoomSize { w: number; h: number }
interface ZoomLimits { x: number; y: number }
/** The object-fit box plus the drawn image inside it, before any zoom. */
interface ZoomBox { w: number; h: number; drawnW: number; drawnH: number }

interface WallWindow { from: number; to: number; total: number; hasPrev: boolean; hasNext: boolean }

/* --- ui.dom --------------------------------------------------------------------- */

/** An array is flattened by append(), so a mapped list of elements is one child. */
type DomChild = Node | string | number | null | undefined | boolean | DomChild[];

/** The props h() accepts; an unknown key is applied as an attribute. */
interface DomProps {
  class?: string;
  className?: string;
  id?: string;
  /** A number is written as-is (`--i: 3`); null/undefined skips the property. */
  style?: Record<string, string | number | null | undefined>;
  dataset?: Record<string, string>;
  html?: string;
  text?: string;
  ref?: (el: HTMLElement) => void;
  aria?: Record<string, string>;
  [key: string]: unknown;
}

/** `"div.a"` → the DOM interface for the tag before the first dot. */
type TagOf<S extends string> = S extends `${infer T}.${string}` ? T : S;
type ElOf<S extends string> = TagOf<S> extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[TagOf<S>] : HTMLElement;

interface DomModule {
  h<S extends string>(spec: S, props?: DomProps | DomChild | DomChild[] | null, ...children: DomChild[]): ElOf<S>;
  frag(...children: DomChild[]): DocumentFragment;
  clear<T extends Element>(el: T): T;
  replace(el: Element, ...children: DomChild[]): Element | DocumentFragment;
  append(el: Element | DocumentFragment, children: DomChild[]): Element | DocumentFragment;
  on(target: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions | boolean): () => void;
  delegate(parent: Element, type: string, selector: string, fn: (e: Event, matched: Element) => void, opts?: AddEventListenerOptions | boolean): () => void;
  escape(s: unknown): string;
  compact(n: number | null | undefined): string;
  duration(sec: number): string;
  hours(sec: number): string;
  relative(ts: number | null | undefined, now?: number): string;
  date(ts: number | null | undefined): string;
  dateTime(ts: number | null | undefined): string;
  bytes(n: number): string;
  greeting(d?: Date): string;
  richText(text: string, handlers?: { onTag?(tag: string): void; onUser?(user: string): void }): DocumentFragment;
  rafThrottle<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void;
  isEditable(el: Element | null): boolean;
}

/* --- ui.icons / ui.keys --------------------------------------------------------- */

interface IconsModule {
  icon(name: string, size?: number, opts?: { filled?: boolean; cls?: string }): SVGSVGElement;
  names(): string[];
  PATHS: Record<string, string>;
}

/** The binding as registered: the handler plus what the help table reads. */
interface KeyBinding {
  handler(e: KeyboardEvent): void;
  desc: string;
  allowInInput: boolean;
}

/** A row of the shortcut table in Settings. */
interface KeyHelpEntry {
  scope: string;
  combo: string;
  desc: string;
}

interface KeysModule {
  bind(scope: string, combo: string, handler: (e: KeyboardEvent) => void, opts?: { desc?: string; allowInInput?: boolean }): () => void;
  unbindScope(scope: string): void;
  push(scope: string): void;
  pop(scope: string): void;
  start(target?: Document | EventTarget): void;
  list(): KeyHelpEntry[];
  norm(e: KeyboardEvent): string;
}

/* --- ui.idle / ui.imageload ----------------------------------------------------- */

interface IdleHandle {
  cancel(): boolean;
  _timer: ReturnType<typeof setTimeout>;
  readonly active: boolean;
}

interface IdleModule {
  /** Arms one timer; arming again replaces the pending one. */
  arm(opts?: { after?: number; onIdle?(): void; shouldIdle?: (() => boolean) | null }): IdleHandle;
  stop(): boolean;
  readonly armed: boolean;
}

interface ImageLoadModule {
  install(): void;
  sweep(root: Element | Document | null): void;
}

/* --- core.i18n ------------------------------------------------------------------ */

interface I18nModule {
  /** Look up a key, then fill `{name}` placeholders from `params`. */
  t(key: string | null, params?: Record<string, string | number>): string;
  /** Plural-aware: tn(n, "one post", "{n} posts"). */
  tn(n: number, one: string, many: string): string;
  register(code: string, dict: Record<string, unknown>, meta?: Record<string, unknown>): void;
  /** Never resolves to "auto": a missing dictionary is "en". */
  setLocale(code?: string | null): void;
  readonly locale: string;
  dir(): "ltr" | "rtl";
  isRTL(): boolean;
  locales(): Array<{ code: string; name: string; dir: string }>;
  onChange(fn: (code: string) => void): () => void;
  number(n: number): string;
  date(ts: number, opts?: Intl.DateTimeFormatOptions): string;
  has(code: string): boolean;
}

/* --- ui.pullToShuffle ------------------------------------------------------------ */

interface PullToShuffleModule {
  attach(scroller: HTMLElement, shuffle: () => void): () => void;
}

/* --- ui.toast ------------------------------------------------------------------- */

interface ToastOptions {
  /** A node is accepted so a live countdown can update in place. Optional only because
      show() can be called with no argument at all; every real caller passes one. */
  message?: string | HTMLElement;
  kind?: "info" | "success" | "error";
  /** Undo / Retry / Open: a toast with an action never times out and is never evicted. */
  action?: { label: string; run(): void };
  timeout?: number;
  icon?: string;
  /** Render into a specific stack instead of the default host. */
  host?: HTMLElement | null;
}

interface ToastEntry {
  el: HTMLElement;
  dismiss(): void;
  sticky: boolean;
}

interface ToastModule {
  show(opts: ToastOptions): () => void;
  toast(message: string, kind?: "info" | "success" | "error", extra?: Partial<ToastOptions>): void;
}

/* --- ui.widgets ----------------------------------------------------------------- */

interface ChipOptions {
  label: string;
  icon?: string;
  count?: number | null;
  active?: boolean;
  onClick?(e: Event): void;
  onRemove?(): void;
  cls?: string;
  title?: string;
}

interface SegmentOption { value: string; label?: string; icon?: string; title?: string }
interface SelectOption { value: string; label: string }

/** A segmented control exposes its own setter so a caller can re-render in place. */
interface SegmentedElement extends HTMLElement {
  set(value: string): void;
}

/** A switch: set() reflects an external change, setDisabled() greys it out in place. */
interface ToggleElement extends HTMLElement {
  set(value: boolean): void;
  setDisabled(value: boolean): void;
}

interface EmptyOptions {
  icon?: string;
  title: string;
  text?: string | null;
  action?: { label: string; icon?: string; run(): void };
}

interface BtnOptions {
  icon?: string;
  /** Any string: it becomes the `btn-<kind>` class, and the editorial pages use their own. */
  kind?: string;
  size?: "sm" | "lg" | "";
  onClick?(e: Event): void;
  title?: string;
  cls?: string;
  disabled?: boolean;
}

interface WidgetsModule {
  chip(opts: ChipOptions): HTMLElement;
  segmented(options: SegmentOption[], value: string, onChange: (value: string) => void, opts?: { cls?: string; size?: string }): SegmentedElement;
  toggle(checked: boolean, onChange: (checked: boolean) => void, opts?: { label?: string; disabled?: boolean }): ToggleElement;
  select(options: SelectOption[], value: string, onChange: (value: string) => void, opts?: { cls?: string }): HTMLElement;
  numberInput(value: number, onChange: (value: number) => void, opts?: { min?: number; max?: number; step?: number; suffix?: string }): HTMLElement;
  row(label: string, description: string | null | undefined, control: DomChild, opts?: { cls?: string }): HTMLElement;
  section(title: string, description: string | null | undefined, ...children: DomChild[]): HTMLElement;
  empty(opts: EmptyOptions): HTMLElement;
  spinner(label?: string): HTMLElement;
  stat(value: DomChild, label: string, icon?: string): HTMLElement;
  kbd(keys: string): HTMLElement;
  pageHead(title: string, subtitle: string | null | undefined, ...right: DomChild[]): HTMLElement;
  pageBar(title: string, subtitle: string | null | undefined, ...right: DomChild[]): HTMLElement;
  btn(label: string | null | undefined, opts?: BtnOptions): HTMLElement;
  iconBtn(icon: string, title: string, onClick: (e: Event) => void, opts?: { cls?: string; size?: number }): HTMLElement;
  avatar(src: string | null | undefined, name: string | null | undefined, px?: number, opts?: { mark?: boolean }): HTMLElement;
}

/* --- ui.overlayHistory ---------------------------------------------------------- */

interface OverlayEntry { close(): void }

interface OverlayHistoryModule {
  register(close: () => void): OverlayEntry;
  release(entry: OverlayEntry): void;
  readonly depth: number;
}

/* --- ui.dialog ------------------------------------------------------------------ */

type DialogKind = "primary" | "ghost" | "danger" | "";

interface DialogAction {
  label: string;
  kind?: DialogKind;
  /** The value close() is called with when this action is pressed. */
  value?: unknown;
  run?(api: DialogApi): unknown | Promise<unknown>;
  /** false = run the action but leave the dialog open. */
  close?: boolean;
}

interface DialogOptions {
  title?: string | false;
  body?: DomChild;
  actions?: DialogAction[];
  size?: "sm" | "md" | "lg" | "full";
  cls?: string;
  onClose?(result: unknown): void;
  /** false = Escape and a backdrop click do nothing (a decision that must be made). */
  dismissable?: boolean;
}

interface DialogApi {
  el: HTMLElement;
  body: HTMLElement;
  footer: HTMLElement | null;
  close(result?: unknown): void;
  promise: Promise<unknown>;
  resolve(value: unknown): void;
}

interface ChoiceItem { id: string; label: string; hint?: string; icon?: string; checked?: boolean }

interface DialogModule {
  open(opts?: DialogOptions): DialogApi;
  confirm(message: string, opts?: { title?: string; ok?: string; cancel?: string; danger?: boolean }): Promise<boolean>;
  prompt(message: string, opts?: { title?: string; value?: string; placeholder?: string; ok?: string; type?: string; hint?: string; danger?: boolean }): Promise<string | null>;
  choose(title: string, items: ChoiceItem[], opts?: { multi?: boolean; ok?: string; empty?: string; extra?: DomChild }): Promise<unknown>;
  closeAll(): void;
  readonly depth: number;
}

/* --- ui.videoPool --------------------------------------------------------------- */

interface PoolEntry { el: HTMLVideoElement; addedAt: number; lastUsed: number; touches: number }

interface PoolTake { el: HTMLVideoElement; ready: boolean; entry: PoolEntry }

interface VideoPoolStats {
  size: number;
  capacity: number;
  hits: number;
  misses: number;
  ids: string[];
}

interface VideoPoolModule {
  take(mediaId: string): PoolTake | null;
  keep(mediaId: string, el: HTMLVideoElement): boolean;
  forget(mediaId: string): void;
  clear(): void;
  has(mediaId: string): boolean;
  size(): number;
  stats(): VideoPoolStats;
  capacity(): number;
}

/* --- ui.transport --------------------------------------------------------------- */

interface TransportOptions {
  kind?: string;
  cls?: string;
  /** false/omitted: the bar has no mute button. */
  menu?: boolean;
  speed?: number;
  unmuted?: boolean;
  getCurrentTime?(): number;
  getDuration?(): number;
  speedLabel?(n: number): string;
  onSeek?(t: number): void;
  onScrub?(scrubbing: boolean): void;
  onTogglePlay?(): void;
  onToggleMute?(): void;
  onSpeed?(btn: HTMLButtonElement): void;
}

interface TransportHandle {
  el: HTMLElement;
  seek: HTMLInputElement;
  scrub: HTMLElement;
  buffer: HTMLElement;
  fill: HTMLElement;
  time: HTMLElement;
  playBtn: HTMLButtonElement;
  speedBtn: HTMLButtonElement;
  muteBtn: HTMLButtonElement | null;
  setTime(t: number, d: number): void;
  setBuffer(frac: number): void;
  setPlaying(playing: boolean): void;
  setSpeed(n: number): void;
  setMuted(muted: boolean): void;
  setEnabled(on: boolean): void;
  flush(): void;
  abort(): void;
  readonly scrubbing: boolean;
  destroy(): void;
}

interface TransportModule { makeTransport(opts?: TransportOptions): TransportHandle }

/* --- core.media.actions --------------------------------------------------------- */

interface MediaActionsCommands {
  play?(): void;
  pause?(): void;
  next?(): void;
  prev?(): void;
  seekBy?(delta: number): void;
  seekTo?(sec: number): void;
}

interface MediaActionsModule {
  ACTIONS: string[];
  /** Registers what this browser accepts; the returned names are what unmount() clears. */
  mount(session: MediaSession | null, commands?: MediaActionsCommands): string[];
  unmount(session: MediaSession | null, bound: string[] | null): void;
}

/* --- features.watch.cell -------------------------------------------------------- */

/** One post as a full-screen cell. The feed owns the state; the cell owns the media. */
interface CellEnv {
  playback: PlaybackModule;
  media: MediaModule;
  prefs: PrefsModule;
  catalog: CatalogModule;
  fitMode(): string;
  onEnded?(): void;
  onVideoEnded?(): void;
  onOpenCreator?(username: string): void;
  onTag?(tag: string): void;
  onOpenX?(post: Post): void;
  onZoomChange?(zoomed: boolean, el: HTMLElement): void;
  onNext?(): void;
  onRetry?(post: Post): void;
  onHide?(post: Post): void;
  onUnplayable?(post: Post, media: Media): void;
  onPlayState?(playing: boolean, el: HTMLElement): void;
  onProgress?(t: number, d: number): void;
  onCarouselEnd?(): void;
  onCarouselStart?(): void;
  markSeen?(post: Post): void;
  warm?(post: Post): void;
}

interface CellCarousel {
  next(): void;
  prev(): void;
  readonly index: number;
  readonly length: number;
}

interface CellApi {
  el: HTMLElement;
  post: Post;
  kind: PostKind;
  isCarousel: boolean;
  readonly handle: PlaybackHandle | null;
  readonly video: HTMLVideoElement | null;
  carousel: CellCarousel | null;
  activate(): void;
  deactivate(): void;
  prepare(): void;
  destroy(): void;
  fit(mode: string): void;
  togglePlay(): void;
  readonly zoomed: boolean;
  readonly zoomScale: number;
  zoomBy(factor: number): void;
  zoomToggle(): void;
  zoomReset(): void;
  seekBy(sec: number): void;
  seekTo(sec: number): void;
  setRate(rate: number): void;
}

interface WatchCellModule { createCell(post: Post, env: CellEnv): CellApi }

/* --- ui.preview ---------------------------------------------------------------- */

interface PreviewContext {
  thumb?(media: Media, width: number): string;
  sources?(media: Media): MediaVariant[];
  progressEntry?(mediaId: string): ProgressEntry | null;
}

interface PreviewOptions {
  /** Called when the card itself is clicked (not one of its buttons). */
  onOpen?(post: Post, e: Event): void;
  /** The tile's own options, forwarded by ui.tile; unused by the card. */
  width?: number;
  [forwarded: string]: unknown;
}

/** What EV.VIEWER_OPEN carries; the viewer mounts its stage from it. */
interface ViewerOpenArgs {
  ids: string[];
  index?: number;
  label?: string;
}

interface PreviewOpenArgs {
  el: Element;
  post: Post;
  ctx: PreviewContext;
  opts?: PreviewOptions;
}

interface PreviewModule {
  open(args: PreviewOpenArgs): void;
  close(): void;
  scheduleHide(): void;
  cancelHide(): void;
  isOpenFor(key: string): boolean;
}

/* --- ui.menu ------------------------------------------------------------------- */

interface MenuItem {
  /** Omitted only on a separator. */
  label?: string;
  icon?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  /** A separator rather than an item; every other field is ignored. */
  sep?: boolean;
  run?(e: Event): void;
}

interface MenuOpenOptions {
  title?: string;
  align?: "start" | "end";
  className?: string;
  onClose?: (() => void) | null;
}

interface MenuHandle { el: HTMLElement; close(): void }

interface MenuModule {
  open(anchor: Element | MouseEvent | null, items: (MenuItem | null)[], opts?: MenuOpenOptions): MenuHandle;
  close(): void;
  readonly isOpen: boolean;
}

/* --- ui.postMenu --------------------------------------------------------------- */

interface PostMenuOptions {
  ids?: string[];
  index?: number;
  label?: string;
  title?: string;
  mediaIndex?: number;
  noOpen?: boolean;
  noWatch?: boolean;
  extra?: (MenuItem | null)[];
}

interface PostMenuModule {
  items(post: Post, opts?: PostMenuOptions): (MenuItem | null)[];
  open(post: Post, anchor: Element | MouseEvent | null, opts?: PostMenuOptions): MenuHandle;
  pick(ids: string[]): Promise<void>;
}

/* --- ui.tile ------------------------------------------------------------------- */

type TileShape = "natural" | "portrait" | "poster" | "square" | "wide";

interface TileContext {
  thumb(media: Media, width: number): string;
  avatar(post: Post, px: number): string;
  isSeen(id: string): boolean;
  isStarred(id: string): boolean;
  progressOf(post: Post): number;
  kindOf(post: Post): PostKind;
  progressEntry?(id: string): ProgressEntry | null;
  sources?(media: Media): MediaVariant[];
  still?(media: Media, width: number): { src: string; srcset: string; sizes: string };
  /* Present only where the caller can honour them. */
  lazy?(img: HTMLImageElement, src: string): void;
  unlazy?(img: HTMLImageElement): void;
  isUnavailable?(id: string): boolean;
  isDuplicate?(id: string): boolean;
}

interface TileOptions {
  width?: number;
  index?: number;
  shape?: TileShape | string;
  info?: "hover" | "always" | "never" | string;
  blur?: boolean;
  seenDim?: boolean;
  hoverPreview?: boolean;
  peek?: boolean;
  priority?: boolean;
  lazy?: boolean;
  tag?: DomChild;
  onOpen?(post: Post, e: MouseEvent): void;
  onMenu?(post: Post, e: MouseEvent): void;
  onStar?(post: Post): void;
  onHide?(post: Post): void;
  onCreator?(username: string): void;
  vibrate?(ms: number): void;
  selectActive?(): boolean;
  onToggleSelect?(post: Post, e: MouseEvent): void;
  isSelected?(post: Post): boolean;
}

interface TileHandle {
  el: HTMLElement;
  post: Post;
  update(): void;
  destroy(): void;
}

interface TileModule {
  createTile(post: Post, ctx: TileContext, opts?: TileOptions): TileHandle;
  aspectFor(post: Post, shape?: TileShape | string): number;
}

/* --- ui.tiles ------------------------------------------------------------------ */

interface TilesMakeOptions {
  ids?: string[];
  index?: number;
  label?: string;
  width?: number;
  shape?: TileShape | string;
  info?: string;
  priority?: boolean;
  lazy?: boolean;
  tag?: DomChild;
  hoverPreview?: boolean;
  peek?: boolean;
  onOpen?(post: Post, e: MouseEvent): void;
  selectActive?(): boolean;
  onToggleSelect?(post: Post, e: MouseEvent): void;
  isSelected?(post: Post): boolean;
}

interface TilesModule {
  make(post: Post, o?: TilesMakeOptions): TileHandle;
  ctx: TileContext;
  aspectOf(post: Post): number;
  /** The strip height for a tile; the post only matters for its caption line. */
  infoHeight(post?: Post): number;
}

/* --- ui.viewerTransition ------------------------------------------------------- */

interface ViewerTransitionModule {
  NAME: string;
  supported(): boolean;
  canMorph(): boolean;
  /** false when the browser cannot morph: the viewer should just fade. */
  setOrigin(el: Element | null): boolean;
  setStage(el: Element | null): boolean;
  release(): void;
  run(change: () => void, opts?: { onDone?(): void }): Promise<boolean>;
  isOrigin(el: Element | null): boolean;
}

/* --- ui.zoomMath / ui.imageWallMath -------------------------------------------- */

interface ZoomMathModule {
  MIN: number;
  MAX: number;
  STEPS: number[];
  fitted(boxW: number, boxH: number, nw: number, nh: number): ZoomSize;
  limits(boxW: number, boxH: number, drawnW: number, drawnH: number, scale: number): ZoomLimits;
  clampPan(state: ZoomState, box: ZoomBox): ZoomState;
  zoomAt(state: ZoomState, nextScale: number, px: number, py: number, box: ZoomBox): ZoomState;
  zoomCenter(state: ZoomState, nextScale: number, box: ZoomBox): ZoomState;
  toggleClimb(state: ZoomState, px: number, py: number, box: ZoomBox): ZoomState;
  pan(state: ZoomState, dx: number, dy: number, box: ZoomBox): ZoomState;
  reset(): ZoomState;
  isZoomed(state: ZoomState | null | undefined): boolean;
  settle(state: ZoomState, box: ZoomBox): ZoomState;
  transform(state: ZoomState): string;
  percent(state: ZoomState): number;
  isTap(dt: number, travel: number): boolean;
}

/* --- ui.zoomGesture ------------------------------------------------------------ */

interface ZoomGestureOptions {
  img: HTMLImageElement;
  /** Owns the coordinates and receives the pointer events. */
  surface: HTMLElement | null;
  onZoomChange?(state: ZoomState, zoomed: boolean): void;
  /** A single tap that was not the first half of a double tap. */
  onTap?(): void;
  onHint?(): void;
  /** The caller can veto every gesture (e.g. the feed is blocked). */
  isZoomedOut?(): boolean;
}

interface ZoomGestureHandle {
  box(): ZoomBox;
  state(): ZoomState;
  set(next: ZoomState): void;
  zoomed(): boolean;
  zoomBy(factor: number): void;
  pan(dx: number, dy: number): void;
  toggle(): void;
  reset(): void;
  destroy(): void;
}

interface ZoomGestureModule { bindZoomGesture(opts: ZoomGestureOptions): ZoomGestureHandle }

/* --- ui.mediaFeedback ---------------------------------------------------------- */

type MediaFeedbackPhase = "idle" | "loading" | "buffering" | "slow" | "offline" | "reconnect" | "error";

interface MediaFeedbackState { phase: MediaFeedbackPhase; failed: boolean }

interface MediaFeedbackObserveOptions {
  image?: boolean;
  fallback?: string;
  onChange?(state: MediaFeedbackState): void;
}

interface MediaFeedbackControl {
  readonly state: MediaFeedbackState;
  begin(): void;
  setActive(value: boolean): void;
  destroy(): void;
}

interface MediaFeedbackCreateOptions extends MediaFeedbackObserveOptions {
  retry?(): void;
  next?(): void;
  open?(): void;
  openLabel?: string;
  hide?(): void;
  failureClass?: string;
  actionsClass?: string;
}

interface MediaFeedbackHandle extends MediaFeedbackControl { el: HTMLElement }

interface MediaFeedbackModule {
  observe(target: HTMLImageElement | HTMLVideoElement, opts?: MediaFeedbackObserveOptions): MediaFeedbackControl;
  create(target: HTMLImageElement | HTMLVideoElement, options?: MediaFeedbackCreateOptions): MediaFeedbackHandle;
}

/* --- ui.imageWallMath / ui.imageWall ------------------------------------------- */

interface ImageWallMathModule {
  window(length: number, index: number, size?: number): WallWindow;
  columns(width: number, min?: number, max?: number): number;
  move(cursor: number, key: string, columns: number, total: number): number;
}

interface ImageWallOptions {
  ids: string[];
  index: number;
  label?: string;
  host: HTMLElement;
  media: { thumb(media: Media, width: number): string; lazy?(img: HTMLImageElement, src: string): void };
  catalog: { post(id: string): Post | null };
  render?: { icon(name: string, size?: number, opts?: { filled?: boolean }): SVGSVGElement };
  /** The caller jumps its own stage; the wall has already closed. */
  onPick?(index: number): void;
  onClose?(): void;
}

interface ImageWallHandle {
  el: HTMLElement;
  build(from: number): void;
  close(): void;
  isOpen(): boolean;
  readonly from: number;
}

interface ImageWallModule {
  openImageWall(opts: ImageWallOptions): ImageWallHandle | null;
  SIZE: number;
}

/* --- ui.charts ----------------------------------------------------------------- */

/** A bar/segment. The extra fields are how a click knows what it was clicked on. */
interface ChartBar {
  label: string;
  value: number;
  hint?: string;
  short?: string;
  muted?: boolean;
  color?: string;
  /** Set by the month series, so a click can open that month. */
  key?: string;
  /** Set by the duration buckets, for the dur: query. */
  lo?: number;
  hi?: number;
  username?: string;
  tag?: string;
  kind?: string;
}

interface ChartBarsOptions {
  height?: number;
  color?: string;
  /** Bars become keyboard-reachable buttons when this is set. */
  onClick?(d: ChartBar, i: number): void;
  maxLabels?: number;
  format?(v: number): string;
  minBar?: number;
  grid?: boolean;
}

interface ChartHbarsOptions {
  color?: string;
  onClick?(d: ChartBar): void;
  format?(v: number): string;
}

interface ChartDonutOptions { size?: number; thickness?: number }

interface ChartCalendarDay { date: Date; value: number }

interface ChartCalendarOptions {
  onClick?(d: ChartCalendarDay): void;
  color?: string;
}

interface ChartsModule {
  bars(data: ChartBar[], opts?: ChartBarsOptions): SVGSVGElement;
  hbars(data: ChartBar[], opts?: ChartHbarsOptions): HTMLElement;
  donut(data: ChartBar[], opts?: ChartDonutOptions): SVGSVGElement;
  heat(values: number[], labels?: string[], opts?: { color?: string }): HTMLElement;
  calendar(days: ChartCalendarDay[], opts?: ChartCalendarOptions): HTMLElement;
  legend(data: ChartBar[]): HTMLElement;
}

/* --- ui.masonry ---------------------------------------------------------------- */

/** What render() hands back: the root, and the two lifecycle hooks the layout calls. */
interface MasonryItem {
  el: HTMLElement;
  update?(): void;
  destroy?(): void;
}

interface MasonryRect { x: number; y: number; w: number; h: number }

type MasonryDirection = "up" | "down" | "left" | "right";

interface MasonryOptions<T, R extends MasonryItem = MasonryItem> {
  /** The scrolling element; defaults to the nearest overflow ancestor, else window. */
  scroller?: HTMLElement | Window;
  colMin?: number;
  gap?: number;
  minCols?: number;
  maxCols?: number;
  overscan?: number;
  aspectOf?(item: T): number;
  extraHeight?(item: T): number;
  /** R is whatever the renderer returns — a TileHandle, a rail card, anything with an el. */
  render(item: T, index: number, colWidth: number): R;
}

interface MasonryHandle<T, R extends MasonryItem = MasonryItem> {
  readonly items: T[];
  setItems(list: T[]): void;
  relayout(): void;
  refresh(): void;
  each(fn: (api: R, index: number) => void): void;
  mounted(): number;
  positionOf(index: number): MasonryRect | null;
  scrollToIndex(index: number, opts?: { behavior?: ScrollBehavior }): void;
  neighbour(index: number, dir: MasonryDirection): number;
  focusIndex(index: number): void;
  destroy(): void;
}

interface MasonryModule {
  createMasonry<T, R extends MasonryItem = MasonryItem>(host: HTMLElement, opts: MasonryOptions<T, R>): MasonryHandle<T, R>;
}

/* --- ui.rail ------------------------------------------------------------------- */

interface RailAction {
  label?: string;
  icon?: string;
  title?: string;
  run(e: Event): void;
}

interface RailOptions<T> {
  id?: string;
  title: string;
  hint?: string;
  icon?: string;
  actions?: RailAction[];
  items?: T[];
  /** Becomes the `rail-<size>` class: the shelves also pass "wide" and the rank row "rank". */
  size?: string;
  rank?: number;
  /** Paint shaped ghosts and build the real cards only as the shelf approaches. */
  lazy?: boolean;
  skeleton?: number;
  render(item: T, i: number): MasonryItem;
}

interface RailHandle<T> {
  el: HTMLElement;
  track: HTMLElement;
  items: T[];
  setSkeleton(n: number): void;
  setItems(items: T[]): void;
  setItemsProgressively(items: T[], chunk?: number): void;
  reveal(): void;
  each(fn: (api: MasonryItem) => void): void;
  destroy(): void;
}

interface RailModule {
  createRail<T>(opts: RailOptions<T>): RailHandle<T>;
}

/* --- shell.splash ---------------------------------------------------------------- */

interface SplashModule {
  show(discreet?: boolean): void;
  set(text: string): void;
  hide(): void;
  fail(error: unknown): void;
  /** Remove the markup-only splash index.html paints before any script runs. */
  clear(): void;
  adopt(): void;
}

/* --- shell.theme ----------------------------------------------------------------- */

interface ThemeModule {
  start(): void;
  apply(): void;
  /** The section name shown in the tab title; omitted = keep the current one. */
  setTitle(section?: string): void;
  /** layout = the route feature; only `layout` is read. */
  setLayout(feature?: FeatureManifest | null): void;
  resolvedTheme(): "dark";
  APP_TITLE: string;
}

/* --- shell.lockGate -------------------------------------------------------------- */

interface LockGateModule {
  start(): void;
  show(): void;
  hide(): void;
}

/* --- shell.availability ---------------------------------------------------------- */

interface AvailabilityShellModule {
  start(doc?: Document): boolean;
  stop(): void;
  arm(): void;
  tick(): void;
  lock(): Promise<void>;
  nowMs(): number;
  readonly closesAt: number;
  readonly graceUntil: number;
  readonly locking: boolean;
}

/* --- shell.siteGate -------------------------------------------------------------- */

interface SiteGateOptions { reason?: "closed" | "first" | string; [extra: string]: unknown }

interface SiteGateModule {
  /** Never resolves while the gate stays up (the caller is meant to stop there). */
  ensure(opts?: SiteGateOptions): Promise<boolean | void>;
  show(opts?: SiteGateOptions): void;
  showClosed(): void;
  hide(): void;
  isShown(): boolean;
}

/* --- shell.outlet ---------------------------------------------------------------- */

interface OutletModule {
  start(outletEl: HTMLElement): void;
  readonly current: RegisteredFeature | null;
  readonly host: HTMLElement | null;
}

/* --- shell.layout ---------------------------------------------------------------- */

interface LayoutEls {
  app: HTMLElement;
  header: HTMLElement;
  nav: HTMLElement;
  chips: HTMLElement;
  pill: HTMLElement;
  outlet: HTMLElement;
  main: HTMLElement;
  mobileNav: HTMLElement;
  mobilePill: HTMLElement;
  moreBtn: HTMLElement;
  context: HTMLElement;
  scrim: HTMLElement;
  phoneIds: string[];
  search: HTMLInputElement;
  searchBtn: HTMLElement;
  searchIsOpen(): boolean;
  openSearch(): void;
  closeSearch(opts?: { instant?: boolean; restore?: boolean }): void;
  source: HTMLElement;
  back: HTMLElement;
}

interface LayoutModule {
  build(): LayoutEls;
  setActive(route: Route): void;
  /** The `/` shortcut: opens the header search field. */
  focusSearch(): void;
  readonly els: LayoutEls | null;
  readonly outlet: HTMLElement | undefined;
}

/* --- shell.app ------------------------------------------------------------------- */

interface AppShellModule { start(): Promise<void> }

/* --- features.history.math ------------------------------------------------------- */

type HistoryRange = "today" | "week" | "month" | "all";

interface HistoryDayGroup<T extends HistoryEntry = HistoryEntry> { key: string; items: T[] }

interface HistorySummary {
  visits: number;
  posts: number;
  ms: number;
  seconds: number;
  skips: number;
  skipShare: number;
}

interface HistoryMathModule {
  since(range: HistoryRange | string, now?: number): number;
  dayKey(ms: number): string;
  dayLabel(key: string, now?: number): string;
  clock(ms: number): string;
  held(ms: number): string;
  isSkip(e: { ms?: number; ratio?: number }): boolean;
  summarise(list: HistoryEntry[]): HistorySummary;
  /** Keeps the row type it was given, so a joined row stays joined. */
  byDay<T extends HistoryEntry>(list: T[]): HistoryDayGroup<T>[];
}

/* --- features.watch.gesture ------------------------------------------------------ */

interface WatchGestureModule {
  /** null while the drag is still too small or too diagonal to commit to an axis. */
  axis(dx: number, dy: number): "x" | "y" | null;
  /** The rubber-banded travel for a drag, damped when pulling against an edge. */
  offset(dy: number, height: number, atStart: boolean, atEnd: boolean): number;
  /** +1 = next post, -1 = previous, 0 = spring back. */
  release(dy: number, velocity: number, height: number): -1 | 0 | 1;
  duration(remaining: number, velocity: number): number;
  /** A downward pull at the first post dismisses the feed. */
  dismiss(dy: number, velocity: number, height: number, atStart: boolean): boolean;
}

/* --- features.history (page) ------------------------------------------------------ */

/** A history row joined with the post it points at; rows whose post is gone are dropped. */
interface HistoryRow extends HistoryEntry { post: Post }

/** The shape every feature page exports (see app.features.registerAll). */
interface FeaturePageModule extends FeatureManifest {
  id: string;
  /** The one-letter `g <key>` jump target. */
  title: string;
  icon: string;
  route: string;
  nav: boolean;
  order: number;
  key: string;
  mount(outlet: HTMLElement, route: Route): void;
  unmount?(): void;
  update?(route: Route): void;
  pageTitle?(route: Route): string;
  commands?(): FeatureCommand[];
}

/* --- features.palette ------------------------------------------------------------ */

/** A row in the command palette: a feature command, a jump target, or a live result. */
interface PaletteItem {
  id: string;
  title: string;
  hint?: string;
  icon?: string;
  keys?: string;
  run(): void;
}

interface PaletteModule extends FeaturePageModule {
  mount?: undefined;
  init(): void;
}

interface AmbientModule {
  average(data: ArrayLike<number>, stride?: number): [number, number, number];
  toAmbient(rgb: readonly number[]): string;
  ambientFor(key: string, data: ArrayLike<number>, stride?: number): string;
  remember(key: string, value: string): string;
  recall(key: string): string;
  cacheSize(): number;
  MAX_CACHE: number;
}
interface DockModule {
  SHOW_AT_TOP: number; HIDE_AFTER: number; DELTA: number;
  initial(): { hidden: boolean; lastY: number };
  next(state: { hidden: boolean; lastY: number }, scrollY: number, eligible: boolean): { hidden: boolean; lastY: number };
}
interface PaletteRankModule {
  normalize(s: string): string;
  score(title: string, query: string): number;
  rank<T>(items: readonly T[], query: string, titleOf: (item: T) => string, limit?: number): T[];
}
