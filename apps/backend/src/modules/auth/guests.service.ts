import { COOKIES, type CreateGuestSessionRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { GuestSession, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { cookieOf, guestHeaderToken } from '../../kernel/http/cookies';
import { ANALYTICS_TRACKER, PortsService, type AnalyticsTrackerPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, HOUR, addMs } from '../../kernel/util/time';
import { DevicesService } from './devices.service';

/** After a declined merge the data stays on the device for a second question (BR-755). */
const DECLINED_TTL_MS = 30 * DAY;
const MAX_MERGE_OFFERS = 2;
/** A guest that comes back moves the end of the session at most once an hour. */
const EXTEND_EVERY_MS = HOUR;

export interface OpenedGuest {
  session: GuestSession;
  token: string;
  isNew: boolean;
}

/** People without an account. They are known by an opaque token, and their data lives 90 days (GUEST-002). */
@Injectable()
export class GuestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly devices: DevicesService,
    private readonly ports: PortsService,
  ) {}

  /** Starts a session, or extends the one of `token`. */
  async open(token: string | null, request: CreateGuestSessionRequest): Promise<OpenedGuest> {
    const now = this.clock.now();
    const context = this.context.get();
    const existing = token === null ? null : await this.findActive(token);
    const ttlMs = (await this.settings.get('guest.session_ttl_days')) * DAY;
    if (existing && token !== null) {
      const session = await this.prisma.guestSession.update({
        where: { id: existing.id },
        data: {
          lastActiveAt: now,
          expiresAt: expiryOf(existing, now, ttlMs),
          countryCode: context.countryCode,
          ...(request.uiLocale ? { uiLocale: request.uiLocale } : {}),
        },
      });
      return { session, token, isNew: false };
    }
    await this.requireServedCountry();
    const device = await this.devices.current();
    const newToken = this.crypto.randomToken();
    const uiLocale = request.uiLocale ?? context.locale;
    const session = await this.prisma.inTransaction(async (tx) => {
      const created = await tx.guestSession.create({
        data: {
          id: this.crypto.newId(),
          tokenHash: this.crypto.hashToken(newToken),
          deviceId: device?.id ?? null,
          platform: context.platform,
          countryCode: context.countryCode,
          uiLocale,
          contentLanguages: [uiLocale],
          lastActiveAt: now,
          expiresAt: addMs(now, ttlMs),
          createdAt: now,
        },
      });
      await this.ports
        .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
        ?.track(tx, 'guest_session_created', {}, { guestSessionId: created.id, isTest: false });
      return created;
    });
    return { session, token: newToken, isNew: true };
  }

  /**
   * BR-1406, for new guests and new accounts. Nobody loses an account by travelling. An unknown country is served: the
   * resolver still refuses every title with a country list there.
   */
  async requireServedCountry(): Promise<void> {
    const { countryCode } = this.context.get();
    if (countryCode === null) return;
    const { mode, countries } = await this.settings.get('platform.served_countries');
    if (countries.includes(countryCode) !== (mode === 'ONLY')) throw new AppError('REGION_NOT_SERVED');
  }

  find(token: string): Promise<GuestSession | null> {
    return this.prisma.guestSession.findUnique({ where: { tokenHash: this.crypto.hashToken(token) } });
  }

  /** A session that can still be used. Being used keeps it alive (BR-751). */
  async findActive(token: string): Promise<GuestSession | null> {
    const session = await this.find(token);
    const now = this.clock.now();
    if (!session || session.expiresAt <= now) return null;
    if (session.status !== 'ACTIVE' && session.status !== 'MERGE_DECLINED') return null;
    if (now.getTime() - session.lastActiveAt.getTime() >= EXTEND_EVERY_MS) {
      const ttlMs = (await this.settings.get('guest.session_ttl_days')) * DAY;
      await this.prisma.guestSession.updateMany({
        where: { id: session.id, status: session.status },
        data: { lastActiveAt: now, expiresAt: expiryOf(session, now, ttlMs) },
      });
    }
    return session;
  }

  /** The guest token that came with a request, also when an account is signed in. */
  tokenOf(req: Request): string | null {
    return guestHeaderToken(req) ?? cookieOf(req, COOKIES.guestToken);
  }

  /** Guest data of this device about which the person was not asked too often (BR-750, BR-755). */
  async mergeable(req: Request): Promise<GuestSession | null> {
    const token = this.tokenOf(req);
    const session = token === null ? null : await this.findActive(token);
    return session && session.mergeOfferCount < MAX_MERGE_OFFERS ? session : null;
  }

  /** Locks the row for a merge or a refusal. */
  async lock(tx: Tx, id: string): Promise<GuestSession | null> {
    await tx.$queryRaw`SELECT id FROM guest_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.guestSession.findUnique({ where: { id } });
  }

  async markMerged(tx: Tx, id: string, userId: string): Promise<void> {
    const now = this.clock.now();
    await tx.guestSession.update({
      where: { id },
      data: { status: 'MERGED', mergedIntoUserId: userId, mergedAt: now },
    });
  }

  async markDeclined(tx: Tx, session: GuestSession): Promise<void> {
    const now = this.clock.now();
    const keepUntil = addMs(now, DECLINED_TTL_MS);
    await tx.guestSession.update({
      where: { id: session.id },
      data: {
        status: 'MERGE_DECLINED',
        mergeDeclinedAt: now,
        mergeOfferCount: Math.min(session.mergeOfferCount + 1, MAX_MERGE_OFFERS),
        expiresAt: keepUntil < session.expiresAt ? keepUntil : session.expiresAt,
      },
    });
  }

  updatePreferences(
    tx: Tx,
    id: string,
    data: Pick<Prisma.GuestSessionUpdateInput, 'uiLocale' | 'contentLanguages' | 'preferences'>,
  ) {
    return tx.guestSession.update({ where: { id }, data });
  }

  /** BR-751, BR-755: everything a guest left behind goes when the session ends. A merged one is only a short trace. */
  async purge(tx: Tx, batch: number): Promise<number> {
    const now = this.clock.now();
    const rows = await tx.guestSession.findMany({
      where: {
        OR: [
          { status: { not: 'MERGED' }, expiresAt: { lte: now } },
          { status: 'MERGED', mergedAt: { lte: addMs(now, -DECLINED_TTL_MS) } },
        ],
      },
      select: { id: true },
      take: batch,
    });
    const { count } = await tx.guestSession.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } });
    return count;
  }

  /** GUEST-005. Everything a guest owns goes with the row. */
  async erase(id: string, tx?: Tx): Promise<void> {
    await (tx ?? this.prisma).guestSession.deleteMany({ where: { id } });
  }
}

/** Data that the person did not want to keep must not live longer because the device is used. */
const expiryOf = (session: GuestSession, now: Date, ttlMs: number): Date =>
  session.status === 'MERGE_DECLINED' ? session.expiresAt : addMs(now, ttlMs);
