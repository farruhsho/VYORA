import type { ModerationTarget, ReportTargetType } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { titleOf } from '../catalog/admin-views';
import { DirectoryService } from '../users/directory.service';

/** The columns that name what a report or a case is about. Exactly one of the four ids belongs to `targetType`. */
export interface TargetColumns {
  targetType: ReportTargetType;
  seriesId: string | null;
  episodeId: string | null;
  commentId: string | null;
  targetUserId: string | null;
}

/** What a target looks like in a view, and who made it. */
export interface TargetFacts {
  view: ModerationTarget;
  /** Title of the series or episode for a reporter; null for a person or a comment. */
  title: string | null;
  /** The producer of a series or an episode, the author of a comment, or the reported person. */
  ownerId: string | null;
}

const translations = { select: { languageCode: true, title: true } } as const;

/** Loads reported targets in batches and checks that a new report names something that exists. */
@Injectable()
export class ModerationTargets {
  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: DirectoryService,
  ) {}

  /** The columns of a new report. NOT_FOUND for a target that does not exist or was deleted. */
  async columnsOf(tx: Tx, targetType: ReportTargetType, targetId: string): Promise<TargetColumns> {
    const empty = { targetType, seriesId: null, episodeId: null, commentId: null, targetUserId: null };
    switch (targetType) {
      case 'SERIES': {
        const row = await tx.series.findUnique({ where: { id: targetId }, select: { id: true } });
        if (!row) throw notFound('series');
        return { ...empty, seriesId: row.id };
      }
      case 'EPISODE': {
        const row = await tx.episode.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } });
        if (!row) throw notFound('episode');
        return { ...empty, episodeId: row.id };
      }
      case 'COMMENT': {
        const row = await tx.comment.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } });
        if (!row) throw notFound('comment');
        return { ...empty, commentId: row.id };
      }
      case 'USER': {
        const row = await tx.user.findUnique({ where: { id: targetId }, select: { id: true } });
        if (!row) throw notFound('user');
        return { ...empty, targetUserId: row.id };
      }
    }
  }

  /** Where clause of the rows about the same target. */
  static sameTarget(columns: TargetColumns) {
    switch (columns.targetType) {
      case 'SERIES':
        return { targetType: columns.targetType, seriesId: columns.seriesId };
      case 'EPISODE':
        return { targetType: columns.targetType, episodeId: columns.episodeId };
      case 'COMMENT':
        return { targetType: columns.targetType, commentId: columns.commentId };
      case 'USER':
        return { targetType: columns.targetType, targetUserId: columns.targetUserId };
    }
  }

  /** Views of many targets at once, keyed by `keyOf`. */
  async facts(rows: readonly TargetColumns[]): Promise<Map<string, TargetFacts>> {
    const ids = (pick: (row: TargetColumns) => string | null) => [
      ...new Set(rows.map(pick).filter((id): id is string => id !== null)),
    ];
    const [series, episodes, comments] = await Promise.all([
      this.prisma.series.findMany({
        where: { id: { in: ids((row) => row.seriesId) } },
        select: { id: true, rating: true, ownerUserId: true, originalLanguageCode: true, translations },
      }),
      this.prisma.episode.findMany({
        where: { id: { in: ids((row) => row.episodeId) } },
        select: {
          id: true,
          seriesId: true,
          seasonNumber: true,
          episodeNumber: true,
          status: true,
          ratingOverride: true,
          originalLanguageCode: true,
          translations,
          series: {
            select: { rating: true, ownerUserId: true, originalLanguageCode: true, translations },
          },
        },
      }),
      this.prisma.comment.findMany({
        where: { id: { in: ids((row) => row.commentId) } },
        select: { id: true, userId: true, body: true, deletedAt: true },
      }),
    ]);
    const targetUsers = ids((row) => row.targetUserId);
    const [people, statuses] = await Promise.all([
      this.directory.refs([...comments.map(({ userId }) => userId), ...targetUsers]),
      this.prisma.user.findMany({ where: { id: { in: targetUsers } }, select: { id: true, status: true } }),
    ]);
    const seriesById = new Map(series.map((row) => [row.id, row]));
    const episodesById = new Map(episodes.map((row) => [row.id, row]));
    const commentsById = new Map(comments.map((row) => [row.id, row]));
    const statusById = new Map(statuses.map((row) => [row.id, row.status]));
    const person = (id: string) => people.get(id) ?? { id, displayName: `#${id.slice(-8)}`, isTestAccount: false };

    const result = new Map<string, TargetFacts>();
    for (const row of rows) {
      const key = keyOf(row);
      if (result.has(key)) continue;
      result.set(key, this.factOf(row, { seriesById, episodesById, commentsById, statusById, person }));
    }
    return result;
  }

  private factOf(
    row: TargetColumns,
    data: {
      seriesById: Map<string, { id: string; rating: ModerationTargetRating; ownerUserId: string | null; originalLanguageCode: string; translations: { languageCode: string; title: string }[] }>;
      episodesById: Map<string, EpisodeRow>;
      commentsById: Map<string, { id: string; userId: string; body: string; deletedAt: Date | null }>;
      statusById: Map<string, Extract<ModerationTarget, { type: 'USER' }>['status']>;
      person: (id: string) => { id: string; displayName: string; isTestAccount: boolean };
    },
  ): TargetFacts {
    switch (row.targetType) {
      case 'SERIES': {
        const series = row.seriesId ? data.seriesById.get(row.seriesId) : undefined;
        const title = series ? titleOf(series.translations, series.originalLanguageCode) : '';
        return {
          view: { type: 'SERIES', seriesId: row.seriesId ?? GONE, title, rating: series?.rating ?? 'ALL' },
          title: series ? title : null,
          ownerId: series?.ownerUserId ?? null,
        };
      }
      case 'EPISODE': {
        const episode = row.episodeId ? data.episodesById.get(row.episodeId) : undefined;
        const title = episode ? titleOf(episode.translations, episode.originalLanguageCode) : '';
        const seriesTitle = episode
          ? titleOf(episode.series.translations, episode.series.originalLanguageCode)
          : '';
        return {
          view: {
            type: 'EPISODE',
            episode: {
              id: row.episodeId ?? GONE,
              seriesId: episode?.seriesId ?? GONE,
              seriesTitle,
              seasonNumber: episode?.seasonNumber ?? 0,
              episodeNumber: episode?.episodeNumber ?? 0,
              title,
            },
            status: episode?.status ?? 'REMOVED',
            rating: episode?.ratingOverride ?? episode?.series.rating ?? 'ALL',
          },
          title: episode ? [seriesTitle, title].filter(Boolean).join(': ') : null,
          ownerId: episode?.series.ownerUserId ?? null,
        };
      }
      case 'COMMENT': {
        const comment = row.commentId ? data.commentsById.get(row.commentId) : undefined;
        return {
          view: {
            type: 'COMMENT',
            commentId: row.commentId ?? GONE,
            body: comment && !comment.deletedAt ? comment.body : null,
            author: comment ? data.person(comment.userId) : null,
          },
          title: null,
          ownerId: comment?.userId ?? null,
        };
      }
      case 'USER': {
        const id = row.targetUserId ?? GONE;
        return {
          view: { type: 'USER', user: data.person(id), status: data.statusById.get(id) ?? 'DELETED' },
          title: null,
          ownerId: row.targetUserId,
        };
      }
    }
  }
}

type ModerationTargetRating = Extract<ModerationTarget, { type: 'SERIES' }>['rating'];
interface EpisodeRow {
  id: string;
  seriesId: string;
  seasonNumber: number;
  episodeNumber: number;
  status: Extract<ModerationTarget, { type: 'EPISODE' }>['status'];
  ratingOverride: ModerationTargetRating | null;
  originalLanguageCode: string;
  translations: { languageCode: string; title: string }[];
  series: {
    rating: ModerationTargetRating;
    ownerUserId: string | null;
    originalLanguageCode: string;
    translations: { languageCode: string; title: string }[];
  };
}

/** A target that was deleted keeps its row; its id is gone, so the view shows a zero id. */
const GONE = '00000000-0000-0000-0000-000000000000';

export const keyOf = (row: TargetColumns): string =>
  `${row.targetType}:${row.seriesId ?? row.episodeId ?? row.commentId ?? row.targetUserId ?? 'gone'}`;
