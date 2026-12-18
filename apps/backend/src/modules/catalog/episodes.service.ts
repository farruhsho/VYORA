import {
  parseSort,
  type AdminCreateEpisodeRequest,
  type AdminEpisodeDetail,
  type AdminEpisodeListItem,
  type AdminEpisodeTranslation,
  type AdminPutEpisodeTranslationRequest,
  type AdminReasonRequest,
  type AdminUpdateEpisodeRequest,
  type Page,
  type PermissionName,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { PortsService } from '../../kernel/ports/ports';
import { iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { ASSET_RIGHTS, type AssetRightsPort } from '../media/media.types';
import { QcService } from '../media/qc.service';
import { AdminViews, EPISODE_ROW, accessFilter } from './admin-views';
import { lockEpisode, lockSeries, type LockedEpisode } from './catalog.locks';
import { claimVersion, readVersion, withVersion, type EditRequest } from './edit-versions';
import { CatalogService } from './catalog.service';
import { ContentScope, holdsAll } from './content-scope';
import { renumber } from './sequence';
import { requireLanguage } from './series.service';
import { cutPage, inOrder, millis, sortedPage } from './sql-page';

type ListQuery = RouteQuery<typeof routes.admin.listEpisodes>;

const SORT = {
  updatedAt: millis(Prisma.sql`e.updated_at`),
  publishAt: millis(Prisma.sql`e.publish_at`),
  sequenceIndex: Prisma.sql`coalesce(e.sequence_index, 0)::float8`,
};
/** Numbers of people end at 10,000. The rows of deleted drafts move above them, because the numbers are unique. */
const DELETED_NUMBERS = 1_000_000;

/** Episodes and trailers in the panel. The decisions about publication are in `modules/studio/publication`. */
@Injectable()
export class EpisodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly ports: PortsService,
    private readonly audit: AuditService,
    private readonly qc: QcService,
    private readonly catalog: CatalogService,
    private readonly scope: ContentScope,
    private readonly views: AdminViews,
  ) {}

  async list(actor: UserActor, query: ListQuery): Promise<Page<AdminEpisodeListItem>> {
    const { q, seriesId, kind, status, access, processing, languageCode } = query;
    const where = [
      Prisma.sql`e.deleted_at IS NULL AND s.deleted_at IS NULL`,
      await this.scope.visible(actor),
    ];
    if (q) {
      const part = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(Prisma.sql`(EXISTS (
          SELECT 1 FROM episode_translations t WHERE t.episode_id = e.id AND t.title ILIKE ${part})
        OR EXISTS (SELECT 1 FROM series_translations t WHERE t.series_id = s.id AND t.title ILIKE ${part}))`);
    }
    if (seriesId) where.push(Prisma.sql`e.series_id = ${seriesId}::uuid`);
    if (kind) where.push(Prisma.sql`e.kind::text = ${kind}`);
    if (status) where.push(Prisma.sql`e.status::text = ANY (${status})`);
    if (access) where.push(accessFilter(access));
    if (processing)
      where.push(Prisma.sql`(SELECT v.status::text FROM video_assets v WHERE v.episode_id = e.id
        ORDER BY v.encode_version DESC LIMIT 1) = ANY (${processing})`);
    if (languageCode)
      where.push(Prisma.sql`(EXISTS (SELECT 1 FROM audio_tracks t
          WHERE t.episode_id = e.id AND t.state = 'PUBLISHED' AND t.language_code = ${languageCode})
        OR EXISTS (SELECT 1 FROM subtitle_tracks t
          WHERE t.episode_id = e.id AND t.state = 'PUBLISHED' AND t.language_code = ${languageCode}))`);
    const { field, direction } = parseSort(query.sort);
    const rows = await sortedPage(
      this.prisma,
      {
        rows: Prisma.sql`SELECT e.id, ${SORT[field]} AS value FROM episodes e JOIN series s ON s.id = e.series_id
          WHERE ${Prisma.join(where, ' AND ')}`,
        type: 'number',
        descending: direction === 'desc',
      },
      query.cursor,
      query.limit,
    );
    const { ids, nextCursor } = cutPage(rows, query.limit);
    const episodes = await this.prisma.episode.findMany({ where: { id: { in: ids } }, include: EPISODE_ROW });
    return { items: await this.views.episodeList(inOrder(ids, episodes)), nextCursor };
  }

  async get(actor: UserActor, episodeId: string): Promise<AdminEpisodeDetail> {
    const row = await this.prisma.episode.findFirst({
      where: { id: episodeId, deletedAt: null },
      include: {
        ...EPISODE_ROW,
        videoAssets: {
          select: { id: true, status: true, sourceAssetId: true },
          orderBy: { encodeVersion: 'desc' },
          take: 1,
        },
        rightsChecklists: { select: { status: true }, orderBy: { version: 'desc' }, take: 1 },
        _count: { select: { unlocks: { where: { revokedAt: null } } } },
      },
    });
    if (!row) throw notFound('episode');
    if (!holdsAll(actor, ['studio.rights.verify']))
      await this.scope.requireVisible(actor, row.series, 'episode');
    const video = row.videoAssets[0];
    const [[item], preview, qc, rights] = await Promise.all([
      this.views.episodeList([row]),
      this.views.previews([row.posterAssetId]),
      video ? this.qc.latestOfVideo(row.currentVideoAssetId ?? video.id) : null,
      video ? this.ports.find<AssetRightsPort>(ASSET_RIGHTS)?.ofAsset(video.sourceAssetId) : null,
    ]);
    const text = (value: string | number | null) => (value === null ? null : String(value));
    const detail: AdminEpisodeDetail = {
      ...item!,
      originalLanguageCode: row.originalLanguageCode,
      origin: row.origin,
      isAiGenerated: row.isAiGenerated,
      poster: preview(row.posterAssetId),
      translations: row.translations
        .sort((a, b) => a.languageCode.localeCompare(b.languageCode))
        .map(toTranslation),
      qc: qc && {
        id: qc.id,
        result: qc.result,
        blockingFailures: qc.blockingFailures,
        warnings: qc.warnings,
        checks: qc.checks.map(({ check, result, value, threshold, detail }) => ({
          check,
          result,
          value: text(value),
          threshold: text(threshold),
          detail,
        })),
        createdAt: iso(qc.createdAt),
      },
      creditsStartMs: row.creditsStartMs,
      ratingOverride: row.ratingOverride,
      geo: row.geoMode === null ? null : { mode: row.geoMode, countryCodes: row.geoCountryCodes },
      rightsChecklistStatus: row.rightsChecklists[0]?.status ?? null,
      hasRightsRecord: Boolean(rights),
      unlockCount: row._count.unlocks,
      firstPublishedAt: isoOrNull(row.firstPublishedAt),
      unpublishedAt: isoOrNull(row.unpublishedAt),
      removedAt: isoOrNull(row.removedAt),
      createdAt: iso(row.createdAt),
    };
    return withVersion(detail, await readVersion(this.prisma, 'episodes', episodeId));
  }

  async create(actor: UserActor, request: AdminCreateEpisodeRequest): Promise<AdminEpisodeDetail> {
    const { seriesId, kind, seasonNumber, episodeNumber, title, synopsis, isAiGenerated } = request;
    const id = this.crypto.newId();
    await this.prisma.inTransaction(async (tx) => {
      const series = await lockSeries(tx, seriesId);
      if (!series) throw notFound('series');
      await this.requireEdit(tx, actor, series, 'series');
      if (series.status === 'REMOVED') throw new AppError('INVALID_STATE', { currentState: series.status });
      const languageCode = request.originalLanguageCode ?? series.originalLanguageCode;
      await requireLanguage(tx, languageCode);
      // BR-113. The database refuses it too.
      if (kind === 'EPISODE' && series.contentType === 'FILM')
        throw new AppError('INVALID_STATE', { currentState: 'FILM' });
      const isTaken = await tx.episode.count({ where: { seriesId, kind, seasonNumber, episodeNumber } });
      if (isTaken > 0) throw new AppError('UNIQUE_CONSTRAINT');
      await tx.episode.create({
        data: {
          id,
          seriesId,
          kind,
          seasonId: kind === 'EPISODE' ? await this.season(tx, seriesId, seasonNumber) : null,
          seasonNumber,
          episodeNumber,
          originalLanguageCode: languageCode,
          isAiGenerated,
          translations: { create: { languageCode, title, synopsis: synopsis || null } },
        },
      });
      if (kind === 'EPISODE') {
        await renumber(tx, seriesId);
        await this.catalog.followFreeCount(tx, seriesId);
      }
      this.audit.record(tx, {
        action: 'content.episode.create',
        entityType: 'episode',
        entityId: id,
        after: { seriesId, kind, seasonNumber, episodeNumber, title, originalLanguageCode: languageCode },
      });
      this.catalog.forget(tx, seriesId);
    });
    return this.get(actor, id);
  }

  async update(
    actor: UserActor,
    episodeId: string,
    request: EditRequest<AdminUpdateEpisodeRequest>,
  ): Promise<AdminEpisodeDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.lockForEdit(tx, actor, episodeId);
      await claimVersion(tx, 'episodes', episodeId, request.expectedVersion);
      const approved = await this.catalog.details(tx, { episodeIds: [episodeId] });
      const { seriesId, kind } = before;
      const { isAiGenerated, creditsStartMs, ratingOverride, geo } = request;
      const { seasonNumber = before.seasonNumber, episodeNumber = before.episodeNumber } = request;
      const isMoved = seasonNumber !== before.seasonNumber || episodeNumber !== before.episodeNumber;
      if (isMoved) {
        if (before.firstPublishedAt) throw new AppError('SEQUENCE_LOCKED');
        if (kind === 'EPISODE' && before.series.contentType === 'FILM')
          throw new AppError('INVALID_STATE', { currentState: 'FILM' });
        const isTaken = await tx.episode.count({ where: { seriesId, kind, seasonNumber, episodeNumber } });
        if (isTaken > 0) throw new AppError('UNIQUE_CONSTRAINT');
      }
      if (creditsStartMs && before.durationMs !== null && creditsStartMs > before.durationMs)
        throw new AppError('VALIDATION_FAILED', [
          { path: 'body.creditsStartMs', code: 'custom', message: 'The episode is shorter' },
        ]);
      const data = {
        ...(isMoved ? { seasonNumber, episodeNumber } : {}),
        ...(isAiGenerated === undefined ? {} : { isAiGenerated }),
        ...(creditsStartMs === undefined ? {} : { creditsStartMs }),
        ...(ratingOverride === undefined ? {} : { ratingOverride }),
        ...(geo === undefined
          ? {}
          : { geoMode: geo?.mode ?? null, geoCountryCodes: geo?.countryCodes ?? [] }),
      } satisfies Prisma.EpisodeUncheckedUpdateInput;
      await tx.episode.update({
        where: { id: episodeId },
        data: {
          ...data,
          ...(isMoved && kind === 'EPISODE'
            ? { seasonId: await this.season(tx, seriesId, seasonNumber) }
            : {}),
        },
      });
      if (isMoved && kind === 'EPISODE') await renumber(tx, seriesId);
      this.audit.record(tx, {
        action: 'content.episode.update',
        entityType: 'episode',
        entityId: episodeId,
        before: Object.fromEntries(
          Object.keys(data).map((key) => [key, (before as never)[key] ?? null]),
        ) as Prisma.InputJsonObject,
        after: request as Prisma.InputJsonObject,
      });
      await this.catalog.detailsChanged(tx, approved);
      this.catalog.forget(tx, seriesId);
    });
    return this.get(actor, episodeId);
  }

  async putTranslation(
    actor: UserActor,
    episodeId: string,
    languageCode: string,
    { title, synopsis, reviewState }: AdminPutEpisodeTranslationRequest,
  ): Promise<AdminEpisodeTranslation> {
    return this.prisma.inTransaction(async (tx) => {
      const episode = await this.lockForEdit(tx, actor, episodeId);
      await requireLanguage(tx, languageCode);
      // The original texts are part of what the reviewer approved. Other languages have their own review.
      const approved =
        languageCode === episode.originalLanguageCode
          ? await this.catalog.details(tx, { episodeIds: [episodeId] })
          : new Map<string, never>();
      const key = { episodeId_languageCode: { episodeId, languageCode } };
      const before = await tx.episodeTranslation.findUnique({ where: key });
      const data = {
        title,
        synopsis: synopsis || null,
        reviewState,
        // A person wrote or checked it.
        isMachineTranslated:
          before?.isMachineTranslated === true && before.title === title && reviewState !== 'APPROVED',
      };
      const saved = await tx.episodeTranslation.upsert({
        where: key,
        create: { episodeId, languageCode, ...data },
        update: data,
      });
      this.audit.record(tx, {
        action: 'content.episode.translate',
        entityType: 'episode',
        entityId: episodeId,
        ...(before ? { before: { languageCode, title: before.title, reviewState: before.reviewState } } : {}),
        after: { languageCode, title, reviewState },
      });
      await this.catalog.detailsChanged(tx, approved);
      this.catalog.forget(tx, episode.seriesId);
      return toTranslation(saved);
    });
  }

  /** Sends a draft to the publishing queue. */
  async submit(actor: UserActor, episodeId: string): Promise<AdminEpisodeDetail> {
    await this.prisma.inTransaction(async (tx) => {
      const episode = await this.lock(tx, episodeId);
      const names = ['studio.publication.submit', 'content.edit'] as const;
      await this.requireEdit(tx, actor, episode.series, 'episode', names);
      await this.catalog.transitionEpisode(tx, episodeId, 'READY_FOR_REVIEW');
    });
    return this.get(actor, episodeId);
  }

  async unpublish(
    actor: UserActor,
    episodeId: string,
    { reasonCode, reasonText }: AdminReasonRequest,
  ): Promise<AdminEpisodeDetail> {
    await this.prisma.inTransaction((tx) =>
      this.catalog.transitionEpisode(tx, episodeId, 'UNPUBLISHED', { reason: reasonText, reasonCode }),
    );
    return this.get(actor, episodeId);
  }

  async delete(actor: UserActor, episodeId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const episode = await this.lockForEdit(tx, actor, episodeId);
      const { seriesId, kind, seasonNumber, episodeNumber, status, firstPublishedAt } = episode;
      if (status !== 'DRAFT' || firstPublishedAt)
        throw new AppError('INVALID_STATE', { currentState: status });
      // A film without its episode is no film. Whoever wants that deletes the film.
      if (kind === 'EPISODE' && episode.series.contentType === 'FILM')
        throw new AppError('INVALID_STATE', { currentState: 'FILM' });
      const deleted = await tx.episode.count({ where: { seriesId, deletedAt: { not: null } } });
      await tx.episode.update({
        where: { id: episodeId },
        data: {
          deletedAt: this.clock.now(),
          sequenceIndex: null,
          episodeNumber: DELETED_NUMBERS + deleted,
        },
      });
      if (kind === 'EPISODE') {
        await renumber(tx, seriesId);
        await this.catalog.followFreeCount(tx, seriesId);
      }
      this.audit.record(tx, {
        action: 'content.episode.delete',
        entityType: 'episode',
        entityId: episodeId,
        before: { seriesId, kind, seasonNumber, episodeNumber },
      });
      this.catalog.forget(tx, seriesId);
    });
  }

  private async lock(tx: Tx, episodeId: string): Promise<LockedEpisode> {
    const episode = await lockEpisode(tx, episodeId);
    if (!episode) throw notFound('episode');
    return episode;
  }

  private async lockForEdit(tx: Tx, actor: UserActor, episodeId: string): Promise<LockedEpisode> {
    const episode = await this.lock(tx, episodeId);
    await this.requireEdit(tx, actor, episode.series, 'episode');
    if (episode.status === 'REMOVED') throw new AppError('INVALID_STATE', { currentState: episode.status });
    return episode;
  }

  private async requireEdit(
    tx: Tx,
    actor: UserActor,
    series: { id: string; ownerUserId: string | null },
    resource: string,
    names?: readonly PermissionName[],
  ): Promise<void> {
    const productionProject = await tx.productionProject.findUnique({
      where: { seriesId: series.id },
      select: { id: true },
    });
    await this.scope.requireEdit(actor, { ...series, productionProject }, resource, names);
  }

  private async season(tx: Tx, seriesId: string, seasonNumber: number): Promise<string> {
    const { id } = await tx.season.upsert({
      where: { seriesId_seasonNumber: { seriesId, seasonNumber } },
      create: { seriesId, seasonNumber },
      update: {},
    });
    return id;
  }
}

const toTranslation = (row: {
  languageCode: string;
  reviewState: AdminEpisodeTranslation['reviewState'];
  isMachineTranslated: boolean;
  title: string;
  synopsis: string | null;
}): AdminEpisodeTranslation => ({
  languageCode: row.languageCode,
  reviewState: row.reviewState,
  isMachineTranslated: row.isMachineTranslated,
  title: row.title,
  synopsis: row.synopsis,
});
