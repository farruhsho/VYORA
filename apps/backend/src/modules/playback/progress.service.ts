import type { ProgressBatchRequest, ProgressBatchResult, ProgressEvent } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Prisma, type WatchHistory, type WatchProgress } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { OutboxService } from '../../kernel/events/outbox.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { MINUTE, addMs } from '../../kernel/util/time';
import { AccessService } from '../access/access.service';
import type { WatchedEpisodesPort } from '../access/access.types';
import { AnalyticsService } from '../analytics/analytics.service';
import { UsersService } from '../users/users.service';
import type { WatchedSharePort } from '../wallet/wallet.types';
import { ContinueService } from './continue.service';
import { lockProgress, ownerId, ownerOf, subjectOf, type Watcher } from './owner';
import { PlaybackReads, type WatchableEpisode } from './playback-reads.service';
import { SESSION_FACTS, type ContinueCandidate, type SessionFacts, type ViewSource } from './playback.types';
import {
  CLOCK_TOLERANCE_MS,
  isCompletedAt,
  isLongEnough,
  isRepeated,
  momentOf,
  refusalOf,
  sessionMomentOf,
  watchedTime,
  type RejectReason,
  type ValidViewRule,
} from './progress-rules';
import { UnlockService } from './unlock.service';

/** `AccessService.resolveMany` takes this many. */
const ACCESS_PAGE = 100;

/** A report that counts, with everything that was looked up for it. */
interface Report extends ProgressEvent {
  episode: WatchableEpisode;
  session: SessionFacts | null;
  /** BR-762 */
  at: Date;
}

/** How far people are, across their devices (BR-760 to BR-765). */
@Injectable()
export class ProgressService implements WatchedEpisodesPort, WatchedSharePort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly outbox: OutboxService,
    private readonly analytics: AnalyticsService,
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly reads: PlaybackReads,
    private readonly continues: ContinueService,
    private readonly unlocks: UnlockService,
  ) {}

  /** One transaction for the batch. The same batch again gives the same answer and changes nothing. */
  async report(actor: Watcher, { events }: ProgressBatchRequest): Promise<ProgressBatchResult> {
    const now = this.clock.now();
    const episodes = await this.reads.episodes(events.map(({ episodeId }) => episodeId));
    const sessions = await this.sessionsOf(actor, events);
    const isOpen = await this.watchable(actor, events, sessions);
    const rejected: ProgressBatchResult['rejected'] = [];
    const reports: Report[] = [];
    events.forEach((event, index) => {
      const episode = episodes.get(event.episodeId);
      const session = sessions.get(event.playbackSessionId ?? '');
      const own = session?.episodeId === event.episodeId ? session : null;
      // What staff watch in a preview is no progress of a person (BR-206).
      if (own?.isStaffPreview) return;
      const reason: RejectReason | null =
        refusalOf(event, episode, now) ?? (own || isOpen.has(event.episodeId) ? null : 'EPISODE_NOT_FOUND');
      if (reason) rejected.push({ index, reason });
      else
        reports.push({ ...event, episode: episode!, session: own, at: momentOf(event.clientTs, own, now) });
    });
    const firstCompleted = reports.length > 0 ? await this.store(actor, reports, now) : [];
    return {
      accepted: events.length - rejected.length,
      rejected,
      completedEpisodeIds: [
        ...new Set(
          reports
            .filter(({ positionMs, episode }) => isCompletedAt(positionMs, episode))
            .map(({ episodeId }) => episodeId),
        ),
      ],
      autoUnlocks: await this.unlocks.afterCompletion(
        actor,
        firstCompleted.map((episodeId) => episodes.get(episodeId)!),
        this.context.get().countryCode,
      ),
    };
  }

  /** For the feed: where this person goes on. One row per unfinished series, last watched first. */
  continueCandidates(actor: Watcher, limit: number): Promise<ContinueCandidate[]> {
    return this.continues.candidates(actor, limit);
  }

  /**
   * WATCHED_SHARE of `wallet`: the farthest point of each person in one episode, as a share of it (BR-260). Not
   * `completed`: whoever stops when the credits begin at 85 % has completed the episode but seen less than 90 %.
   */
  async maxShares(episodeId: string, userIds: readonly string[]): Promise<Map<string, number>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.prisma.watchProgress.findMany({
      where: { episodeId, userId: { in: [...userIds] } },
      select: { userId: true, maxPositionMs: true, durationMs: true },
    });
    return new Map(
      rows.map(({ userId, maxPositionMs, durationMs }) => [
        userId!,
        durationMs > 0 ? Math.min(1, maxPositionMs / durationMs) : 0,
      ]),
    );
  }

  watchers(episodeIds: readonly string[]): Prisma.Sql {
    return Prisma.sql`
      SELECT user_id, guest_session_id, episode_id, series_id FROM watch_progress
       WHERE episode_id = ANY (${[...episodeIds]}::uuid[]) AND max_position_ms > 0`;
  }

  private async sessionsOf(
    actor: Watcher,
    events: readonly ProgressEvent[],
  ): Promise<Map<string, SessionFacts>> {
    const ids = [...new Set(events.flatMap(({ playbackSessionId }) => playbackSessionId ?? []))];
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.playbackSession.findMany({
      where: { id: { in: ids }, ...ownerOf(actor) },
      select: SESSION_FACTS,
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** A report without a session of this person counts only for an episode that they may watch. */
  private async watchable(
    actor: Watcher,
    events: readonly ProgressEvent[],
    sessions: ReadonlyMap<string, SessionFacts>,
  ): Promise<Set<string>> {
    const ids = [
      ...new Set(
        events
          .filter((event) => sessions.get(event.playbackSessionId ?? '')?.episodeId !== event.episodeId)
          .map(({ episodeId }) => episodeId),
      ),
    ];
    const open = new Set<string>();
    if (ids.length === 0) return open;
    const viewer = await this.users.viewerContext(actor, this.context.get().countryCode);
    for (let from = 0; from < ids.length; from += ACCESS_PAGE) {
      const decisions = await this.access.resolveMany(viewer, ids.slice(from, from + ACCESS_PAGE));
      for (const [episodeId, { status }] of decisions) if (status === 'ALLOW') open.add(episodeId);
    }
    return open;
  }

  /** Returns the episodes that this batch completed for the first time. */
  private async store(actor: Watcher, reports: readonly Report[], now: Date): Promise<string[]> {
    const rule = await this.settings.get('analytics.valid_view');
    const episodeIds = [...new Set(reports.map(({ episodeId }) => episodeId))].sort();
    const sessions = new Map(reports.flatMap(({ session }) => (session ? [[session.id, session]] : [])));
    return this.prisma.inTransaction(async (tx) => {
      await lockProgress(tx, ownerId(actor));
      const progress = new Map(
        (
          await tx.watchProgress.findMany({
            where: { ...ownerOf(actor), episodeId: { in: episodeIds } },
          })
        ).map((row) => [row.episodeId, row]),
      );
      const views = new Map(
        (await this.viewsOf(tx, actor, [...sessions.values()])).map((row) => [row.playbackSessionId!, row]),
      );
      const fresh = reports.filter(
        ({ session, clientTs }) =>
          session === null || !isRepeated(clientTs, session, views.get(session.id)?.endedAt ?? null),
      );
      const firstCompleted: string[] = [];
      for (const episodeId of episodeIds) {
        const own = fresh.filter((report) => report.episodeId === episodeId);
        if (own.length > 0 && (await this.advance(tx, actor, own, progress.get(episodeId) ?? null, now)))
          firstCompleted.push(episodeId);
      }
      for (const session of sessions.values()) {
        const own = fresh.filter((report) => report.session?.id === session.id);
        if (own.length > 0)
          await this.count(tx, actor, session, own, views.get(session.id) ?? null, { now, rule });
      }
      return firstCompleted;
    });
  }

  /** Rows of these sessions. The start of the oldest one lets the index by owner and time do the work. */
  private viewsOf(tx: Tx, actor: Watcher, sessions: readonly SessionFacts[]): Promise<WatchHistory[]> {
    if (sessions.length === 0) return Promise.resolve([]);
    const oldest = Math.min(...sessions.map(({ createdAt }) => createdAt.getTime()));
    return tx.watchHistory.findMany({
      where: {
        ...ownerOf(actor),
        startedAt: { gte: new Date(oldest - CLOCK_TOLERANCE_MS) },
        playbackSessionId: { in: sessions.map(({ id }) => id) },
      },
    });
  }

  /**
   * The position of one episode. The later moment wins, `completed` and the farthest position never go back. True when
   * this completed the episode for the first time.
   */
  private async advance(
    tx: Tx,
    actor: Watcher,
    reports: readonly Report[],
    before: WatchProgress | null,
    now: Date,
  ): Promise<boolean> {
    const latest = reports.reduce((last, report) => (report.at >= last.at ? report : last));
    const { episode, episodeId } = latest;
    const durationMs = episode.durationMs!;
    const wins =
      before === null ||
      latest.at > before.clientTs ||
      // A phone with a slow clock: all its reports are as old as their session.
      (latest.session !== null && latest.at.getTime() === before.clientTs.getTime());
    const reached = Math.max(before?.maxPositionMs ?? 0, ...reports.map(({ positionMs }) => positionMs));
    const completing = reports.find(({ positionMs }) => isCompletedAt(positionMs, episode));
    const isFirstCompletion = completing !== undefined && before?.completed !== true;
    const clientTs = wins ? latest.at : before.clientTs;
    const data = {
      // A new cut can be shorter than the one that was watched.
      positionMs: Math.min(wins ? latest.positionMs : before.positionMs, durationMs),
      maxPositionMs: Math.min(reached, durationMs),
      durationMs,
      completed: before?.completed === true || completing !== undefined,
      completedAt: before?.completedAt ?? completing?.at ?? null,
      audioLanguageCode: (wins ? latest.audioLanguage : null) ?? before?.audioLanguageCode ?? null,
      platform: wins ? this.context.get().platform : before.platform,
      clientTs,
      serverTs: wins ? now : before.serverTs,
      // Time of watching, so that lists sorted by it stay right when an offline queue arrives late.
      updatedAt: clientTs,
    };
    const { seriesId } = episode.facts;
    if (before) await tx.watchProgress.update({ where: { id: before.id }, data });
    else await tx.watchProgress.create({ data: { ...ownerOf(actor), episodeId, seriesId, ...data } });
    if (!isFirstCompletion) return false;
    await this.outbox.publish(tx, 'episode.completed', {
      userId: actor.kind === 'user' ? actor.userId : null,
      guestSessionId: actor.kind === 'guest' ? actor.guestSessionId : null,
      episodeId,
      seriesId,
    });
    return true;
  }

  /** Watch time of one session, and whether it is a valid view (BR-765). */
  private async count(
    tx: Tx,
    actor: Watcher,
    session: SessionFacts,
    reports: readonly Report[],
    before: WatchHistory | null,
    { now, rule }: { now: Date; rule: ValidViewRule },
  ): Promise<void> {
    const first = reports[0]!;
    const last = reports.reduce((latest, report) => (report.at >= latest.at ? report : latest));
    const { episode } = first;
    // The history of a session runs on the clock of its phone, so that a batch that comes again changes nothing.
    const seen = reports.map(({ clientTs }) => sessionMomentOf(clientTs, session, now).getTime());
    const earliest = session.createdAt.getTime() - CLOCK_TOLERANCE_MS;
    const startedAt =
      before?.startedAt ?? new Date(Math.min(now.getTime(), Math.max(earliest, seen[0]! - first.watchedMs)));
    const told = reports.reduce((sum, report) => sum + report.watchedMs, 0);
    const passed = now.getTime() - (before?.updatedAt ?? session.createdAt).getTime();
    const time = watchedTime(
      told,
      passed,
      reports.every(({ clientTs }) => isPlausible(clientTs, session, now)),
    );
    const watchedMs = (before?.watchedMs ?? 0) + time.watchedMs;
    const endedAt = new Date(Math.max(before?.endedAt?.getTime() ?? 0, startedAt.getTime(), ...seen));
    const suspicionReason =
      before?.suspicionReason ?? (time.isImpossible && !before?.validViewAt ? 'IMPOSSIBLE_SPEED' : null);
    const isView =
      !before?.validViewAt &&
      suspicionReason === null &&
      isLongEnough(watchedMs, episode.durationMs!, rule) &&
      !(await this.wasViewed(tx, actor, session, startedAt, rule));
    const isCompleting = reports.some(({ positionMs }) => isCompletedAt(positionMs, episode));
    const audioLanguageCode =
      last.audioLanguage ?? before?.audioLanguageCode ?? session.audioLanguageCode ?? null;
    const data = {
      endedAt,
      watchedMs,
      endPositionMs: last.positionMs,
      audioLanguageCode,
      completed: before?.completed === true || isCompleting,
      suspicionReason,
      validViewAt: before?.validViewAt ?? (isView ? last.at : null),
      // When the server heard from this session: the clock that limits the next report.
      updatedAt: now,
    };
    const { seriesId } = episode.facts;
    const accessSource = session.accessSource as ViewSource;
    if (before) await tx.watchHistory.update({ where: { id: before.id }, data });
    else
      await tx.watchHistory.create({
        data: {
          ...ownerOf(actor),
          ...data,
          episodeId: session.episodeId,
          seriesId,
          playbackSessionId: session.id,
          accessSource,
          startedAt,
          startPositionMs: Math.max(0, first.positionMs - first.watchedMs),
          platform: this.context.get().platform,
          countryCode: session.countryCode,
        },
      });
    if (!isCompleting || before?.completed || audioLanguageCode === null) return;
    await this.analytics.track(
      tx,
      'playback_complete',
      { seriesId, episodeId: session.episodeId, accessSource, audioLanguage: audioLanguageCode },
      subjectOf(actor),
    );
  }

  private async wasViewed(
    tx: Tx,
    actor: Watcher,
    session: SessionFacts,
    startedAt: Date,
    { dedupeMinutes }: ValidViewRule,
  ): Promise<boolean> {
    const other = await tx.watchHistory.findFirst({
      where: {
        ...ownerOf(actor),
        episodeId: session.episodeId,
        playbackSessionId: { not: session.id },
        validViewAt: { gt: addMs(startedAt, -dedupeMinutes * MINUTE) },
      },
      select: { id: true },
    });
    return other !== null;
  }
}

/** A clock outside of these limits is wrong: the report was made after its session began and before it arrived. */
const isPlausible = (clientTs: string, { createdAt }: SessionFacts, now: Date): boolean =>
  Date.parse(clientTs) >= createdAt.getTime() && Date.parse(clientTs) <= now.getTime();
