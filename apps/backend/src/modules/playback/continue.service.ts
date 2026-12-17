import type { PlaybackContinueItem, PlaybackContinuePage } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { encodeCursor, decodeDateCursor } from '../../kernel/util/pagination';
import { iso } from '../../kernel/util/time';
import { accessStateOf } from '../access/access-rules';
import { AccessService } from '../access/access.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { CatalogService } from '../catalog/catalog.service';
import type { ViewerContext } from '../users/users.types';
import { isWatcher, ownerSql, type Watcher } from './owner';
import { PlaybackReads } from './playback-reads.service';
import { STARTED_MS, type ContinueCandidate } from './playback.types';
import { episodeRef, seriesRef } from './refs';

/** The episode of a series that was open last. */
interface LastWatched {
  seriesId: string;
  episodeId: string;
  positionMs: number;
  completed: boolean;
  watchedAt: Date;
}
interface Place {
  at: Date;
  id: string;
}
/** A finished series is skipped, so some pages need a second look. */
const MAX_ROUNDS = 5;
/** `server_ts` of a series that the person took from the list. The next report writes the real time again. */
const HIDDEN = new Date(0);

/** "Continue watching": one row per unfinished series (V21, J-18). */
@Injectable()
export class ContinueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly titles: CatalogReadService,
    private readonly access: AccessService,
    private readonly reads: PlaybackReads,
  ) {}

  async candidates(actor: Watcher, limit: number): Promise<ContinueCandidate[]> {
    const { items } = await this.collect(actor, limit, null);
    return items;
  }

  async page(
    viewer: ViewerContext,
    { cursor, limit, locale = viewer.uiLocale }: { cursor?: string; limit: number; locale?: string },
  ): Promise<PlaybackContinuePage> {
    if (!isWatcher(viewer.actor)) return { items: [], nextCursor: null };
    const { items, next } = await this.collect(viewer.actor, limit, decodeDateCursor(cursor));
    const episodeIds = items.map(({ nextEpisodeId }) => nextEpisodeId);
    const [series, episodes, decisions] =
      items.length === 0
        ? [new Map<string, never>(), new Map<string, never>(), new Map<string, never>()]
        : await Promise.all([
            this.titles.seriesByIds(
              items.map(({ seriesId }) => seriesId),
              locale,
            ),
            this.titles.episodesByIds(episodeIds, locale),
            this.access.resolveMany(viewer, episodeIds),
          ]);
    return {
      items: items.flatMap((item): PlaybackContinueItem[] => {
        const [title, episode, decision] = [
          series.get(item.seriesId),
          episodes.get(item.nextEpisodeId),
          decisions.get(item.nextEpisodeId),
        ];
        const ref = episode ? episodeRef(episode) : null;
        if (!title || !ref || !decision) return [];
        // Another country, rating or account state: nothing that this person could open.
        if (decision.status === 'DENY') return [];
        return [
          {
            series: seriesRef(title),
            episode: ref,
            resume: {
              episodeId: ref.id,
              number: ref.number,
              positionMs: item.positionMs,
              durationMs: ref.durationMs,
              reason: item.positionMs > 0 ? 'CONTINUE' : 'NEXT_EPISODE',
            },
            access: accessStateOf(decision),
            lastWatchedAt: iso(item.lastWatchedAt),
          },
        ];
      }),
      nextCursor: next && encodeCursor([iso(next.at), next.id]),
    };
  }

  /** Until the series is watched again. Progress and history stay. */
  async hide(actor: Watcher, seriesId: string): Promise<void> {
    // `updated_at` is the time of watching, so this statement must not touch it.
    await this.prisma.$executeRaw`
      UPDATE watch_progress SET server_ts = ${HIDDEN}
       WHERE ${ownerSql(actor)} AND series_id = ${seriesId}::uuid`;
  }

  /** Rows are read until the page is full. `next` is the place to go on, null at the end of the list. */
  private async collect(
    actor: Watcher,
    limit: number,
    from: Place | null,
  ): Promise<{ items: ContinueCandidate[]; next: Place | null }> {
    const items: ContinueCandidate[] = [];
    let place = from;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const rows = await this.lastWatched(actor, place, limit + 1);
      const candidates = await this.resolve(actor, rows);
      for (const [index, row] of rows.entries()) {
        const candidate = candidates.get(row.seriesId);
        if (candidate) items.push(candidate);
        place = { at: row.watchedAt, id: row.seriesId };
        if (items.length === limit) return { items, next: index < rows.length - 1 ? place : null };
      }
      if (rows.length <= limit) return { items, next: null };
    }
    return { items, next: place };
  }

  private lastWatched(actor: Watcher, place: Place | null, limit: number): Promise<LastWatched[]> {
    const after = place
      ? Prisma.sql`WHERE ("watchedAt", "seriesId") < (${place.at}, ${place.id}::uuid)`
      : Prisma.empty;
    return this.prisma.$queryRaw<LastWatched[]>`
      SELECT * FROM (
        SELECT DISTINCT ON (series_id) series_id AS "seriesId", episode_id AS "episodeId", position_ms AS "positionMs",
               completed, updated_at AS "watchedAt"
          FROM watch_progress
         WHERE ${ownerSql(actor)} AND server_ts > ${HIDDEN}
           AND (completed OR max_position_ms >= ${STARTED_MS})
         ORDER BY series_id, updated_at DESC, id DESC) AS last
      ${after}
      ORDER BY "watchedAt" DESC, "seriesId" DESC LIMIT ${limit}`;
  }

  /** The open episode, or the first one after it that is not finished. Finished series are missing in the answer. */
  private async resolve(
    actor: Watcher,
    rows: readonly LastWatched[],
  ): Promise<Map<string, ContinueCandidate>> {
    if (rows.length === 0) return new Map();
    const facts = await this.catalog.episodeFacts(rows.map(({ episodeId }) => episodeId));
    const found = new Map<string, ContinueCandidate>();
    const ended: { seriesId: string; after: number; lastWatchedAt: Date }[] = [];
    for (const { seriesId, episodeId, positionMs, completed, watchedAt: lastWatchedAt } of rows) {
      const last = facts.get(episodeId);
      // A trailer has no place in the series.
      if (!last || last.sequenceIndex === null || last.seriesStatus !== 'PUBLISHED') continue;
      if (!completed && last.status === 'PUBLISHED')
        found.set(seriesId, { seriesId, nextEpisodeId: episodeId, positionMs, lastWatchedAt });
      else ended.push({ seriesId, after: last.sequenceIndex, lastWatchedAt });
    }
    const next = await this.reads.nextEpisodes(actor, ended);
    for (const { seriesId, lastWatchedAt } of ended) {
      const episode = next.get(seriesId);
      if (!episode) continue;
      const { episodeId: nextEpisodeId, positionMs } = episode;
      found.set(seriesId, { seriesId, nextEpisodeId, positionMs, lastWatchedAt });
    }
    return found;
  }
}
