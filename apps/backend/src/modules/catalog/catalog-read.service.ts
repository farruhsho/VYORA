import type { ContentType } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaAssetsService } from '../media/media-assets.service';
import { CATALOG_TAG, seriesTag } from './catalog.service';
import { disclosureOf } from './episode-details';
import type {
  CollectionView,
  EpisodeView,
  GenreView,
  HomeRailView,
  ImageView,
  LanguageView,
  SeriesView,
} from './catalog.types';
import { HomeRailsService } from './home-rails.service';
import { publicSlug, shortIdNumberOf } from './slugs';
import { alphabetical, cutPage, millis, sortedPage } from './sql-page';
import { MAX_FUZZY_TITLES, searchPhrase, type FuzzyTitle } from './search-text';
import { pickName, pickText } from './texts';
import {
  countSeriesByLanguage,
  hasLanguage,
  languagesOfSeries,
  type SeriesLanguages,
} from './track-languages';

export interface PublishedSeriesQuery {
  genreSlug?: string | undefined;
  collectionSlug?: string | undefined;
  languageCode?: string | undefined;
  contentType?: ContentType | undefined;
  sort: 'NEW' | 'TITLE';
  cursor: string | null;
  limit: number;
  locale: string;
}

/** Below the bound of 60 seconds for everything that is taken offline (J-48). */
const TTL_SECONDS = 30;
/** Finds a word of five letters with one wrong. Lower values find words that only share a syllable. */
const TYPING_ERROR_SIMILARITY = 0.4;

/** Tiers of a match are this far apart, so that the trigram similarity (0 to 1) only orders titles inside a tier. */
const TIER = 10;
/** Taglines and synopses are long: a text of one or two letters is in almost all of them. */
const MIN_TEXT_SEARCH = 3;
/**
 * The words of a title, folded: small letters for every alphabet whatever the locale of the database, «ё» as «е»,
 * and anything but a letter or a digit as one space (the same as `wordsOf` in JavaScript), with a space at each end.
 * The ICU collation lets `[:alnum:]` know every alphabet even when the database runs under the C locale.
 *
 * Written out with constants only: the trigram index `ix_series_translations_title_words_trgm`
 * (prisma/sql/005_search.sql) is built on exactly this expression, and PostgreSQL uses it only when the query repeats
 * it as it is. Change one, change both in a migration.
 */
const TITLE_WORDS = Prisma.raw(
  `(' ' || btrim(regexp_replace(translate(lower(t.title COLLATE "und-x-icu"), 'ё', 'е'), '[^[:alnum:]]+', ' ', 'g')) || ' ')`,
);
/** Tagline and synopsis, folded the same way; `ix_series_translations_text_trgm` is built on this expression. */
const TITLE_TEXT = Prisma.raw(
  `translate(lower((coalesce(t.tagline, '') || ' ' || coalesce(t.synopsis, '')) COLLATE "und-x-icu"), 'ё', 'е')`,
);

/** A public series has something to watch. */
const PUBLIC_SERIES = Prisma.sql`s.status = 'PUBLISHED' AND s.deleted_at IS NULL AND s.published_episode_count > 0`;

const SERIES = {
  translations: true,
  genres: { include: { genre: { include: { translations: true } } } },
  countryRatings: true,
  episodes: {
    where: {
      deletedAt: null,
      OR: [{ kind: 'TRAILER', status: 'PUBLISHED' }, { status: 'SCHEDULED' }],
    },
    include: { translations: true },
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
  },
} satisfies Prisma.SeriesInclude;
type SeriesRow = Prisma.SeriesGetPayload<{ include: typeof SERIES }>;
type EpisodeRow = Prisma.EpisodeGetPayload<{ include: { translations: true } }>;

/** What viewers may see of the catalogue: public titles only. Region and rating of a viewer are checked by the caller. */
@Injectable()
export class CatalogReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly assets: MediaAssetsService,
    private readonly rails: HomeRailsService,
  ) {}

  /**
   * `slug` can be the internal handle or any public slug: the short id at its end decides (NAVIGATION 5.1). Without a
   * locale the texts are in the original language.
   */
  async seriesBySlug(slug: string, locale?: string): Promise<SeriesView | null> {
    const id = await this.cache.wrap(
      `series-slug:${slug}`,
      TTL_SECONDS,
      async () => ({ id: await this.findSlug(slug) }),
      [CATALOG_TAG],
    );
    if (id.id === null) return null;
    return (await this.series([id.id], locale)).get(id.id) ?? null;
  }

  seriesByIds(ids: readonly string[], locale: string): Promise<Map<string, SeriesView>> {
    return this.series(ids, locale);
  }

  async publishedSeries(
    q: PublishedSeriesQuery,
  ): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    const { genreSlug, collectionSlug, languageCode, contentType, locale, limit } = q;
    const now = this.clock.now();
    const conditions = [PUBLIC_SERIES];
    if (contentType) conditions.push(Prisma.sql`s.content_type = ${contentType}::content_type`);
    if (languageCode) conditions.push(hasLanguage(languageCode));
    if (genreSlug)
      conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM series_genres sg JOIN genres g ON g.id = sg.genre_id
        WHERE sg.series_id = s.id AND g.slug = ${genreSlug} AND g.is_active)`);
    if (collectionSlug)
      conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM collection_items ci JOIN collections c ON c.id = ci.collection_id
        WHERE ci.series_id = s.id AND c.slug = ${collectionSlug} AND c.is_active
          AND (c.starts_at IS NULL OR c.starts_at <= ${now}) AND (c.ends_at IS NULL OR c.ends_at > ${now}))`);
    const isNew = q.sort === 'NEW';
    const title = Prisma.sql`coalesce(
      (SELECT title FROM series_translations t WHERE t.series_id = s.id AND t.language_code = ${locale}
         AND (t.review_state IN ('APPROVED', 'PUBLISHED') OR t.language_code = s.original_language_code)),
      (SELECT title FROM series_translations t WHERE t.series_id = s.id AND t.language_code = s.original_language_code),
      s.slug)`;
    const value = isNew ? millis(Prisma.sql`s.latest_episode_published_at`) : alphabetical(title);
    const rows = await sortedPage(
      this.prisma,
      {
        rows: Prisma.sql`SELECT s.id, ${value} AS value FROM series s WHERE ${Prisma.join(conditions, ' AND ')}`,
        type: isNew ? 'number' : 'text',
        descending: isNew,
      },
      q.cursor,
      limit,
    );
    return this.page(rows, limit, locale);
  }

  /**
   * Titles that contain the text or nearly contain it, in every language that viewers see: a person may remember the
   * original title or the translated one. Capital and small letters, and «ё» and «е», are equal. The exact title
   * comes first, then a title with the text as whole words, then one with a word that begins with it, then the text
   * inside a word, then the tagline or synopsis, then typing errors that the trigram index finds. `strictIds` are the
   * found titles that really contain the text (everything but those typing errors), `titleIds` those of them whose
   * title contains it (not only the tagline or synopsis).
   */
  async searchTitles(q: {
    text: string;
    locale: string;
    cursor: string | null;
    limit: number;
  }): Promise<{ items: SeriesView[]; nextCursor: string | null; strictIds: string[]; titleIds: string[] }> {
    const phrase = searchPhrase(q.text);
    if (phrase === '') return { items: [], nextCursor: null, strictIds: [], titleIds: [] };
    const like = (text: string) => text.replace(/[\\%_]/g, '\\$&');
    const inside = `%${like(phrase)}%`;
    const whole = `% ${like(phrase)} %`;
    const beginning = `% ${like(phrase)}%`;
    // Every condition of WHERE can use a trigram index, so a search reads the matching titles, not every title.
    const inText =
      phrase.length >= MIN_TEXT_SEARCH ? Prisma.sql`${TITLE_TEXT} LIKE ${inside}` : Prisma.sql`false`;
    const found = Prisma.sql`
      SELECT id, max(round((tier * ${TIER} + word_similarity(${phrase}, words))::numeric, 4))::float8 AS value
      FROM (
        SELECT s.id, ${TITLE_WORDS} AS words,
          CASE WHEN ${TITLE_WORDS} = ${` ${phrase} `} THEN 5
               WHEN ${TITLE_WORDS} LIKE ${whole} THEN 4
               WHEN ${TITLE_WORDS} LIKE ${beginning} THEN 3
               WHEN ${TITLE_WORDS} LIKE ${inside} THEN 2
               WHEN ${inText} THEN 1
               ELSE 0 END AS tier
        FROM series_translations t JOIN series s ON s.id = t.series_id
        WHERE (${TITLE_WORDS} LIKE ${inside} OR ${phrase} <% ${TITLE_WORDS} OR ${inText})
          AND (t.review_state IN ('APPROVED', 'PUBLISHED') OR t.language_code = s.original_language_code)
          AND ${PUBLIC_SERIES}
      ) scored
      GROUP BY id`;
    // The operator `<%` reads its threshold from a setting of the transaction.
    const [, rows] = await this.prisma.$transaction([
      this.prisma
        .$executeRaw`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(TYPING_ERROR_SIMILARITY)}, true)`,
      sortedPage(this.prisma, { rows: found, type: 'number', descending: true }, q.cursor, q.limit),
    ]);
    const page = await this.page(rows, q.limit, q.locale);
    const tierOf = new Map(rows.map(({ id, value }) => [id, Math.floor(Number(value) / TIER)]));
    const ids = page.items.map(({ id }) => id);
    return {
      ...page,
      strictIds: ids.filter((id) => (tierOf.get(id) ?? 0) >= 1),
      titleIds: ids.filter((id) => (tierOf.get(id) ?? 0) >= 2),
    };
  }

  /**
   * Every title that viewers may see, in every approved language, for the typing-error fallback of the search. At
   * most `MAX_FUZZY_TITLES`; the caller still checks region, age and languages of the viewer.
   */
  publicTitles(): Promise<FuzzyTitle[]> {
    return this.cache.wrap(
      'public-titles',
      TTL_SECONDS,
      () =>
        this.prisma.$queryRaw<FuzzyTitle[]>`
          SELECT s.id AS "seriesId", t.title
          FROM series_translations t JOIN series s ON s.id = t.series_id
          WHERE (t.review_state IN ('APPROVED', 'PUBLISHED') OR t.language_code = s.original_language_code)
            AND ${PUBLIC_SERIES}
          ORDER BY s.latest_episode_published_at DESC NULLS LAST, s.id, t.language_code
          LIMIT ${MAX_FUZZY_TITLES}`,
      [CATALOG_TAG],
    );
  }

  /** Published episodes by their position in the series, both ends included. */
  async episodesOf(
    seriesId: string,
    range: { from: number; to: number },
    locale: string,
  ): Promise<EpisodeView[]> {
    const rows = await this.prisma.episode.findMany({
      where: {
        seriesId,
        kind: 'EPISODE',
        status: 'PUBLISHED',
        deletedAt: null,
        sequenceIndex: { gte: range.from, lte: range.to },
        series: { status: 'PUBLISHED', deletedAt: null },
      },
      include: { translations: true },
      orderBy: { sequenceIndex: 'asc' },
    });
    const images = await this.images(rows.map(({ posterAssetId }) => posterAssetId));
    return rows.map((row) => toEpisodeView(row, images, locale));
  }

  /** Published episodes and trailers. Unknown and hidden ids are missing in the answer. */
  async episodesByIds(ids: readonly string[], locale: string): Promise<Map<string, EpisodeView>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.episode.findMany({
      where: {
        id: { in: [...new Set(ids)] },
        status: 'PUBLISHED',
        deletedAt: null,
        series: { status: 'PUBLISHED', deletedAt: null },
      },
      include: { translations: true },
    });
    const images = await this.images(rows.map(({ posterAssetId }) => posterAssetId));
    return new Map(rows.map((row) => [row.id, toEpisodeView(row, images, locale)]));
  }

  genres(locale: string): Promise<GenreView[]> {
    return this.cache.wrap(
      `genres:${locale}`,
      TTL_SECONDS,
      async () => {
        const genres = await this.prisma.genre.findMany({
          where: { isActive: true },
          include: {
            translations: true,
            _count: { select: { series: { where: { series: PUBLIC_SERIES_WHERE } } } },
          },
          orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
        });
        return genres.map(({ id, slug, translations, _count }) => ({
          id,
          slug,
          name: pickName(translations, locale)?.name ?? slug,
          seriesCount: _count.series,
        }));
      },
      [CATALOG_TAG],
    );
  }

  /** Collections that are switched on and inside their time window. */
  async collections(locale: string): Promise<CollectionView[]> {
    const now = this.clock.now();
    const collections = await this.cache.wrap(
      'collections',
      TTL_SECONDS,
      () =>
        this.prisma.collection.findMany({
          where: { isActive: true },
          include: {
            translations: true,
            items: {
              where: { series: PUBLIC_SERIES_WHERE },
              select: { seriesId: true },
              orderBy: { position: 'asc' },
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        }),
      [CATALOG_TAG],
    );
    return collections
      .filter(
        ({ startsAt, endsAt }) => (startsAt === null || startsAt <= now) && (endsAt === null || endsAt > now),
      )
      .map(({ id, slug, kind, countryCodes, translations, items }) => {
        const text = pickName(translations, locale);
        return {
          id,
          slug,
          kind,
          title: text?.title ?? slug,
          subtitle: text?.subtitle ?? null,
          textLanguage: text?.languageCode ?? locale,
          isTextMachineTranslated: false,
          countryCodes,
          seriesIds: items.map(({ seriesId }) => seriesId),
        };
      });
  }

  /** Rails that are switched on. One whose collection or genre is gone, hidden or empty is left out. */
  async homeRails(locale: string): Promise<HomeRailView[]> {
    const [{ rails }, collections, genres] = await Promise.all([
      this.cache.wrap('home-rails', TTL_SECONDS, () => this.rails.read(), [CATALOG_TAG]),
      this.collections(locale),
      this.genres(locale),
    ]);
    const views: HomeRailView[] = [];
    for (const rail of rails) {
      if (!rail.isEnabled) continue;
      const rule = { audience: rail.audience, countryCodes: rail.countryCodes };
      if (rail.source === 'SYSTEM') {
        views.push({ source: 'SYSTEM', key: rail.key, ...rule });
      } else if (rail.source === 'COLLECTION') {
        const collection = collections.find(({ id }) => id === rail.collectionId);
        if (collection && collection.seriesIds.length > 0)
          views.push({ source: 'COLLECTION', collection, ...rule });
      } else {
        const genre = genres.find(({ id }) => id === rail.genreId);
        if (genre && genre.seriesCount > 0) views.push({ source: 'GENRE', genre, ...rule });
      }
    }
    return views;
  }

  /** Enabled languages with the number of published series that have tracks in them. */
  languages(): Promise<LanguageView[]> {
    return this.cache.wrap(
      'content-languages',
      TTL_SECONDS,
      async () => {
        const [languages, counts] = await Promise.all([
          this.prisma.language.findMany({
            where: { enabled: true },
            orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
          }),
          countSeriesByLanguage(this.prisma),
        ]);
        return languages.map(({ code, nativeName, englishName, direction, isUiLocale }) => ({
          code,
          nativeName,
          englishName,
          direction,
          isUiLanguage: isUiLocale,
          audioSeriesCount: counts.get(code)?.audio ?? 0,
          subtitleSeriesCount: counts.get(code)?.subtitles ?? 0,
        }));
      },
      [CATALOG_TAG],
    );
  }

  private async findSlug(slug: string): Promise<string | null> {
    const exact = await this.prisma.series.findFirst({
      where: { slug, status: 'PUBLISHED', deletedAt: null },
      select: { id: true },
    });
    if (exact) return exact.id;
    const number = shortIdNumberOf(slug);
    if (number === null) return null;
    const [row] = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM series s
      WHERE (('x' || right(s.id::text, 8))::bit(32)::bigint & 1073741823) = ${number}
        AND s.status = 'PUBLISHED' AND s.deleted_at IS NULL
      LIMIT 1`;
    return row?.id ?? null;
  }

  private async page(
    rows: readonly { id: string; value: string | number }[],
    limit: number,
    locale: string,
  ): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    const { ids, nextCursor } = cutPage(rows, limit);
    const views = await this.series(ids, locale);
    return { items: ids.flatMap((id) => views.get(id) ?? []), nextCursor };
  }

  private async series(ids: readonly string[], locale?: string): Promise<Map<string, SeriesView>> {
    const key = (id: string) => `series:${id}:${locale ?? '-'}`;
    const found = new Map<string, SeriesView>();
    const missing: string[] = [];
    for (const id of new Set(ids)) {
      const cached = await this.cache.get<SeriesView>(key(id));
      if (cached) found.set(id, cached);
      else missing.push(id);
    }
    if (missing.length === 0) return found;
    const [rows, languages] = await Promise.all([
      this.prisma.series.findMany({
        where: { id: { in: missing }, status: 'PUBLISHED', deletedAt: null },
        include: SERIES,
      }),
      languagesOfSeries(this.prisma, missing),
    ]);
    const images = await this.images(
      rows.flatMap(({ posterAssetId, coverAssetId, episodes }) => [
        posterAssetId,
        coverAssetId,
        ...episodes.map((episode) => episode.posterAssetId),
      ]),
    );
    for (const row of rows) {
      const view = toSeriesView(row, languages.get(row.id), images, locale);
      found.set(row.id, view);
      await this.cache.set(key(row.id), view, TTL_SECONDS, [seriesTag(row.id)]);
    }
    return found;
  }

  private images(ids: readonly (string | null)[]): Promise<Map<string, ImageView>> {
    const known = ids.filter((id): id is string => id !== null);
    return known.length > 0 ? this.assets.images(known) : Promise.resolve(new Map<string, ImageView>());
  }
}

const PUBLIC_SERIES_WHERE = {
  status: 'PUBLISHED',
  deletedAt: null,
  publishedEpisodeCount: { gt: 0 },
} satisfies Prisma.SeriesWhereInput;

type Images = Map<string, ImageView>;
const imageOf = (images: Images, id: string | null) => (id === null ? null : (images.get(id) ?? null));

function toSeriesView(
  row: SeriesRow,
  languages: SeriesLanguages = { audio: [], subtitles: [] },
  images: Images,
  locale: string | undefined,
): SeriesView {
  const original = row.originalLanguageCode;
  const text = pickText(row.translations, original, locale);
  const title = text?.title ?? row.slug;
  const genres = row.genres
    .filter(({ genre }) => genre.isActive)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.genre.sortOrder - b.genre.sortOrder);
  const trailer = row.episodes.find(({ kind, status }) => kind === 'TRAILER' && status === 'PUBLISHED');
  const next = row.episodes
    .filter(
      ({ kind, status, publishAt }) => kind === 'EPISODE' && status === 'SCHEDULED' && publishAt !== null,
    )
    .map(({ publishAt }) => publishAt!)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  return {
    id: row.id,
    handle: row.slug,
    slug: publicSlug(title, row.id),
    contentType: row.contentType,
    title,
    synopsis: text?.synopsis ?? null,
    tagline: text?.tagline ?? null,
    textLanguage: text?.languageCode ?? original,
    isTextMachineTranslated: text?.isMachineTranslated ?? false,
    originalLanguage: original,
    poster: imageOf(images, row.posterAssetId),
    cover: imageOf(images, row.coverAssetId),
    genres: genres.map(({ genre }) => ({
      id: genre.id,
      slug: genre.slug,
      name: pickName(genre.translations, locale)?.name ?? genre.slug,
    })),
    rating: row.rating,
    countryRatings: Object.fromEntries(
      row.countryRatings.map(({ countryCode, rating }) => [countryCode, rating]),
    ),
    geo: { mode: row.geoMode, countries: row.geoCountryCodes },
    completion: row.completion,
    accessTier: row.accessTier,
    freeEpisodeCount: row.freeEpisodeCount,
    premiumEligible: row.premiumEligible,
    isAiGenerated: row.isAiGenerated,
    aiDisclosure: disclosureOf(row.aiDisclosure),
    publishedEpisodeCount: row.publishedEpisodeCount,
    audioLanguages: languages.audio
      .map((language) => ({ ...language, isOriginal: language.code === original }))
      .sort((a, b) => Number(b.isOriginal) - Number(a.isOriginal)),
    subtitleLanguages: [...languages.subtitles].sort(
      (a, b) => Number(b.code === original) - Number(a.code === original),
    ),
    trailer: trailer
      ? {
          episodeId: trailer.id,
          title: pickText(trailer.translations, trailer.originalLanguageCode, locale)?.title ?? null,
          durationMs: trailer.durationMs,
          poster: imageOf(images, trailer.posterAssetId),
          publishedAt: trailer.publishedAt!,
        }
      : null,
    likeCount: row.likeCount,
    favoriteCount: row.favoriteCount,
    followCount: row.followCount,
    publishedAt: row.publishedAt!,
    latestEpisodePublishedAt: row.latestEpisodePublishedAt,
    nextEpisodeAt: next ?? null,
  };
}

function toEpisodeView(row: EpisodeRow, images: Images, locale: string): EpisodeView {
  const text = pickText(row.translations, row.originalLanguageCode, locale);
  return {
    id: row.id,
    seriesId: row.seriesId,
    kind: row.kind,
    seasonNumber: row.seasonNumber,
    episodeNumber: row.episodeNumber,
    number: row.sequenceIndex,
    title: text?.title ?? null,
    synopsis: text?.synopsis ?? null,
    textLanguage: text?.languageCode ?? row.originalLanguageCode,
    isTextMachineTranslated: text?.isMachineTranslated ?? false,
    durationMs: row.durationMs,
    thumbnail: imageOf(images, row.posterAssetId),
    isAiGenerated: row.isAiGenerated,
    likeCount: row.likeCount,
    publishedAt: row.publishedAt!,
  };
}
