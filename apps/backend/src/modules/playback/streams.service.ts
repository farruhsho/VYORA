import {
  PLAYBACK_INTERVALS,
  type PlaybackHeartbeatResult,
  type PlaybackStoppedStreams,
  type PlaybackStreamList,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { SECOND, addMs, iso } from '../../kernel/util/time';
import { EntitlementsService } from '../access/entitlements.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { SessionsService } from '../auth/sessions.service';
import { CatalogService } from '../catalog/catalog.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { lockStreams, ownerId, ownerOf, subjectOf, type Watcher } from './owner';
import { CLOCK_TOLERANCE_MS } from './progress-rules';

/** Where a session plays. Browsers send no install id, so there the network address has to do. */
interface Place {
  deviceId: string | null;
  ipHash: string | null;
}
const LEASE = { id: true, deviceId: true, ipHash: true, episodeId: true, createdAt: true } as const;

const isSamePlace = (a: Place, b: Place): boolean =>
  a.deviceId === null && b.deviceId === null ? a.ipHash === b.ipHash : a.deviceId === b.deviceId;

/**
 * How many devices play at once (BR-1421). A session counts as a stream while its lease lives: 60 seconds after the last
 * heartbeat. A player keeps the neighbouring episodes open, so one device has several sessions and at most one lease.
 */
@Injectable()
export class StreamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly entitlements: EntitlementsService,
    private readonly analytics: AnalyticsService,
    private readonly signIns: SessionsService,
    private readonly catalog: CatalogService,
    private readonly titles: CatalogReadService,
  ) {}

  /** The device of this request. */
  place(actor: Watcher): Place {
    return { deviceId: actor.deviceId, ipHash: this.context.get().ipHash };
  }

  /** Streams of other devices fill the plan: say so before the player starts. The heartbeat decides finally. */
  async requireRoom(actor: Watcher): Promise<void> {
    if (actor.kind !== 'user') return;
    const here = this.place(actor);
    const others = (await this.leases(this.prisma, actor)).filter((lease) => !isSamePlace(lease, here));
    if (others.length === 0) return;
    const limit = await this.limitOf(actor);
    if (others.length >= limit) throw await this.refusal(actor, limit);
  }

  async heartbeat(actor: Watcher, sessionId: string): Promise<PlaybackHeartbeatResult> {
    const result = await this.prisma.inTransaction(async (tx) => {
      const now = this.clock.now();
      await lockStreams(tx, ownerId(actor));
      const session = await tx.playbackSession.findFirst({ where: { id: sessionId, ...ownerOf(actor) } });
      if (!session) throw notFound('playback_session');
      if (session.endedAt) return null;
      const open = (await this.leases(tx, actor)).filter(({ id }) => id !== sessionId);
      // A guest session belongs to one device, so all its streams are in one place.
      const isHere = (lease: Place) => actor.kind === 'guest' || isSamePlace(lease, session);
      const isRunning = session.leaseExpiresAt > now;
      const others = open.filter((lease) => !isHere(lease)).length;
      if (!session.isStaffPreview && !isRunning && others > 0 && others >= (await this.limitOf(actor, tx)))
        return null;
      // Only the lease ends. The session of the neighbouring episode stays open: the person may swipe back to it.
      await tx.playbackSession.updateMany({
        where: { id: { in: open.filter(isHere).map(({ id }) => id) } },
        data: { leaseExpiresAt: now },
      });
      const leaseExpiresAt = addMs(now, PLAYBACK_INTERVALS.lease * SECOND);
      await tx.playbackSession.update({
        where: { id: sessionId },
        data: { lastHeartbeatAt: now, leaseExpiresAt },
      });
      return { leaseExpiresAt: iso(leaseExpiresAt) };
    });
    if (!result) throw await this.refusal(actor, await this.limitOf(actor));
    return result;
  }

  /** Ends nothing twice, so the player may repeat it. */
  async end(actor: Watcher, sessionId: string): Promise<void> {
    const where = { id: sessionId, ...ownerOf(actor) };
    const session = await this.prisma.playbackSession.findFirst({ where });
    if (!session) throw notFound('playback_session');
    const now = this.clock.now();
    const { count } = await this.prisma.playbackSession.updateMany({
      where: { ...where, endedAt: null },
      data: { endedAt: now, leaseExpiresAt: now },
    });
    if (count === 0 || session.isStaffPreview) return;
    const [view, progress] = await Promise.all([
      this.prisma.watchHistory.findFirst({
        where: {
          ...ownerOf(actor),
          playbackSessionId: sessionId,
          startedAt: { gte: addMs(session.createdAt, -CLOCK_TOLERANCE_MS) },
        },
      }),
      this.prisma.watchProgress.findFirst({
        where: { ...ownerOf(actor), episodeId: session.episodeId },
      }),
    ]);
    const audioLanguage = view?.audioLanguageCode ?? session.audioLanguageCode;
    // Opened in advance and never played.
    if (!view || !progress || audioLanguage === null) return;
    await this.analytics.track(
      null,
      'playback_session_ended',
      {
        seriesId: view.seriesId,
        episodeId: view.episodeId,
        playbackSessionId: sessionId,
        accessSource: view.accessSource,
        audioLanguage,
        subtitleLanguage: view.subtitleLanguageCode,
        watchedS: view.watchedMs / SECOND,
        maxPositionS: Math.max(view.startPositionMs, view.endPositionMs ?? 0) / SECOND,
        durationS: progress.durationMs / SECOND,
        isRewatch: progress.completedAt !== null && progress.completedAt < view.startedAt,
      },
      subjectOf(actor),
    );
  }

  async list(user: UserActor): Promise<PlaybackStreamList> {
    const [leases, limit, signIns] = await Promise.all([
      this.leases(this.prisma, user),
      this.limitOf(user),
      this.signIns.list(user.userId),
    ]);
    const facts = await this.catalog.episodeFacts(leases.map(({ episodeId }) => episodeId));
    const seriesIds = [...new Set([...facts.values()].map(({ seriesId }) => seriesId))];
    const locale = this.context.get().locale;
    const series =
      seriesIds.length > 0 ? await this.titles.seriesByIds(seriesIds, locale) : new Map<string, never>();
    const here = this.place(user);
    return {
      limit,
      items: leases.flatMap((lease) => {
        const episode = facts.get(lease.episodeId);
        if (!episode) return [];
        const signedIn = signIns.filter(({ deviceId }) => deviceId === lease.deviceId);
        // Several browsers without an id cannot be told apart, so none gets a name.
        const device = lease.deviceId !== null || signedIn.length === 1 ? signedIn[0] : undefined;
        return [
          {
            playbackSessionId: lease.id,
            platform: device?.platform ?? 'WEB',
            deviceName: device?.deviceName ?? null,
            seriesTitle: series.get(episode.seriesId)?.title ?? '',
            episodeNumber: episode.sequenceIndex,
            startedAt: iso(lease.createdAt),
            isThisDevice: isSamePlace(lease, here),
          },
        ];
      }),
    };
  }

  /** The other players hear STREAM_LIMIT at their next heartbeat, and also sessions that only wait there are over. */
  async stopOthers(user: UserActor): Promise<PlaybackStoppedStreams> {
    const here = this.place(user);
    return this.prisma.inTransaction(async (tx) => {
      await lockStreams(tx, user.userId);
      const now = this.clock.now();
      const open = await tx.playbackSession.findMany({
        where: { userId: user.userId, endedAt: null, isStaffPreview: false },
        select: { ...LEASE, leaseExpiresAt: true },
      });
      const others = open.filter((session) => !isSamePlace(session, here));
      await this.close(
        tx,
        others.map(({ id }) => id),
        now,
      );
      return { stopped: others.filter(({ leaseExpiresAt }) => leaseExpiresAt > now).length };
    });
  }

  /** The account was suspended or is being deleted: nothing of it keeps a place or gets a new token. */
  async endAll(userId: string): Promise<void> {
    const now = this.clock.now();
    await this.prisma.playbackSession.updateMany({
      where: { userId, endedAt: null },
      data: { endedAt: now, leaseExpiresAt: now },
    });
  }

  /** STREAM_LIMIT for this person, and the fact for the statistics. */
  async refusal(actor: Watcher, limit: number): Promise<AppError> {
    await this.analytics.track(null, 'stream_limit_hit', { limit }, subjectOf(actor));
    return new AppError('STREAM_LIMIT', { limit });
  }

  /** BR-601. Guests have the free plan. */
  async limitOf(actor: Watcher, tx?: Tx): Promise<number> {
    const plan =
      actor.kind === 'user'
        ? (await this.entitlements.effective(actor.userId, this.clock.now(), tx)).benefits
        : await this.entitlements.freePlan(tx);
    return plan.maxStreams;
  }

  private leases(db: Tx, actor: Watcher) {
    return db.playbackSession.findMany({
      where: {
        ...ownerOf(actor),
        endedAt: null,
        leaseExpiresAt: { gt: this.clock.now() },
        isStaffPreview: false,
      },
      select: LEASE,
      orderBy: { createdAt: 'desc' },
    });
  }

  private async close(tx: Tx, ids: readonly string[], now: Date): Promise<void> {
    await tx.playbackSession.updateMany({
      where: { id: { in: [...ids] } },
      data: { endedAt: now, leaseExpiresAt: now },
    });
  }
}
