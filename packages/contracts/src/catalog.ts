/**
 * Home, feed, series, episodes, genres, collections and search as a viewer sees them.
 * Schemas for routes/catalog.routes.ts. Name prefixes: Catalog*, Feed*, Home*, Search*, Series*, Episode*. Conventions: README.md.
 *
 * Lists hold published series only, filtered for the region and rating of the caller (SER-005, BR-260..262, BR-1402).
 * Pages that are rendered once for everybody call without credentials and get what a guest may see anywhere; the
 * series page itself is never filtered, SeriesViewerState tells a visitor that a series is not available to them.
 *
 * Texts come in one language: the `locale` of the query, else the actor's UI language, else Accept-Language, else en-US.
 * Slugs are the public ones of that language and can hold non-Latin letters; as input any known slug of the entity works.
 * Paths have no locale segment: the web adds its own.
 */
import { z } from 'zod';
import {
  CoinPriceSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  UrlSchema,
  pageOf,
  pageQuery,
  queryBoolean,
  queryInt,
  sortBy,
  text,
} from './common';
import {
  ContentRatingSchema,
  ContentTypeSchema,
  FeedFeedbackKindSchema,
  SeriesAccessTierSchema,
  SeriesCompletionSchema,
  TextDirectionSchema,
} from './generated/enums';
import { SeoSlugSchema } from './seo';

// ---- shared building blocks --------------------------------------------------------------------

export const CatalogLocaleQuerySchema = z.object({ locale: LanguageCodeSchema.optional() });
export type CatalogLocaleQuery = z.infer<typeof CatalogLocaleQuerySchema>;

/**
 * Where the main face stands in a key picture, as fractions of its height from the top, in this order. A title, a button or
 * a sheet never covers it (QUALITY_BAR 4). Unknown parts are left out. No focus at all: the title stands under the picture.
 */
export const ImageFocusSchema = z
  .strictObject({
    /** Top of the head. */
    head: z.number().min(0).max(1).optional(),
    brows: z.number().min(0).max(1).optional(),
    /** Lower lip. */
    lips: z.number().min(0).max(1).optional(),
    chin: z.number().min(0).max(1).optional(),
  })
  .refine(
    ({ head, brows, lips, chin }) => {
      const known = [head, brows, lips, chin].filter((y) => y !== undefined);
      return known.length > 0 && known.every((y, index) => index === 0 || y > known[index - 1]!);
    },
    { error: 'Give at least one part, from the head down to the chin' },
  );
export type ImageFocus = z.infer<typeof ImageFocusSchema>;

export const CatalogImageSchema = z.object({
  url: UrlSchema,
  width: z.int().nullable(),
  height: z.int().nullable(),
  /** `#rrggbb`, painted until the image arrives (FEED-005). */
  dominantColor: z.string().nullable(),
  /** Null or absent = nobody marked it yet. */
  focus: ImageFocusSchema.nullable().optional(),
});
export type CatalogImage = z.infer<typeof CatalogImageSchema>;

export const CatalogLanguageSchema = z.object({
  code: LanguageCodeSchema,
  /** Languages are always shown by this name (COMPONENTS 2.6). */
  nativeName: z.string(),
  englishName: z.string(),
  direction: TextDirectionSchema,
});
export type CatalogLanguage = z.infer<typeof CatalogLanguageSchema>;

export const CatalogGenreRefSchema = z.object({ slug: SeoSlugSchema, name: z.string() });
export type CatalogGenreRef = z.infer<typeof CatalogGenreRefSchema>;

// ---- series ------------------------------------------------------------------------------------

/**
 * Free episodes of a standard series while nobody has chosen a number (BR-101): at most `cap`, at most `sharePercent` of
 * the season, and at least one. A short series keeps something to sell. 0 for no episode and for a cap or share of 0.
 */
export function defaultFreeEpisodeCount(episodes: number, cap: number, sharePercent: number): number {
  if (Math.min(episodes, cap, sharePercent) <= 0) return 0;
  return Math.min(cap, Math.max(1, Math.floor((episodes * sharePercent) / 100)));
}

/** Chosen by the server, at most two per poster. */
export const SeriesBadgeSchema = z.enum(['NEW', 'HOT', 'FREE', 'PREMIUM']);
export type SeriesBadge = z.infer<typeof SeriesBadgeSchema>;

/** The least a row needs to name and open a series. */
export const SeriesRefSchema = z.object({
  id: IdSchema,
  /** FILM: one video, which is its only episode. Show no episode numbers, list or "next episode" (BR-113). */
  contentType: ContentTypeSchema,
  /** Slug in the returned locale, `{title}-{shortId}`: the public page is `/series/{slug}` (NAVIGATION 5.1). */
  slug: SeoSlugSchema,
  title: z.string(),
  poster: CatalogImageSchema.nullable(),
  /** The "AI-generated" label is mandatory wherever the series is shown (BR-1336). */
  isAiGenerated: z.boolean(),
});
export type SeriesRef = z.infer<typeof SeriesRefSchema>;

export const SeriesCardSchema = SeriesRefSchema.extend({
  cover: CatalogImageSchema.nullable(),
  genres: z.array(CatalogGenreRefSchema),
  rating: ContentRatingSchema,
  completion: SeriesCompletionSchema,
  episodeCount: z.int().min(0),
  accessTier: SeriesAccessTierSchema,
  badges: z.array(SeriesBadgeSchema).max(2),
  /** Languages with published tracks (BR-1101). */
  audioLanguages: z.array(LanguageCodeSchema),
  subtitleLanguages: z.array(LanguageCodeSchema),
});
export type SeriesCard = z.infer<typeof SeriesCardSchema>;

export const SeriesAudioLanguageSchema = CatalogLanguageSchema.extend({
  isOriginal: z.boolean(),
  /** Label "AI voice" (BR-1107). */
  isAiVoice: z.boolean(),
});
export type SeriesAudioLanguage = z.infer<typeof SeriesAudioLanguageSchema>;

export const SeriesSubtitleLanguageSchema = CatalogLanguageSchema.extend({
  /** Label "Auto-translated" (BR-1107). */
  isMachineTranslated: z.boolean(),
});
export type SeriesSubtitleLanguage = z.infer<typeof SeriesSubtitleLanguageSchema>;

/** What was made with AI. `label` is the series' own approved wording; null = the standard label. */
export const SeriesAiDisclosureSchema = z.object({
  video: z.boolean(),
  audio: z.boolean(),
  translation: z.boolean(),
  label: z.string().nullable(),
});
export type SeriesAiDisclosure = z.infer<typeof SeriesAiDisclosureSchema>;

export const SeriesTrailerSchema = z.object({
  /** Trailers play through the normal playback token and are always free (BR-108). */
  episodeId: IdSchema,
  title: z.string().nullable(),
  durationMs: z.int().nullable(),
  poster: CatalogImageSchema.nullable(),
  publishedAt: IsoDateTimeSchema,
  /** Public file for the landing hero and VideoObject markup (V01, V30). Null = there is none. */
  contentUrl: UrlSchema.nullable(),
});
export type SeriesTrailer = z.infer<typeof SeriesTrailerSchema>;

/** Approved character poster with a spoiler-free line (V30). */
export const SeriesCharacterSchema = z.object({
  id: IdSchema,
  name: z.string(),
  description: z.string().nullable(),
  image: CatalogImageSchema.nullable(),
});
export type SeriesCharacter = z.infer<typeof SeriesCharacterSchema>;

/**
 * Public series page (V08, V30). The same for every visitor, so it can be cached; personal state and availability come
 * from SeriesViewerState and the episode list.
 */
export const SeriesDetailsSchema = SeriesCardSchema.extend({
  languages: z.object({
    audio: z.array(SeriesAudioLanguageSchema),
    subtitles: z.array(SeriesSubtitleLanguageSchema),
  }),
  tagline: z.string().nullable(),
  synopsis: z.string().nullable(),
  /** Language the texts are really in; differs from the requested locale when no translation exists. */
  textLanguage: LanguageCodeSchema,
  /** Show "This description was translated automatically" (V30). */
  isTextMachineTranslated: z.boolean(),
  originalLanguage: LanguageCodeSchema,
  freeEpisodeCount: z.int().min(0),
  aiDisclosure: SeriesAiDisclosureSchema.nullable(),
  trailer: SeriesTrailerSchema.nullable(),
  characters: z.array(SeriesCharacterSchema),
  likeCount: z.int().min(0),
  favoriteCount: z.int().min(0),
  followCount: z.int().min(0),
  publishedAt: IsoDateTimeSchema,
  latestEpisodePublishedAt: IsoDateTimeSchema.nullable(),
  /** Scheduled release of the next episode ("Coming 20 Dec"). */
  nextEpisodeAt: IsoDateTimeSchema.nullable(),
});
export type SeriesDetails = z.infer<typeof SeriesDetailsSchema>;

/** Episode that "Play" or "Continue" opens for this person. */
export const SeriesResumeSchema = z.object({
  episodeId: IdSchema,
  number: z.int().min(1),
  /** 0 = start from the beginning. */
  positionMs: z.int().min(0),
  durationMs: z.int().nullable(),
  reason: z.enum(['START', 'CONTINUE', 'NEXT_EPISODE']),
});
export type SeriesResume = z.infer<typeof SeriesResumeSchema>;

export const SeriesViewerStateSchema = z.object({
  isFavorite: z.boolean(),
  isFollowing: z.boolean(),
  notifyNewEpisodes: z.boolean(),
  /** Hidden from the feed until unhidden (BR-910). */
  isHidden: z.boolean(),
  /** Null = no published episode yet. */
  resume: SeriesResumeSchema.nullable(),
});
export type SeriesViewerState = z.infer<typeof SeriesViewerStateSchema>;

// ---- episodes ----------------------------------------------------------------------------------

/**
 * State of an episode tile for this actor (SER-002). Display only: whether it plays is decided by
 * playback.getEpisodeAccess and the playback token.
 *   FREE      free for everybody now
 *   UNLOCKED  covered by the actor's own unlock, grant or promotion; `until` is set when it ends
 *   PREMIUM   needs Premium; `canWatch` tells whether this actor has it
 *   EARLY     early release for Premium until `opensAt` (BR-110)
 *   LOCKED    needs an account, coins, an ad or a plan; `price` is set when coins work
 */
export const EpisodeAccessStateSchema = z.object({
  label: z.enum(['FREE', 'UNLOCKED', 'PREMIUM', 'EARLY', 'LOCKED']),
  canWatch: z.boolean(),
  price: CoinPriceSchema.nullable(),
  opensAt: IsoDateTimeSchema.nullable(),
  /** End of a temporary unlock, for example by a rewarded ad. */
  until: IsoDateTimeSchema.nullable(),
});
export type EpisodeAccessState = z.infer<typeof EpisodeAccessStateSchema>;

/** `number` is the position in the series across seasons (`sequence_index`, BR-100), as in `/series/{slug}/ep/{number}`. */
export const EpisodeRefSchema = z.object({
  id: IdSchema,
  number: z.int().min(1),
  title: z.string().nullable(),
  durationMs: z.int().nullable(),
  thumbnail: CatalogImageSchema.nullable(),
});
export type EpisodeRef = z.infer<typeof EpisodeRefSchema>;

export const EpisodeProgressSchema = z.object({
  positionMs: z.int().min(0),
  durationMs: z.int().min(0),
  completed: z.boolean(),
});
export type EpisodeProgress = z.infer<typeof EpisodeProgressSchema>;

export const EpisodeListItemSchema = EpisodeRefSchema.extend({
  seasonNumber: z.int().min(1),
  publishedAt: IsoDateTimeSchema,
  access: EpisodeAccessStateSchema,
  progress: EpisodeProgressSchema.nullable(),
  /** The heart of the episode screen with its state from the first paint (K-015). */
  likeCount: z.int().min(0),
  isLiked: z.boolean(),
});
export type EpisodeListItem = z.infer<typeof EpisodeListItemSchema>;

const episodeNumberInput = queryInt(1, 10_000);

export const EpisodeListQuerySchema = pageQuery(
  {
    locale: LanguageCodeSchema.optional(),
    /** Start at this episode: range tabs and "Go to episode" (V09). */
    fromNumber: episodeNumberInput.optional(),
  },
  { defaultLimit: 100, maxLimit: 200 },
);
export type EpisodeListQuery = z.infer<typeof EpisodeListQuerySchema>;

/** In series order. `freeEpisodeCount` is the number that applies to this series now (BR-101..106). */
export const EpisodeListSchema = pageOf(EpisodeListItemSchema).extend({
  totalCount: z.int().min(0),
  freeEpisodeCount: z.int().min(0),
});
export type EpisodeList = z.infer<typeof EpisodeListSchema>;

export const EpisodePageParamsSchema = z.object({ slug: SeoSlugSchema, episodeNumber: episodeNumberInput });

/**
 * Place of the title in a Top-10 of the catalog ranking (the one of the TOP_10 rail): `all` when it is in the overall top
 * 10, else the slug of its primary genre when it is in the top 10 of that genre. Null outside both: a place is never
 * made up, and a title nobody watched (or liked, saved, followed) has none.
 */
export const TopRankSchema = z.object({
  position: z.int().min(1).max(10),
  scope: z.union([z.literal('all'), SeoSlugSchema]),
  /** Name of the list in the language of the request: «Топ-10», "Top of the week" or the name of the genre. */
  scopeLabel: z.string(),
});
export type TopRank = z.infer<typeof TopRankSchema>;

/** Text around the player for visitors who arrive from search or a shared link (V31). Public and cacheable. */
export const EpisodePageSchema = z.object({
  series: SeriesCardSchema,
  seriesSynopsis: z.string().nullable(),
  episode: EpisodeRefSchema.extend({
    seasonNumber: z.int().min(1),
    publishedAt: IsoDateTimeSchema,
    isAiGenerated: z.boolean(),
    likeCount: z.int().min(0),
  }),
  /** Free for every visitor. Only free episodes can be indexed or carry VideoObject markup (V31). */
  isFree: z.boolean(),
  /** 2-4 sentences without spoilers for later episodes. */
  recap: z.string().nullable(),
  textLanguage: LanguageCodeSchema,
  isTextMachineTranslated: z.boolean(),
  /** First scene from the published subtitle track; free episodes only. */
  transcriptExcerpt: z.object({ languageCode: LanguageCodeSchema, text: z.string() }).nullable(),
  previous: EpisodeRefSchema.nullable(),
  next: EpisodeRefSchema.nullable(),
  /** Place of the series in a Top-10. Optional so older servers and caches stay valid. */
  topRank: TopRankSchema.nullable().optional(),
});
export type EpisodePage = z.infer<typeof EpisodePageSchema>;

// ---- start: app configuration, landing, home ---------------------------------------------------

/** What a client needs before anybody signs in. Nothing here is secret or personal. */
export const CatalogAppConfigSchema = z.object({
  /** Default for "First N episodes free" (BR-101). A series can differ. */
  freeEpisodeCount: z.int().min(0),
  uiLanguages: z.array(CatalogLanguageSchema),
  /** Null until the store listing exists; the link is hidden then (V01). */
  storeLinks: z.object({ appStore: UrlSchema.nullable(), googlePlay: UrlSchema.nullable() }),
  /** Older apps show `/update-required` (NAVIGATION 6). Null = no minimum. */
  minimumAppVersions: z.object({ ios: z.string().nullable(), android: z.string().nullable() }),
  /** Feature flags for a visitor without an account. Signed-in people read `flags` of GET /me. */
  flags: z.record(z.string(), z.boolean()),
});
export type CatalogAppConfig = z.infer<typeof CatalogAppConfigSchema>;

/** One horizontal row of series. `id` is the `railId` of home_rail_impression and home_item_click. */
export const HomeRailSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'COLLECTION',
    /** The 10 most watched titles of 7 days, in order. Fewer when fewer titles have viewers. */
    'TOP_10',
    'TRENDING',
    'NEW_RELEASES',
    'FILMS',
    'GENRE',
    'PREMIUM',
    'AUDIO_LANGUAGE',
    'SUBTITLE_LANGUAGE',
  ]),
  title: z.string(),
  subtitle: z.string().nullable(),
  /** Target of "See all". */
  path: InternalPathSchema.nullable(),
  items: z.array(SeriesCardSchema),
});
export type HomeRail = z.infer<typeof HomeRailSchema>;

export const HomeHeroSchema = z.object({
  series: SeriesCardSchema,
  tagline: z.string().nullable(),
  trailer: SeriesTrailerSchema.nullable(),
});
export type HomeHero = z.infer<typeof HomeHeroSchema>;

/**
 * Discover root (V03). A rail that cannot be computed is left out instead of failing the page. "Continue watching" comes
 * from playback.listContinueWatching.
 */
export const HomePageSchema = z.object({ heroes: z.array(HomeHeroSchema), rails: z.array(HomeRailSchema) });
export type HomePage = z.infer<typeof HomePageSchema>;

/** Counts cover published tracks only (BR-1101). */
export const CatalogLanguageCountSchema = CatalogLanguageSchema.extend({
  audioSeriesCount: z.int().min(0),
  subtitleSeriesCount: z.int().min(0),
  isUiLanguage: z.boolean(),
});
export type CatalogLanguageCount = z.infer<typeof CatalogLanguageCountSchema>;

/** Web landing page (V01), the same for everybody in a locale. Without published series: null hero, no rails. */
export const CatalogLandingSchema = z.object({
  hero: HomeHeroSchema.nullable(),
  rails: z.array(HomeRailSchema),
  languages: z.array(CatalogLanguageCountSchema),
  freeEpisodeCount: z.int().min(0),
});
export type CatalogLanding = z.infer<typeof CatalogLandingSchema>;

// ---- feed --------------------------------------------------------------------------------------

export const FeedModeSchema = z.enum(['FOR_YOU', 'FOLLOWING', 'TRENDING']);
export type FeedMode = z.infer<typeof FeedModeSchema>;

export const FeedQuerySchema = pageQuery(
  {
    mode: FeedModeSchema.default('FOR_YOU'),
    locale: LanguageCodeSchema.optional(),
    /** "Show all languages" of the empty state: lifts the content-language filter of BR-902. */
    allLanguages: queryBoolean().default(false),
  },
  { defaultLimit: 10, maxLimit: 10 },
);
export type FeedQuery = z.infer<typeof FeedQuerySchema>;

/**
 * One full-screen card.
 *   VIDEO     plays; the client asks for a playback token when the item is next
 *   CONTINUE  position 1 of a session: resume at `resumePositionMs` (BR-905)
 *   LOCKED    "See unlock options", at most one per 10 items (BR-912)
 */
export const FeedItemSchema = z.object({
  kind: z.enum(['VIDEO', 'CONTINUE', 'LOCKED']),
  series: SeriesCardSchema,
  /** `number` is null for a trailer. */
  episode: EpisodeRefSchema.extend({ number: z.int().min(1).nullable(), isTrailer: z.boolean() }),
  /** Premise under the title. */
  caption: z.string().nullable(),
  access: EpisodeAccessStateSchema,
  resumePositionMs: z.int().min(0).nullable(),
  /** Target of "Next episode"; null after the last one. */
  nextEpisodeNumber: z.int().min(1).nullable(),
  likeCount: z.int().min(0),
  isLiked: z.boolean(),
  isFavorite: z.boolean(),
  isFollowing: z.boolean(),
  /** Free episodes of the title now, so a locked item can say "Episodes 1-N are free" (BR-101..106, K-015). */
  freeEpisodeCount: z.int().min(0),
  /** Place of the series in a Top-10. Optional so older servers and caches stay valid. */
  topRank: TopRankSchema.nullable().optional(),
});
export type FeedItem = z.infer<typeof FeedItemSchema>;

/** Continuing with `nextCursor` keeps the feed session, so positions and exploration stay reproducible (BR-907). */
export const FeedPageSchema = pageOf(FeedItemSchema).extend({
  mode: FeedModeSchema,
  /** Sent back in `feed_impression`. */
  feedSessionId: IdSchema,
  weightsVersion: z.int().min(0),
  /** False in non-personalized mode (BR-909) and while ranking falls back to popularity. */
  isPersonalized: z.boolean(),
});
export type FeedPage = z.infer<typeof FeedPageSchema>;

export const FeedFeedbackRequestSchema = z.strictObject({
  seriesId: IdSchema,
  kind: FeedFeedbackKindSchema,
});
export type FeedFeedbackRequest = z.infer<typeof FeedFeedbackRequestSchema>;

export const FeedFeedbackQuerySchema = z.object({ kind: FeedFeedbackKindSchema });
export type FeedFeedbackQuery = z.infer<typeof FeedFeedbackQuerySchema>;

export const FeedHiddenSeriesPageSchema = pageOf(
  z.object({ series: SeriesCardSchema, hiddenAt: IsoDateTimeSchema }),
);
export type FeedHiddenSeriesPage = z.infer<typeof FeedHiddenSeriesPageSchema>;

/** Ranking signals of BR-903, spelled like the keys of `rec.weights`. The client has one plain sentence per signal. */
export const FeedSignalSchema = z.enum(['cont', 'aff', 'qual', 'lang', 'pop', 'fresh', 'eng', 'rewatch']);
export type FeedSignal = z.infer<typeof FeedSignalSchema>;

export const FeedWhyQuerySchema = z.object({
  feedSessionId: IdSchema,
  locale: LanguageCodeSchema.optional(),
});
export type FeedWhyQuery = z.infer<typeof FeedWhyQuerySchema>;

/** "Why this video" (BR-911): the two strongest signals, strongest first. */
export const FeedWhySchema = z.object({
  signals: z.array(FeedSignalSchema).max(2),
  /** Fills "because you watch Romance" when `aff` is listed. */
  genre: CatalogGenreRefSchema.nullable(),
  /** Shown to try something new (BR-907). */
  isExploration: z.boolean(),
});
export type FeedWhy = z.infer<typeof FeedWhySchema>;

// ---- browsing ----------------------------------------------------------------------------------

const LANGUAGE_FILTERS = {
  locale: LanguageCodeSchema.optional(),
  audio: LanguageCodeSchema.optional(),
  subtitles: LanguageCodeSchema.optional(),
  /** Without this, `audio` and `subtitles`, lists cover the actor's content languages. */
  allLanguages: queryBoolean().default(false),
  /** Absent = series and films. */
  contentType: ContentTypeSchema.optional(),
} as const;

const SORT_FIELDS = ['popularity', 'publishedAt', 'title'] as const;

const LISTING_FILTERS = {
  ...LANGUAGE_FILTERS,
  status: SeriesCompletionSchema.optional(),
  sort: sortBy(SORT_FIELDS, '-popularity'),
} as const;

export const SeriesListQuerySchema = pageQuery({ ...LISTING_FILTERS, genre: SeoSlugSchema.optional() });
export type SeriesListQuery = z.infer<typeof SeriesListQuerySchema>;

export const SeriesListSchema = pageOf(SeriesCardSchema).extend({ totalCount: z.int().min(0) });
export type SeriesList = z.infer<typeof SeriesListSchema>;

export const CatalogTrendingQuerySchema = pageQuery(
  { ...LANGUAGE_FILTERS, genre: SeoSlugSchema.optional() },
  { defaultLimit: 50 },
);
export type CatalogTrendingQuery = z.infer<typeof CatalogTrendingQuerySchema>;

export const CatalogTrendingItemSchema = z.object({
  rank: z.int().min(1),
  /** Up by 5 places or more since the previous ranking (V04). */
  isRising: z.boolean(),
  series: SeriesCardSchema,
});
export type CatalogTrendingItem = z.infer<typeof CatalogTrendingItemSchema>;

/** Distinct viewers of the last 7 days (J-16). */
export const CatalogTrendingPageSchema = pageOf(CatalogTrendingItemSchema).extend({
  /** Null = never computed yet. */
  computedAt: IsoDateTimeSchema.nullable(),
});
export type CatalogTrendingPage = z.infer<typeof CatalogTrendingPageSchema>;

export const CatalogGenreSchema = CatalogGenreRefSchema.extend({
  id: IdSchema,
  seriesCount: z.int().min(0),
  /** Textless art of the genre's most popular series. */
  cover: CatalogImageSchema.nullable(),
});
export type CatalogGenre = z.infer<typeof CatalogGenreSchema>;

export const CatalogGenreListSchema = z.object({ items: z.array(CatalogGenreSchema) });
export type CatalogGenreList = z.infer<typeof CatalogGenreListSchema>;

/** Page number for crawlable links (`?page=n`, V32). Ignored when a cursor is given. */
const pageNumber = queryInt(1, 1000).optional();

export const CatalogGenreQuerySchema = pageQuery(
  { ...LISTING_FILTERS, page: pageNumber },
  { defaultLimit: 24 },
);
export type CatalogGenreQuery = z.infer<typeof CatalogGenreQuerySchema>;

/** Introduction and meta tags of the public page come from the seo domain. */
export const CatalogGenrePageSchema = SeriesListSchema.extend({
  genre: CatalogGenreSchema,
  popular: z.array(SeriesCardSchema),
  relatedGenres: z.array(CatalogGenreRefSchema),
  /** Languages with published series in this genre. */
  languages: z.array(CatalogLanguageCountSchema),
});
export type CatalogGenrePage = z.infer<typeof CatalogGenrePageSchema>;

export const CatalogCollectionSchema = z.object({
  id: IdSchema,
  slug: SeoSlugSchema,
  title: z.string(),
  subtitle: z.string().nullable(),
  /** 16:9 key art of the first series. */
  cover: CatalogImageSchema.nullable(),
  seriesCount: z.int().min(0),
  endsAt: IsoDateTimeSchema.nullable(),
});
export type CatalogCollection = z.infer<typeof CatalogCollectionSchema>;

export const CatalogCollectionListSchema = z.object({ items: z.array(CatalogCollectionSchema) });
export type CatalogCollectionList = z.infer<typeof CatalogCollectionListSchema>;

/** Without `sort` the items keep the editor's order. */
export const CatalogCollectionQuerySchema = pageQuery(
  {
    ...LANGUAGE_FILTERS,
    status: SeriesCompletionSchema.optional(),
    sort: sortBy(SORT_FIELDS, '-popularity').unwrap().optional(),
    page: pageNumber,
  },
  { defaultLimit: 24 },
);
export type CatalogCollectionQuery = z.infer<typeof CatalogCollectionQuerySchema>;

export const CatalogCollectionPageSchema = pageOf(
  z.object({
    series: SeriesCardSchema,
    /** The editor's reason to watch (V33), never the stock synopsis. Null = not written. */
    editorNote: z.string().nullable(),
  }),
).extend({
  collection: CatalogCollectionSchema.extend({ updatedAt: IsoDateTimeSchema }),
  related: z.array(CatalogCollectionSchema),
});
export type CatalogCollectionPage = z.infer<typeof CatalogCollectionPageSchema>;

export const CatalogLanguageListSchema = z.object({ items: z.array(CatalogLanguageCountSchema) });
export type CatalogLanguageList = z.infer<typeof CatalogLanguageListSchema>;

export const CatalogLanguageParamsSchema = z.object({ languageCode: LanguageCodeSchema });

/** "Dramas in Uzbek" (V34): rails for audio, subtitles, new and popular in that language. Empty rails are left out. */
export const CatalogLanguagePageSchema = z.object({
  language: CatalogLanguageCountSchema,
  rails: z.array(HomeRailSchema),
  genres: z.array(CatalogGenreRefSchema),
});
export type CatalogLanguagePage = z.infer<typeof CatalogLanguagePageSchema>;

// ---- search ------------------------------------------------------------------------------------

const searchText = text(1, 100);

export const SearchQuerySchema = pageQuery({
  ...LANGUAGE_FILTERS,
  q: searchText,
  genre: SeoSlugSchema.optional(),
  status: SeriesCompletionSchema.optional(),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultPageSchema = SeriesListSchema.extend({
  /** TITLE_PREFIX = the search index is unavailable: show "Showing title matches only" (J-16 F2). */
  matching: z.enum(['FULL', 'TITLE_PREFIX']),
  /** Popular series, filled only when nothing matched (J-16 F1). */
  fallback: z.array(SeriesCardSchema),
  /**
   * "Did you mean": the text as a found title spells it, present only when every result comes from the typing-error
   * fallback (SRCH-002). Optional, so that older clients still read the page.
   */
  suggestion: z.string().min(1).max(200).optional(),
});
export type SearchResultPage = z.infer<typeof SearchResultPageSchema>;

export const SearchSuggestQuerySchema = z.object({
  q: searchText,
  locale: LanguageCodeSchema.optional(),
  limit: queryInt(1, 10).default(8),
});
export type SearchSuggestQuery = z.infer<typeof SearchSuggestQuerySchema>;

export const SearchSuggestionsSchema = z.object({
  series: z.array(SeriesRefSchema),
  genres: z.array(CatalogGenreRefSchema),
});
export type SearchSuggestions = z.infer<typeof SearchSuggestionsSchema>;

/** Aggregated over many people, so a rare personal query never shows up here. */
export const SearchTrendingSchema = z.object({ queries: z.array(z.string()) });
export type SearchTrending = z.infer<typeof SearchTrendingSchema>;
