import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { OnDomainEvent } from '../../kernel/events/outbox.service';
import type { DomainEvents } from '../../kernel/events/domain-events';
import { RetentionTasks } from '../../kernel/maintenance/retention';
import { DAY, addMs } from '../../kernel/util/time';
import { GuestMergeContributors } from '../auth/auth.types';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';
import { lockProgress } from './owner';
import { StreamsService } from './streams.service';

/** The offline queue of a player can name a session for 30 days (BR-763). */
const SESSION_DAYS = 30;

/** What people watched, as personal data: export, deletion, guest merge, and the end of old sessions. */
@Injectable()
export class PlaybackData implements UserDataContributor, OnModuleInit {
  readonly key = 'playback';

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly streams: StreamsService,
    private readonly exports: UserDataContributors,
    private readonly merges: GuestMergeContributors,
    private readonly retention: RetentionTasks,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
    // The keys are the names the person reads in the question "Keep what you did as a guest?".
    this.merges.register('episodesInProgress', {
      key: 'episodesInProgress',
      preview: (guestSessionId) =>
        this.prisma.watchProgress.count({ where: { guestSessionId, maxPositionMs: { gt: 0 } } }),
      merge: mergeProgress,
    });
    this.merges.register('historyItems', {
      key: 'historyItems',
      preview: async (guestSessionId) =>
        (await this.prisma.watchHistory.groupBy({ by: ['episodeId'], where: { guestSessionId } })).length,
      merge: mergeHistory,
    });
    this.retention.register('playback_sessions', (tx, batch) => {
      const oldest = addMs(this.clock.now(), -SESSION_DAYS * DAY);
      return tx.$executeRaw`
        DELETE FROM playback_sessions WHERE id IN (
          SELECT id FROM playback_sessions WHERE issued_at < ${oldest} LIMIT ${batch})`;
    });
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [progress, history, sessions] = await Promise.all([
      this.prisma.watchProgress.findMany({
        where: { userId },
        select: {
          seriesId: true,
          episodeId: true,
          positionMs: true,
          durationMs: true,
          completed: true,
          clientTs: true,
        },
        orderBy: { clientTs: 'asc' },
      }),
      this.prisma.watchHistory.findMany({
        where: { userId },
        select: {
          seriesId: true,
          episodeId: true,
          startedAt: true,
          endedAt: true,
          watchedMs: true,
          completed: true,
          accessSource: true,
          audioLanguageCode: true,
          platform: true,
          countryCode: true,
        },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.playbackSession.findMany({
        where: { userId },
        select: { episodeId: true, createdAt: true, endedAt: true, networkMode: true, countryCode: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    yield jsonFile('playback/progress.json', progress);
    yield jsonFile('playback/history.json', history);
    yield jsonFile('playback/sessions.json', sessions);
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    await lockProgress(tx, userId);
    await tx.watchProgress.deleteMany({ where: { userId } });
    await tx.watchHistory.deleteMany({ where: { userId } });
    await tx.playbackSession.deleteMany({ where: { userId } });
  }

  @OnDomainEvent('user.status-changed', { id: 'playback.end-streams' })
  async endStreams({ userId, to }: DomainEvents['user.status-changed']): Promise<void> {
    if (to !== 'ACTIVE') await this.streams.endAll(userId);
  }
}

/** BR-752: the later moment decides the position, the farthest point and the end of an episode never go back. */
async function mergeProgress(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
  // Always in this order: the batches of a person take only one of the two.
  await lockProgress(tx, guestSessionId);
  await lockProgress(tx, userId);
  await tx.$executeRaw`
    WITH moved AS (DELETE FROM watch_progress WHERE guest_session_id = ${guestSessionId}::uuid RETURNING *)
    INSERT INTO watch_progress AS own (
      id, user_id, episode_id, series_id, position_ms, max_position_ms, duration_ms, completed, completed_at,
      audio_language_code, platform, client_ts, server_ts, created_at, updated_at)
    SELECT id, ${userId}::uuid, episode_id, series_id, position_ms, max_position_ms, duration_ms, completed, completed_at,
           audio_language_code, platform, client_ts, server_ts, created_at, updated_at
      FROM moved
    ON CONFLICT (user_id, episode_id) DO UPDATE SET
      position_ms = CASE WHEN excluded.client_ts > own.client_ts THEN excluded.position_ms ELSE own.position_ms END,
      max_position_ms = greatest(own.max_position_ms, excluded.max_position_ms),
      duration_ms = greatest(own.duration_ms, excluded.duration_ms),
      completed = own.completed OR excluded.completed,
      completed_at = least(own.completed_at, excluded.completed_at),
      audio_language_code = CASE WHEN excluded.client_ts > own.client_ts
        THEN coalesce(excluded.audio_language_code, own.audio_language_code) ELSE own.audio_language_code END,
      platform = CASE WHEN excluded.client_ts > own.client_ts THEN excluded.platform ELSE own.platform END,
      server_ts = CASE WHEN excluded.client_ts > own.client_ts THEN excluded.server_ts ELSE own.server_ts END,
      client_ts = greatest(own.client_ts, excluded.client_ts),
      updated_at = greatest(own.updated_at, excluded.updated_at)`;
}

/** The running sessions move too, so a player that is open during the sign-in plays on. */
async function mergeHistory(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
  const data = { guestSessionId: null, userId };
  // `updated_at` is when the server heard from the session: it limits the watch time of the next report.
  await tx.$executeRaw`
    UPDATE watch_history SET guest_session_id = NULL, user_id = ${userId}::uuid
     WHERE guest_session_id = ${guestSessionId}::uuid`;
  await tx.playbackSession.updateMany({ where: { guestSessionId }, data });
}
