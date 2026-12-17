import type { AdminEpisodeRef, RouteQuery, routes } from '@platform/contracts';
import { parseSort } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { titleOf } from './admin-views';
import { PublicationChecks } from './catalog.types';
import { cutPage, inOrder, millis, sortedPage } from './sql-page';

export interface QueueRow {
  episode: AdminEpisodeRef;
  kind: 'EPISODE' | 'LANGUAGE_TRACKS';
  languages: string[];
  submittedById: string | null;
  ownerUserId: string | null;
  submittedAt: Date | null;
  publishAt: Date | null;
  failure: string | null;
}

/** Finished tracks that nobody has made public yet, in the tables of media. */
const WAITING_TRACKS = Prisma.sql`(
  SELECT t.episode_id, t.language_code, t.approved_at FROM audio_tracks t WHERE t.state = 'APPROVED'
  UNION ALL
  SELECT t.episode_id, t.language_code, t.approved_at FROM subtitle_tracks t WHERE t.state = 'APPROVED')`;

/** The last audit record of one kind about an episode. The episode itself keeps neither the sender nor the failure. */
const lastEntry = (action: string) => Prisma.sql`LATERAL (
  SELECT a.occurred_at, a.actor_user_id, a.reason_text FROM audit_logs a
  WHERE a.entity_type = 'episode' AND a.entity_id = e.id::text AND a.action = ${action} AND a.result = 'SUCCESS'
  ORDER BY a.seq DESC LIMIT 1)`;

/** What waits for a decision about publication, is scheduled, or failed at its moment (A34). */
@Injectable()
export class PublishingQueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checks: PublicationChecks,
  ) {}

  async list(
    query: RouteQuery<typeof routes.admin.listPublishingQueue>,
  ): Promise<{ items: QueueRow[]; nextCursor: string | null }> {
    const { state, seriesId, sort, cursor, limit } = query;
    const { field, direction } = parseSort(sort);
    const voided = this.approvalVoidedAt();
    // New languages of a public episode, and a public episode that changed, wait like a new episode.
    const inState =
      state === 'TO_REVIEW'
        ? Prisma.sql`(e.status IN ('READY_FOR_REVIEW', 'APPROVED')
            OR (e.status = 'PUBLISHED' AND (${voided} IS NOT NULL
              OR EXISTS (SELECT 1 FROM ${WAITING_TRACKS} w WHERE w.episode_id = e.id))))`
        : Prisma.sql`e.status::text = ${state}`;
    const submittedAt = Prisma.sql`CASE WHEN e.status = 'PUBLISHED'
      THEN greatest(${voided}, (SELECT max(w.approved_at) FROM ${WAITING_TRACKS} w WHERE w.episode_id = e.id))
      ELSE submitted.occurred_at END`;
    const rows = await sortedPage(
      this.prisma,
      {
        rows: Prisma.sql`
          SELECT e.id, ${millis(field === 'publishAt' ? Prisma.sql`e.publish_at` : submittedAt)} AS value
          FROM episodes e JOIN series s ON s.id = e.series_id
          LEFT JOIN ${lastEntry('content.episode.submit')} submitted ON true
          WHERE e.deleted_at IS NULL AND s.deleted_at IS NULL AND ${inState}
            AND ${seriesId ? Prisma.sql`s.id = ${seriesId}::uuid` : Prisma.sql`true`}`,
        type: 'number',
        descending: direction === 'desc',
      },
      cursor,
      limit,
    );
    const { ids, nextCursor } = cutPage(rows, limit);
    if (ids.length === 0) return { items: [], nextCursor };
    const [episodes, details] = await Promise.all([
      this.prisma.episode.findMany({
        where: { id: { in: ids } },
        include: { translations: true, series: { include: { translations: true } } },
      }),
      this.prisma.$queryRaw<
        {
          id: string;
          submittedAt: Date | null;
          submittedById: string | null;
          failure: string | null;
          languages: string[];
          isChanged: boolean;
        }[]
      >`
        SELECT e.id, ${submittedAt} AS "submittedAt", submitted.actor_user_id AS "submittedById",
               failed.reason_text AS failure, ${voided} IS NOT NULL AS "isChanged",
               ARRAY(SELECT DISTINCT w.language_code::text FROM ${WAITING_TRACKS} w WHERE w.episode_id = e.id
                     ORDER BY 1) AS languages
        FROM episodes e
        LEFT JOIN ${lastEntry('content.episode.submit')} submitted ON true
        LEFT JOIN ${lastEntry('content.episode.schedule-failed')} failed ON true
        WHERE e.id = ANY (${ids}::uuid[])`,
    ]);
    const detailsOf = new Map(details.map((row) => [row.id, row]));
    return {
      items: inOrder(ids, episodes).map((episode) => {
        const { series, translations, originalLanguageCode: original, status } = episode;
        const { languages, submittedAt, submittedById, failure, isChanged } = detailsOf.get(episode.id)!;
        const isEpisode = status !== 'PUBLISHED' || isChanged;
        return {
          episode: {
            id: episode.id,
            seriesId: series.id,
            seriesTitle: titleOf(series.translations, series.originalLanguageCode),
            seasonNumber: episode.seasonNumber,
            episodeNumber: episode.episodeNumber,
            title: titleOf(translations, original),
          },
          kind: isEpisode ? ('EPISODE' as const) : ('LANGUAGE_TRACKS' as const),
          // The original language goes live with the episode, whatever the state of its tracks is now.
          languages: isEpisode ? [original, ...languages.filter((code) => code !== original)] : languages,
          submittedById: status !== 'PUBLISHED' ? submittedById : null,
          ownerUserId: series.ownerUserId,
          submittedAt,
          publishAt: episode.publishAt,
          failure: status === 'SCHEDULE_FAILED' ? failure : null,
        };
      }),
      nextCursor,
    };
  }

  private approvalVoidedAt(): Prisma.Sql {
    const known = [...this.checks.values()].flatMap(({ approvalVoidedAt }) => approvalVoidedAt ?? []);
    return known.length === 0 ? Prisma.sql`NULL::timestamptz` : Prisma.sql`coalesce(${Prisma.join(known)})`;
  }
}
