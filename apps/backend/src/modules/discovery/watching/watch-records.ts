import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type { Fan } from '../../engagement/engagement.types';
import { ownerOf } from '../../engagement/engagement.service';
import { STARTED_MS } from '../../playback/playback.types';

export interface WatchedEpisode {
  seriesId: string;
  episodeId: string;
  positionMs: number;
  durationMs: number;
  completed: boolean;
  watchedAt: Date;
  /** The person took the series from "Continue watching", and has not watched this episode since. */
  isPutAway: boolean;
}

/** What `playback` knows about a person and discovery needs: positions, completions, quick skips, watch time. */
export abstract class WatchRecords {
  /** Last watched first. */
  abstract episodes(fan: Fan, seriesIds?: readonly string[]): Promise<WatchedEpisode[]>;
  /** Series id → visits since then that ended within three seconds (BR-904). */
  abstract fastSkips(fan: Fan, since: Date): Promise<Map<string, number>>;
  /** Series id → seconds watched since then (BR-903, `aff`). */
  abstract watchSeconds(fan: Fan, since: Date): Promise<Map<string, number>>;
}

/** A person with more rows than this has long forgotten the oldest ones. */
const MAX_ROWS = 5_000;
/** `playback` writes this server time when a series is taken from "Continue watching". */
const PUT_AWAY = 0;

/**
 * Reads the tables of `playback`, and only reads. Its exported service has no such lists yet; when it has them, this class
 * becomes a call of it and nothing else changes.
 */
@Injectable()
export class PlaybackWatchRecords extends WatchRecords {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async episodes(fan: Fan, seriesIds?: readonly string[]): Promise<WatchedEpisode[]> {
    const rows = await this.prisma.watchProgress.findMany({
      where: {
        ...ownerOf(fan),
        ...(seriesIds ? { seriesId: { in: [...seriesIds] } } : {}),
        // Less is a swipe past the title and not a start.
        OR: [{ completed: true }, { maxPositionMs: { gte: STARTED_MS } }],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: MAX_ROWS,
      select: {
        seriesId: true,
        episodeId: true,
        positionMs: true,
        durationMs: true,
        completed: true,
        updatedAt: true,
        serverTs: true,
      },
    });
    return rows.map(({ updatedAt, serverTs, ...row }) => ({
      ...row,
      watchedAt: updatedAt,
      isPutAway: serverTs.getTime() === PUT_AWAY,
    }));
  }

  async fastSkips(fan: Fan, since: Date): Promise<Map<string, number>> {
    const rows = await this.prisma.watchHistory.groupBy({
      by: ['seriesId'],
      where: {
        ...ownerOf(fan),
        startedAt: { gte: since },
        endedAt: { not: null },
        watchedMs: { lt: STARTED_MS },
        completed: false,
      },
      _count: { _all: true },
    });
    return new Map(rows.map(({ seriesId, _count }) => [seriesId, _count._all]));
  }

  async watchSeconds(fan: Fan, since: Date): Promise<Map<string, number>> {
    const rows = await this.prisma.watchHistory.groupBy({
      by: ['seriesId'],
      where: { ...ownerOf(fan), startedAt: { gte: since } },
      _sum: { watchedMs: true },
    });
    return new Map(rows.map(({ seriesId, _sum }) => [seriesId, Math.round((_sum.watchedMs ?? 0) / 1000)]));
  }
}
