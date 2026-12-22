import {
  EVENTS,
  INDEXED_EVENT_PROPERTIES,
  parseClientEvent,
  type ClientEventBatch,
  type ClientEventBatchResult,
  type EventProperties,
  type ServerEventName,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import {
  ANALYTICS_CONSENT,
  PortsService,
  type AnalyticsConsentPort,
  type AnalyticsTrackerPort,
} from '../../kernel/ports/ports';
import { DAY, HOUR, addMs } from '../../kernel/util/time';
import { AttributionService } from './attribution.service';
import { SeriesStatsStore, type SeriesStats, type SeriesStatsWindow } from './series-stats';

export interface EventSubject {
  userId?: string;
  guestSessionId?: string;
  isTest: boolean;
}

/** Clients send events late when they were offline. Older ones count on the oldest day we still accept. */
const MAX_LATENESS_MS = 7 * DAY;

/** One writer of `analytics_events`: facts of the server (`track`) and what clients report (`ingest`). */
@Injectable()
export class AnalyticsService implements AnalyticsTrackerPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly ports: PortsService,
    private readonly stats: SeriesStatsStore,
    private readonly attribution: AttributionService,
  ) {}

  /** Ranking signals for discovery from `series_stats_daily`, which `analytics.rollup` fills (BR-903). */
  seriesStats(
    seriesIds: readonly string[],
    days: number,
    window?: SeriesStatsWindow,
  ): Promise<Map<string, SeriesStats>> {
    return this.stats.seriesStats(seriesIds, days, window);
  }

  /** Records a fact of the server. With `tx` it exists only when the caller's transaction commits. */
  async track<E extends ServerEventName>(
    tx: Tx | null,
    name: E,
    props: EventProperties<E>,
    subject: EventSubject,
  ): Promise<void> {
    const guest = name === 'signup_completed' && tx ? await this.guestBehind(tx, subject) : {};
    await (tx ?? this.prisma).analyticsEvent.create({
      data: {
        ...this.frame(name, props, { ...subject, ...guest }),
        id: this.crypto.newId(),
        occurredAt: this.clock.now(),
      },
    });
  }

  /**
   * A new account keeps the guest session it was made from, and with it the source of the first visit. Only with consent;
   * without it the account came from an unknown place.
   */
  private async guestBehind(tx: Tx, { userId }: EventSubject): Promise<Pick<EventSubject, 'guestSessionId'>> {
    const context = this.context.peek();
    if (!userId || context?.actor.kind !== 'guest') return {};
    if (!(await this.attribution.mayLink(context.actor, context.countryCode))) return {};
    await this.attribution.creditRegistration(tx, userId, context.actor);
    return { guestSessionId: context.actor.guestSessionId };
  }

  /** Stores what the client may send. A repeated batch changes nothing, and without consent nothing is stored. */
  async ingest(
    actor: Actor,
    { appSessionId, locale, events }: ClientEventBatch,
  ): Promise<ClientEventBatchResult> {
    const { countryCode } = this.context.get();
    const consent = this.ports.require<AnalyticsConsentPort>(ANALYTICS_CONSENT);
    if (!(await consent.allows(actor, countryCode))) return { accepted: 0, rejected: [] };

    const subject = subjectOf(actor);
    const now = this.clock.now();
    const earliest = addMs(now, -MAX_LATENESS_MS);
    const rejected: ClientEventBatchResult['rejected'] = [];
    const rows = new Map<string, Prisma.AnalyticsEventCreateManyInput>();
    for (const raw of events) {
      const parsed = parseClientEvent(raw);
      if (!parsed.ok) {
        rejected.push({ id: raw.id, reason: parsed.reason });
        continue;
      }
      const { name, version, properties, tsClient } = parsed.event;
      const sentAt = new Date(tsClient);
      rows.set(raw.id, {
        ...this.frame(name, properties, subject),
        id: raw.id,
        eventVersion: version,
        appSessionId,
        locale,
        tsClient: sentAt,
        // The clock of a phone can be wrong, so it never moves an event into the future or the distant past.
        occurredAt: sentAt > now ? now : sentAt < earliest ? earliest : sentAt,
        serverAuthored: false,
      });
    }
    await this.prisma.inTransaction(async (tx) => {
      // The key contains the time, so the database alone cannot refuse a second copy of an id.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`events:${appSessionId}`}, 0))`;
      const known = await tx.analyticsEvent.findMany({
        where: { id: { in: [...rows.keys()] } },
        select: { id: true },
      });
      for (const { id } of known) rows.delete(id);
      if (rows.size > 0) await tx.analyticsEvent.createMany({ data: [...rows.values()] });
      await this.startSession(tx, appSessionId, actor, subject);
    });
    return { accepted: events.length - rejected.length, rejected };
  }

  /** `session_start` is authored here, once per app session, so a client cannot inflate DAU with it. */
  private async startSession(
    tx: Tx,
    appSessionId: string,
    actor: Actor,
    subject: EventSubject,
  ): Promise<void> {
    const id = this.crypto.derivedId(`session_start:${appSessionId}`);
    if ((await tx.analyticsEvent.count({ where: { id } })) > 0) return;
    const isFirst = await this.isFirstSession(tx, actor);
    await tx.analyticsEvent.create({
      data: {
        ...this.frame('session_start', { isFirst }, subject),
        id,
        appSessionId,
        occurredAt: this.clock.now(),
      },
    });
  }

  private async isFirstSession(tx: Tx, actor: Actor): Promise<boolean> {
    if (actor.kind === 'user') {
      const { userId } = actor;
      return (await tx.analyticsEvent.findFirst({ where: { userId, eventName: 'session_start' } })) === null;
    }
    if (actor.kind !== 'guest') return false;
    // There is no index by guest, and a guest session is created when the app is opened for the first time.
    const guest = await tx.guestSession.findUnique({
      where: { id: actor.guestSessionId },
      select: { createdAt: true },
    });
    return guest !== null && this.clock.now().getTime() - guest.createdAt.getTime() < HOUR;
  }

  private frame(name: keyof typeof EVENTS, props: object, subject: EventSubject) {
    const context = this.context.peek();
    const actor = context?.actor;
    const properties = props as Record<string, unknown>;
    const indexed = Object.fromEntries(
      INDEXED_EVENT_PROPERTIES.flatMap((key) =>
        typeof properties[key] === 'string' ? [[key, properties[key]]] : [],
      ),
    );
    return {
      eventName: name,
      eventVersion: EVENTS[name].version,
      actorType: subject.userId
        ? ('USER' as const)
        : subject.guestSessionId
          ? ('GUEST' as const)
          : ('SYSTEM' as const),
      userId: subject.userId ?? null,
      guestSessionId: subject.guestSessionId ?? null,
      deviceId: actor?.kind === 'user' || actor?.kind === 'guest' ? actor.deviceId : null,
      platform: actor?.kind === 'system' ? null : (context?.platform ?? null),
      appVersion: context?.appVersion ?? null,
      countryCode: context?.countryCode ?? null,
      locale: context?.locale ?? null,
      languageCode: typeof properties.languageCode === 'string' ? properties.languageCode : null,
      properties: props as Prisma.InputJsonValue,
      serverAuthored: true,
      isTest: subject.isTest,
      ...indexed,
    };
  }
}

function subjectOf(actor: Actor): EventSubject {
  if (actor.kind === 'user') return { userId: actor.userId, isTest: actor.isTestAccount };
  if (actor.kind === 'guest') return { guestSessionId: actor.guestSessionId, isTest: false };
  return { isTest: false };
}
