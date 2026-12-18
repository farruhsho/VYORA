import type {
  AdminCreateSeriesRequest,
  AdminPutSeriesTranslationRequest,
  AdminReasonRequest,
  AdminSeriesDetail,
  AdminSeriesListItem,
  AdminSeriesTranslation,
  AdminUpdateSeriesRequest,
  Page,
  RouteQuery,
  routes,
} from '@platform/contracts';
import { parseSort, permissionScope } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type Series, type SeriesTranslation } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/sqlstate';
import { MediaAssetsService } from '../media/media-assets.service';
import { AdminViews, SERIES_ROW } from './admin-views';
import { lockSeries } from './catalog.locks';
import { claimVersion, readVersion, withVersion, type EditRequest } from './edit-versions';
import { CatalogService } from './catalog.service';
import { ContentScope } from './content-scope';
import { latinSlug, shortId, shortIdNumber } from './slugs';
import { alphabetical, cutPage, inOrder, millis, sortedPage } from './sql-page';
import { pickName } from './texts';
import { hasLanguage } from './track-languages';

type ListQuery = RouteQuery<typeof routes.admin.listSeries>;
type Metadata = Pick<
  AdminUpdateSeriesRequest,
  'genreIds' | 'completion' | 'aiDisclosure' | 'posterAssetId' | 'coverAssetId' | 'ownerUserId'
>;

const SORT = {
  updatedAt: millis(Prisma.sql`s.updated_at`),
  createdAt: millis(Prisma.sql`s.created_at`),
  publishedAt: millis(Prisma.sql`s.published_at`),
  title: alphabetical(Prisma.sql`coalesce((SELECT title FROM series_translations t
    WHERE t.series_id = s.id AND t.language_code = s.original_language_code), s.slug)`),
};

export const issue = (path: string, message: string): AppError<'VALIDATION_FAILED'> =>
  new AppError('VALIDATION_FAILED', [{ path, code: 'custom', message }]);

/** Series and films in the panel. */
@Injectable()
export class SeriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly ports: PortsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly assets: MediaAssetsService,
    private readonly catalog: CatalogService,
    private readonly scope: ContentScope,
    private readonly views: AdminViews,
  ) {}

  async list(actor: UserActor, query: ListQuery): Promise<Page<AdminSeriesListItem>> {
    const { q, status, contentType, accessTier, origin, genreId, languageCode, rating, ownerId } = query;
    const where = [Prisma.sql`s.deleted_at IS NULL`, await this.scope.visible(actor)];
    if (q) {
      const part = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(Prisma.sql`(s.slug ILIKE ${part} OR EXISTS (
        SELECT 1 FROM series_translations t WHERE t.series_id = s.id AND t.title ILIKE ${part}))`);
    }
    if (status) where.push(Prisma.sql`s.status::text = ANY (${status})`);
    if (contentType) where.push(Prisma.sql`s.content_type::text = ${contentType}`);
    if (accessTier) where.push(Prisma.sql`s.access_tier::text = ${accessTier}`);
    if (origin) where.push(Prisma.sql`s.origin::text = ${origin}`);
    if (rating) where.push(Prisma.sql`s.rating::text = ANY (${rating})`);
    if (ownerId) where.push(Prisma.sql`s.owner_user_id = ${ownerId}::uuid`);
    if (genreId)
      where.push(Prisma.sql`EXISTS (
        SELECT 1 FROM series_genres sg WHERE sg.series_id = s.id AND sg.genre_id = ${genreId}::uuid)`);
    if (languageCode) where.push(hasLanguage(languageCode));
    const { field, direction } = parseSort(query.sort);
    const rows = await sortedPage(
      this.prisma,
      {
        rows: Prisma.sql`SELECT s.id, ${SORT[field]} AS value FROM series s WHERE ${Prisma.join(where, ' AND ')}`,
        type: field === 'title' ? 'text' : 'number',
        descending: direction === 'desc',
      },
      query.cursor,
      query.limit,
    );
    const { ids, nextCursor } = cutPage(rows, query.limit);
    const series = await this.prisma.series.findMany({ where: { id: { in: ids } }, include: SERIES_ROW });
    return { items: await this.views.seriesList(inOrder(ids, series)), nextCursor };
  }

  async get(actor: UserActor, seriesId: string): Promise<AdminSeriesDetail> {
    const row = await this.prisma.series.findFirst({
      where: { id: seriesId, deletedAt: null },
      include: {
        ...SERIES_ROW,
        genres: { include: { genre: { include: { translations: true } } } },
        seasons: {
          include: { _count: { select: { episodes: { where: { deletedAt: null, kind: 'EPISODE' } } } } },
          orderBy: { seasonNumber: 'asc' },
        },
        countryRatings: { orderBy: { countryCode: 'asc' } },
      },
    });
    if (!row) throw notFound('series');
    await this.scope.requireVisible(actor, row, 'series');
    const [[item], preview, staff, platformDefaultPrice] = await Promise.all([
      this.views.seriesList([row]),
      this.views.previews([row.coverAssetId]),
      this.views.staff(row.translations.map(({ reviewedById }) => reviewedById)),
      this.settings.get('access.episode_price_default_coins'),
    ]);
    const detail: AdminSeriesDetail = {
      ...item!,
      originalLanguageCode: row.originalLanguageCode,
      completion: row.completion,
      isAiGenerated: row.isAiGenerated,
      aiDisclosure: row.aiDisclosure as AdminSeriesDetail['aiDisclosure'],
      cover: preview(row.coverAssetId),
      genres: [...row.genres]
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.genre.sortOrder - b.genre.sortOrder)
        .map(({ genre }) => ({
          id: genre.id,
          slug: genre.slug,
          name: pickName(genre.translations, undefined)?.name ?? genre.slug,
        })),
      seasons: row.seasons.map(({ id, seasonNumber, title, _count }) => ({
        id,
        seasonNumber,
        title,
        episodeCount: _count.episodes,
      })),
      translations: row.translations
        .sort((a, b) => a.languageCode.localeCompare(b.languageCode))
        .map((translation) => toTranslation(translation, staff(translation.reviewedById))),
      access: {
        accessTier: row.accessTier,
        freeEpisodeCount: row.freeEpisodeCount,
        freeEpisodeCountAuto: row.freeEpisodeCountAuto,
        coinPriceDefault: row.coinPriceDefault,
        platformDefaultPrice,
        coinUnlockEnabled: row.coinUnlockEnabled,
        adUnlockEnabled: row.adUnlockEnabled,
        adUnlockScope: row.adUnlockScope as AdminSeriesDetail['access']['adUnlockScope'],
        premiumEligible: row.premiumEligible,
      },
      geo: { mode: row.geoMode, countryCodes: row.geoCountryCodes },
      countryRatings: row.countryRatings.map(({ countryCode, rating }) => ({ countryCode, rating })),
      projectId: row.productionProject?.id ?? null,
      publishedAt: isoOrNull(row.publishedAt),
      firstPublishedAt: isoOrNull(row.firstPublishedAt),
      createdAt: iso(row.createdAt),
    };
    return withVersion(detail, await readVersion(this.prisma, 'series', seriesId));
  }

  async create(actor: UserActor, request: AdminCreateSeriesRequest): Promise<AdminSeriesDetail> {
    const { contentType, originalLanguageCode, title, synopsis, tagline, rating, isAiGenerated } = request;
    const isFilm = contentType === 'FILM';
    await requireLanguage(this.prisma, originalLanguageCode);
    const ownerUserId = this.ownerOf(actor, request.ownerUserId);
    const id = await this.newId();
    const handle = request.slug ?? (latinSlug(title) || contentType.toLowerCase());
    const now = this.clock.now();
    const save = (slug: string) =>
      this.prisma.inTransaction(async (tx) => {
        await this.requireReferences(tx, actor, { ...request, ownerUserId });
        const { genreIds = [], aiDisclosure, completion, posterAssetId, coverAssetId } = request;
        await tx.series.create({
          data: {
            id,
            slug,
            contentType,
            originalLanguageCode,
            rating,
            isAiGenerated,
            ownerUserId,
            ...(completion ? { completion } : {}),
            ...(aiDisclosure ? { aiDisclosure } : {}),
            posterAssetId: posterAssetId ?? null,
            coverAssetId: coverAssetId ?? null,
            // Rises with every episode (BR-101).
            freeEpisodeCount: 0,
            freeEpisodeCountAuto: !isFilm,
            adUnlockScope: isFilm ? 'FILM' : 'EPISODE',
            createdAt: now,
            updatedAt: now,
            translations: {
              create: {
                languageCode: originalLanguageCode,
                title,
                synopsis: synopsis || null,
                tagline: tagline || null,
              },
            },
            genres: {
              create: genreIds.map((genreId, index) => ({ genreId, isPrimary: index === 0 })),
            },
          },
        });
        if (isFilm) await this.createFilmEpisode(tx, { id, originalLanguageCode, isAiGenerated, title });
        this.audit.record(tx, {
          action: 'content.series.create',
          entityType: 'series',
          entityId: id,
          after: { slug, contentType, originalLanguageCode, title, rating, ownerUserId },
        });
        this.catalog.forget(tx, null);
      });
    try {
      await save(handle);
    } catch (error) {
      if (!isUniqueViolation(error, 'slug')) throw error;
      if (request.slug) throw new AppError('UNIQUE_CONSTRAINT');
      await save(`${handle}-${shortId(id)}`);
    }
    return this.get(actor, id);
  }

  async update(
    actor: UserActor,
    seriesId: string,
    request: EditRequest<AdminUpdateSeriesRequest>,
  ): Promise<AdminSeriesDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.lockForEdit(tx, actor, seriesId);
      await claimVersion(tx, 'series', seriesId, request.expectedVersion);
      // Members of the production edit the title, but it stays with its owner.
      const isOtherOwner = request.ownerUserId !== undefined && request.ownerUserId !== before.ownerUserId;
      if (isOtherOwner && permissionScope(actor.permissions, 'content.edit') !== 'any')
        throw new AppError('FORBIDDEN', { permission: 'content.edit' });
      await this.requireReferences(tx, actor, request, before);
      // Episodes show the rating, countries and AI labels of the series, so their reviewers approved those too.
      const approved = await this.catalog.details(tx, { seriesId });
      const { contentType, rating, isAiGenerated, geo, countryRatings, genreIds } = request;
      const { completion, aiDisclosure, posterAssetId, coverAssetId, ownerUserId } = request;
      const data = {
        ...(rating === undefined ? {} : { rating }),
        ...(isAiGenerated === undefined ? {} : { isAiGenerated }),
        ...(completion === undefined ? {} : { completion }),
        ...(aiDisclosure === undefined ? {} : { aiDisclosure: aiDisclosure ?? Prisma.DbNull }),
        ...(posterAssetId === undefined ? {} : { posterAssetId }),
        ...(coverAssetId === undefined ? {} : { coverAssetId }),
        ...(ownerUserId === undefined ? {} : { ownerUserId }),
        ...(geo === undefined ? {} : { geoMode: geo.mode, geoCountryCodes: geo.countryCodes }),
      } satisfies Prisma.SeriesUncheckedUpdateInput;
      if (contentType && contentType !== before.contentType) await this.changeType(tx, before, contentType);
      // Also when only a list changes: `updatedAt` sorts the panel.
      await tx.series.update({ where: { id: seriesId }, data: { ...data, updatedAt: this.clock.now() } });
      if (genreIds) {
        await tx.seriesGenre.deleteMany({ where: { seriesId } });
        await tx.seriesGenre.createMany({
          data: genreIds.map((genreId, index) => ({ seriesId, genreId, isPrimary: index === 0 })),
        });
      }
      if (countryRatings) {
        await tx.seriesCountryRating.deleteMany({ where: { seriesId } });
        await tx.seriesCountryRating.createMany({
          data: countryRatings.map((country) => ({ seriesId, ...country })),
        });
      }
      await this.catalog.detailsChanged(tx, approved);
      this.audit.record(tx, {
        action: 'content.series.update',
        entityType: 'series',
        entityId: seriesId,
        before: Object.fromEntries(
          Object.keys(data).map((key) => [key, (before as never)[key] ?? null]),
        ) as Prisma.InputJsonObject,
        after: request as Prisma.InputJsonObject,
      });
      this.catalog.forget(tx, seriesId);
    });
    return this.get(actor, seriesId);
  }

  async putTranslation(
    actor: UserActor,
    seriesId: string,
    languageCode: string,
    { title, synopsis, tagline, reviewState }: AdminPutSeriesTranslationRequest,
  ): Promise<AdminSeriesTranslation> {
    const saved = await this.prisma.inTransaction(async (tx) => {
      await this.lockForEdit(tx, actor, seriesId);
      await requireLanguage(tx, languageCode);
      const key = { seriesId_languageCode: { seriesId, languageCode } };
      const before = await tx.seriesTranslation.findUnique({ where: key });
      const isApproved = reviewState === 'APPROVED';
      const data = {
        title,
        synopsis: synopsis || null,
        tagline: tagline || null,
        reviewState,
        // A person wrote or checked it.
        isMachineTranslated: before?.isMachineTranslated === true && before.title === title && !isApproved,
        reviewedById: isApproved ? actor.userId : null,
        reviewedAt: isApproved ? this.clock.now() : null,
      };
      const translation = await tx.seriesTranslation.upsert({
        where: key,
        create: { seriesId, languageCode, ...data },
        update: data,
      });
      await tx.series.update({ where: { id: seriesId }, data: { updatedAt: this.clock.now() } });
      this.audit.record(tx, {
        action: 'content.series.translate',
        entityType: 'series',
        entityId: seriesId,
        ...(before ? { before: { languageCode, title: before.title, reviewState: before.reviewState } } : {}),
        after: { languageCode, title, reviewState },
      });
      this.catalog.forget(tx, seriesId);
      return translation;
    });
    const staff = await this.views.staff([saved.reviewedById]);
    return toTranslation(saved, staff(saved.reviewedById));
  }

  /** It needs one published episode, a poster and a synopsis. A rating is always there. */
  async publish(actor: UserActor, seriesId: string): Promise<AdminSeriesDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const series = await this.lock(tx, seriesId);
      if (series.status !== 'DRAFT' && series.status !== 'UNPUBLISHED')
        throw new AppError('INVALID_STATE', { currentState: series.status });
      if (series.publishedEpisodeCount === 0)
        throw new AppError('GATE_NOT_PASSED', { gate: 'G8_PUBLICATION' });
      const original = await tx.seriesTranslation.findUnique({
        where: {
          seriesId_languageCode: { seriesId, languageCode: series.originalLanguageCode },
        },
      });
      const missing = [
        ...(series.posterAssetId
          ? []
          : [{ path: 'posterAssetId', message: 'A public title needs a poster' }]),
        ...(original?.synopsis ? [] : [{ path: 'synopsis', message: 'A public title needs a synopsis' }]),
      ];
      if (missing.length > 0)
        throw new AppError(
          'VALIDATION_FAILED',
          missing.map((item) => ({ ...item, code: 'custom' })),
        );
      const now = this.clock.now();
      await tx.series.update({
        where: { id: seriesId },
        data: {
          status: 'PUBLISHED',
          publishedAt: now,
          firstPublishedAt: series.firstPublishedAt ?? now,
        },
      });
      await tx.seriesTranslation.updateMany({
        where: { seriesId, OR: [{ languageCode: series.originalLanguageCode }, { reviewState: 'APPROVED' }] },
        data: { reviewState: 'PUBLISHED' },
      });
      this.audit.record(tx, {
        action: 'content.series.publish',
        entityType: 'series',
        entityId: seriesId,
        before: { status: series.status },
        after: { status: 'PUBLISHED' },
      });
      this.catalog.forget(tx, seriesId);
    });
    return this.get(actor, seriesId);
  }

  /** The episodes keep their own state, so publishing the series again brings back what was there. */
  async unpublish(
    actor: UserActor,
    seriesId: string,
    reason: AdminReasonRequest,
  ): Promise<AdminSeriesDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const { status } = await this.lock(tx, seriesId);
      if (status !== 'PUBLISHED') throw new AppError('INVALID_STATE', { currentState: status });
      await tx.series.update({ where: { id: seriesId }, data: { status: 'UNPUBLISHED' } });
      this.audit.record(tx, {
        action: 'content.series.unpublish',
        entityType: 'series',
        entityId: seriesId,
        before: { status },
        after: { status: 'UNPUBLISHED' },
        ...reason,
      });
      this.catalog.forget(tx, seriesId);
    });
    return this.get(actor, seriesId);
  }

  async delete(actor: UserActor, seriesId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const series = await this.lockForEdit(tx, actor, seriesId);
      const used = await tx.series.findFirst({
        where: {
          id: seriesId,
          OR: [
            { productionProject: { isNot: null } },
            { episodes: { some: { firstPublishedAt: { not: null } } } },
          ],
        },
        select: { id: true },
      });
      if (series.status !== 'DRAFT' || series.firstPublishedAt || used)
        throw new AppError('INVALID_STATE', { currentState: used ? 'IN_USE' : series.status });
      const deletedAt = this.clock.now();
      await tx.episode.updateMany({ where: { seriesId, deletedAt: null }, data: { deletedAt } });
      await tx.collectionItem.deleteMany({ where: { seriesId } });
      await tx.series.update({
        where: { id: seriesId },
        // The handle is unique, and somebody may want it for the next attempt.
        data: { deletedAt, slug: `deleted-${seriesId}` },
      });
      this.audit.record(tx, {
        action: 'content.series.delete',
        entityType: 'series',
        entityId: seriesId,
        before: { slug: series.slug, status: series.status },
      });
      this.catalog.forget(tx, seriesId);
    });
  }

  private async lock(tx: Tx, seriesId: string): Promise<Series> {
    const series = await lockSeries(tx, seriesId);
    if (!series) throw notFound('series');
    return series;
  }

  private async lockForEdit(tx: Tx, actor: UserActor, seriesId: string): Promise<Series> {
    const series = await this.lock(tx, seriesId);
    const productionProject = await tx.productionProject.findUnique({
      where: { seriesId },
      select: { id: true },
    });
    await this.scope.requireEdit(actor, { ...series, productionProject }, 'series');
    if (series.status === 'REMOVED') throw new AppError('INVALID_STATE', { currentState: series.status });
    return series;
  }

  /** A creator makes series for himself. Staff may name any owner. */
  private ownerOf(actor: UserActor, ownerUserId: string | null | undefined): string | null {
    if (permissionScope(actor.permissions, 'content.edit') === 'any') return ownerUserId ?? null;
    if (ownerUserId !== undefined && ownerUserId !== actor.userId)
      throw new AppError('FORBIDDEN', { permission: 'content.edit' });
    return actor.userId;
  }

  /** Pictures only from the files that this person may reach, except those that the title already shows. */
  private async requireReferences(
    tx: Tx,
    actor: UserActor,
    metadata: Metadata,
    current?: Pick<Series, 'posterAssetId' | 'coverAssetId'>,
  ): Promise<void> {
    const { genreIds, posterAssetId, coverAssetId, ownerUserId } = metadata;
    if (genreIds && genreIds.length > 0) {
      if ((await tx.genre.count({ where: { id: { in: genreIds } } })) !== genreIds.length)
        throw issue('body.genreIds', 'Every genre must exist and may appear once');
    }
    for (const [path, assetId, before] of [
      ['body.posterAssetId', posterAssetId, current?.posterAssetId],
      ['body.coverAssetId', coverAssetId, current?.coverAssetId],
    ] as const) {
      if (!assetId || assetId === before) continue;
      await this.assets.requireAccess(actor, assetId, ['content.edit']);
      const asset = await this.assets.requireReady(assetId, tx);
      if (asset.kind !== 'IMAGE') throw issue(path, 'This file is not a picture');
    }
    if (ownerUserId) {
      const people = await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs([ownerUserId]);
      if (!people.has(ownerUserId)) throw issue('body.ownerUserId', 'This person does not exist');
    }
  }

  /** BR-113: what one ad opens and how many episodes are free follow from the type. */
  private async changeType(
    tx: Tx,
    series: Series,
    contentType: AdminUpdateSeriesRequest['contentType'],
  ): Promise<void> {
    if (series.firstPublishedAt) throw new AppError('INVALID_STATE', { currentState: series.status });
    if (contentType === 'SERIES') {
      await tx.series.update({
        where: { id: series.id },
        data: { contentType, adUnlockScope: 'EPISODE', freeEpisodeCountAuto: true },
      });
      await this.catalog.followFreeCount(tx, series.id);
      return;
    }
    const episodes = await tx.episode.findMany({
      where: { seriesId: series.id, kind: 'EPISODE' },
      select: { seasonNumber: true, episodeNumber: true },
    });
    // The database counts deleted drafts too.
    if (episodes.some(({ seasonNumber, episodeNumber }) => seasonNumber !== 1 || episodeNumber !== 1))
      throw new AppError('INVALID_STATE', { currentState: 'HAS_EPISODES' });
    await tx.series.update({
      where: { id: series.id },
      data: { contentType: 'FILM', adUnlockScope: 'FILM', freeEpisodeCount: 0, freeEpisodeCountAuto: false },
    });
    if (episodes.length === 0) {
      const { originalLanguageCode, isAiGenerated, id } = series;
      const text = await tx.seriesTranslation.findUnique({
        where: { seriesId_languageCode: { seriesId: id, languageCode: originalLanguageCode } },
      });
      const title = text?.title ?? series.slug;
      await this.createFilmEpisode(tx, { id, originalLanguageCode, isAiGenerated, title });
    }
  }

  private async createFilmEpisode(
    tx: Tx,
    film: { id: string; originalLanguageCode: string; isAiGenerated: boolean; title: string },
  ): Promise<void> {
    const { originalLanguageCode, isAiGenerated, title } = film;
    const season = await tx.season.upsert({
      where: { seriesId_seasonNumber: { seriesId: film.id, seasonNumber: 1 } },
      create: { seriesId: film.id, seasonNumber: 1 },
      update: {},
    });
    const id = this.crypto.newId();
    await tx.episode.create({
      data: {
        id,
        seriesId: film.id,
        seasonId: season.id,
        seasonNumber: 1,
        episodeNumber: 1,
        sequenceIndex: 1,
        originalLanguageCode,
        isAiGenerated,
        translations: { create: { languageCode: originalLanguageCode, title } },
      },
    });
    this.audit.record(tx, {
      action: 'content.episode.create',
      entityType: 'episode',
      entityId: id,
      after: { seriesId: film.id, kind: 'EPISODE', seasonNumber: 1, episodeNumber: 1, title },
    });
  }

  /** The public address names a series by the last 30 bits of its id, so they must be free. */
  private async newId(): Promise<string> {
    for (;;) {
      const id = this.crypto.newId();
      const taken = await this.prisma.$queryRaw<unknown[]>`
        SELECT 1 FROM series
        WHERE (('x' || right(id::text, 8))::bit(32)::bigint & 1073741823) = ${shortIdNumber(id)} LIMIT 1`;
      if (taken.length === 0) return id;
    }
  }
}

export async function requireLanguage(db: Tx, languageCode: string): Promise<void> {
  const language = await db.language.findFirst({
    where: { code: languageCode, enabled: true, isContentLanguage: true },
    select: { code: true },
  });
  if (!language) throw new AppError('LANGUAGE_NOT_SUPPORTED', { languageCode });
}

const toTranslation = (
  row: SeriesTranslation,
  reviewedBy: AdminSeriesTranslation['reviewedBy'],
): AdminSeriesTranslation => ({
  languageCode: row.languageCode,
  reviewState: row.reviewState,
  isMachineTranslated: row.isMachineTranslated,
  title: row.title,
  synopsis: row.synopsis,
  tagline: row.tagline,
  reviewedBy,
  reviewedAt: isoOrNull(row.reviewedAt),
});
