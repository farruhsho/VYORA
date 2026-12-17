import type { HistoryItem, HistoryPage } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { decodeDateCursor, toPage } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { CatalogReadService } from '../catalog/catalog-read.service';
import type { ViewerContext } from '../users/users.types';
import { isWatcher, lockProgress, ownerId, ownerOf, ownerSql, type Watcher } from './owner';
import { STARTED_MS } from './playback.types';
import { episodeRef, seriesRef } from './refs';

interface Row {
  episodeId: string;
  seriesId: string;
  watchedAt: Date;
  positionMs: number;
  durationMs: number;
  completed: boolean;
}

/** What a person has watched: one row per episode, newest first (V19). */
@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly titles: CatalogReadService,
  ) {}

  async page(
    viewer: ViewerContext,
    { cursor, limit, locale = viewer.uiLocale }: { cursor?: string; limit: number; locale?: string },
  ): Promise<HistoryPage> {
    if (!isWatcher(viewer.actor)) return { items: [], nextCursor: null };
    const owner = ownerSql(viewer.actor);
    const from = decodeDateCursor(cursor);
    const after = from
      ? Prisma.sql`WHERE ("watchedAt", "episodeId") < (${from.at}, ${from.id}::uuid)`
      : Prisma.empty;
    // Swipes past a title are in the table, because the feed learns from them, but nobody calls that "watched".
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT * FROM (
        SELECT h.*, p.position_ms AS "positionMs", p.duration_ms AS "durationMs", p.completed
          FROM (
            SELECT episode_id AS "episodeId", series_id AS "seriesId", max(ended_at) AS "watchedAt"
              FROM watch_history
             WHERE ${owner} AND ended_at IS NOT NULL
               AND (completed OR greatest(watched_ms, end_position_ms) >= ${STARTED_MS})
             GROUP BY episode_id, series_id) h
          JOIN (SELECT * FROM watch_progress WHERE ${owner}) p ON p.episode_id = h."episodeId") AS seen
      ${after}
      ORDER BY "watchedAt" DESC, "episodeId" DESC LIMIT ${limit + 1}`;
    const page = toPage(
      rows,
      limit,
      (row) => [iso(row.watchedAt), row.episodeId],
      (row) => row,
    );
    if (page.items.length === 0) return { items: [], nextCursor: null };
    const [series, episodes] = await Promise.all([
      this.titles.seriesByIds([...new Set(page.items.map(({ seriesId }) => seriesId))], locale),
      this.titles.episodesByIds(
        page.items.map(({ episodeId }) => episodeId),
        locale,
      ),
    ]);
    return {
      nextCursor: page.nextCursor,
      // A title that is offline now has no page to open, so it is not listed until it is back.
      items: page.items.flatMap((row): HistoryItem[] => {
        const title = series.get(row.seriesId);
        const episode = episodes.get(row.episodeId);
        const ref = episode ? episodeRef(episode) : null;
        if (!title || !ref) return [];
        const { positionMs, durationMs, completed } = row;
        return [
          {
            series: seriesRef(title),
            episode: ref,
            positionMs,
            durationMs,
            completed,
            watchedAt: iso(row.watchedAt),
          },
        ];
      }),
    };
  }

  /** Forgets the episode completely, also where the person stopped. Deleting it twice is fine. */
  remove(actor: Watcher, episodeId: string): Promise<void> {
    return this.forget(actor, { episodeId });
  }

  clear(actor: Watcher): Promise<void> {
    return this.forget(actor, {});
  }

  private async forget(actor: Watcher, which: { episodeId?: string }): Promise<void> {
    const where = { ...ownerOf(actor), ...which };
    await this.prisma.inTransaction(async (tx) => {
      // A report that arrives at the same time must not bring half of it back.
      await lockProgress(tx, ownerId(actor));
      await tx.watchHistory.deleteMany({ where });
      await tx.watchProgress.deleteMany({ where });
    });
  }
}
