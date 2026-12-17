import { Injectable } from '@nestjs/common';
import type { RefreshToken, Session } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { MailService } from '../../kernel/mail/mail.service';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { DAY, HOUR, MINUTE, SECOND, addMs } from '../../kernel/util/time';
import { AccessTokenService } from './access-token.service';
import type { RevokeReason, SessionView } from './auth.types';
import { RolesService } from './roles.service';

/** ROLE-003 */
export const STAFF_ABSOLUTE_MS = 12 * HOUR;
export const STAFF_IDLE_MS = 30 * MINUTE;
/** A viewer who keeps using the app signs in once a year. */
const VIEWER_ABSOLUTE_MS = 365 * DAY;
/** A replaced token may come again within this time: a lost answer, or two tabs (ARCHITECTURE section 20.1). */
const REUSE_GRACE_MS = 10 * SECOND;

export interface IssuedTokens {
  userId: string;
  sessionId: string;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
}
export interface OpenSession {
  /** Fixed by the sign-in ticket, so a ticket opens one session at most. */
  sessionId: string;
  userId: string;
  deviceId: string | null;
  mfaVerified: boolean;
}

type RefreshOutcome =
  | { tokens: IssuedTokens }
  | { refused: 'REFRESH_TOKEN_INVALID' | 'REFRESH_TOKEN_REUSED' | 'STAFF_SESSION_EXPIRED' };

export const isExpired = (
  session: Pick<Session, 'absoluteExpiresAt' | 'idleExpiresAt'>,
  now: Date,
): boolean =>
  session.absoluteExpiresAt <= now || (session.idleExpiresAt !== null && session.idleExpiresAt <= now);

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly cache: CacheService,
    private readonly accessTokens: AccessTokenService,
    private readonly roles: RolesService,
    private readonly outbox: OutboxService,
    private readonly security: SecurityEventsService,
    private readonly mail: MailService,
  ) {}

  /** Signed-in devices, the last used first. */
  list(userId: string): Promise<SessionView[]> {
    return this.active(this.prisma, userId);
  }

  async active(db: Tx, userId: string): Promise<SessionView[]> {
    const now = this.clock.now();
    const rows = await db.session.findMany({
      where: {
        userId,
        revokedAt: null,
        absoluteExpiresAt: { gt: now },
        OR: [{ idleExpiresAt: null }, { idleExpiresAt: { gt: now } }],
      },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      deviceId: row.deviceId,
      platform: row.clientType,
      deviceName: row.deviceName,
      countryCode: row.countryCode,
      isStaffSession: row.isStaffSession,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
    }));
  }

  /**
   * Opens a session. With roles and a verified second factor it is a staff session. An older session of the same device
   * ends, so signing in again on one phone does not use up the device limit.
   */
  async open(tx: Tx, input: OpenSession): Promise<IssuedTokens> {
    const now = this.clock.now();
    const context = this.context.get();
    const { roles } = await this.roles.permissionsOf(input.userId, tx);
    const isStaffSession = roles.length > 0 && input.mfaVerified;
    if (input.deviceId !== null) {
      const previous = await tx.session.findMany({
        where: { userId: input.userId, deviceId: input.deviceId, revokedAt: null },
        select: { id: true },
      });
      for (const { id } of previous) await this.end(tx, id, input.userId, 'LOGOUT');
    }
    const absoluteExpiresAt = addMs(now, isStaffSession ? STAFF_ABSOLUTE_MS : VIEWER_ABSOLUTE_MS);
    const session = await tx.session.create({
      data: {
        id: input.sessionId,
        userId: input.userId,
        deviceId: input.deviceId,
        clientType: context.platform,
        deviceName: deviceName(context.userAgent, context.platform),
        userAgent: context.userAgent,
        ipHash: context.ipHash,
        countryCode: context.countryCode,
        isStaffSession,
        mfaVerifiedAt: input.mfaVerified ? now : null,
        authenticatedAt: now,
        absoluteExpiresAt,
        idleExpiresAt: isStaffSession
          ? addMs(now, STAFF_IDLE_MS)
          : this.refreshExpiry(now, absoluteExpiresAt),
        lastSeenAt: now,
        createdAt: now,
      },
    });
    const { tokens } = await this.issue(tx, session, now);
    return tokens;
  }

  /** Makes the current session a staff session after its owner proved the second factor. */
  async elevate(tx: Tx, sessionId: string, userId: string): Promise<void> {
    const now = this.clock.now();
    const { roles } = await this.roles.permissionsOf(userId, tx);
    const session = await tx.session.findUniqueOrThrow({ where: { id: sessionId } });
    const staff = roles.length > 0 && !session.isStaffSession;
    await tx.session.update({
      where: { id: sessionId },
      data: {
        mfaVerifiedAt: now,
        authenticatedAt: now,
        ...(staff
          ? {
              isStaffSession: true,
              absoluteExpiresAt: addMs(now, STAFF_ABSOLUTE_MS),
              idleExpiresAt: addMs(now, STAFF_IDLE_MS),
            }
          : {}),
      },
    });
    this.forget(tx, sessionId);
  }

  /** G-REAUTH without a second factor. */
  async confirm(tx: Tx, sessionId: string): Promise<void> {
    await tx.session.update({ where: { id: sessionId }, data: { authenticatedAt: this.clock.now() } });
    this.forget(tx, sessionId);
  }

  /** AUTH-004. The outcome is returned, not thrown, because ending the session must be committed. */
  async refresh(refreshToken: string): Promise<IssuedTokens> {
    const outcome = await this.prisma.inTransaction((tx) => this.rotate(tx, refreshToken));
    if ('refused' in outcome) throw new AppError(outcome.refused);
    return outcome.tokens;
  }

  private async rotate(tx: Tx, refreshToken: string): Promise<RefreshOutcome> {
    const tokenHash = this.crypto.hashToken(refreshToken);
    const found = await tx.refreshToken.findUnique({ where: { tokenHash }, select: { sessionId: true } });
    if (!found) return { refused: 'REFRESH_TOKEN_INVALID' };
    // The session row is the lock of all its tokens. Read the token again behind it.
    await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${found.sessionId}::uuid FOR UPDATE`;
    const token = await tx.refreshToken.findUniqueOrThrow({
      where: { tokenHash },
      include: { session: { include: { user: { select: { status: true } } } } },
    });
    const { session } = token;
    const now = this.clock.now();
    if (session.revokedAt !== null || session.user.status === 'DELETED')
      return { refused: 'REFRESH_TOKEN_INVALID' };
    if (token.rotatedAt !== null) {
      const live = (await this.isHonestRepeat(tx, token, session, now))
        ? await this.liveSuccessor(tx, token, refreshToken)
        : null;
      if (!live) {
        await this.punishReuse(tx, session);
        return { refused: 'REFRESH_TOKEN_REUSED' };
      }
      if (isExpired(session, now)) return { refused: expiredCode(session) };
      return { tokens: this.tokensOf(session, live.value, live.row.expiresAt) };
    }
    if (token.revokedAt !== null || token.expiresAt <= now) return { refused: 'REFRESH_TOKEN_INVALID' };
    if (isExpired(session, now)) return { refused: expiredCode(session) };
    return { tokens: await this.replace(tx, token, refreshToken, session, now) };
  }

  private async replace(
    tx: Tx,
    token: RefreshToken,
    value: string,
    session: Session,
    now: Date,
  ): Promise<IssuedTokens> {
    const { tokens, tokenId } = await this.issue(tx, session, now, this.successorOf(value));
    await tx.refreshToken.update({
      where: { id: token.id },
      data: { rotatedAt: now, replacedByTokenId: tokenId },
    });
    const { countryCode, ipHash, userAgent } = this.context.get();
    await tx.session.update({
      where: { id: session.id },
      data: {
        countryCode,
        ipHash,
        userAgent,
        // A refresh is made by a timer, not by a person, so it must not keep a staff session awake.
        ...(session.isStaffSession
          ? {}
          : { lastSeenAt: now, idleExpiresAt: this.refreshExpiry(now, session.absoluteExpiresAt) }),
      },
    });
    return tokens;
  }

  /** An answer that got lost, or several tabs that refresh at once. Only within seconds and from the same device. */
  private async isHonestRepeat(tx: Tx, token: RefreshToken, session: Session, now: Date): Promise<boolean> {
    if (token.rotatedAt === null || now.getTime() - token.rotatedAt.getTime() > REUSE_GRACE_MS) return false;
    const { installIdHash, userAgent } = this.context.get();
    if (session.deviceId !== null) {
      const device = await tx.device.findUnique({
        where: { id: session.deviceId },
        select: { installIdHash: true },
      });
      return device !== null && device.installIdHash === installIdHash;
    }
    return session.userAgent === userAgent;
  }

  /**
   * The unused token that replaced this one. Every repeat gets the same value, so it does not matter whose answer a
   * browser with several tabs receives last.
   */
  private async liveSuccessor(
    tx: Tx,
    token: RefreshToken,
    sent: string,
  ): Promise<{ row: RefreshToken; value: string } | null> {
    if (token.replacedByTokenId === null) return null;
    const row = await tx.refreshToken.findUniqueOrThrow({ where: { id: token.replacedByTokenId } });
    const value = this.successorOf(sent);
    const isLive =
      row.rotatedAt === null && row.revokedAt === null && row.tokenHash === this.crypto.hashToken(value);
    return isLive ? { row, value } : null;
  }

  /** Follows from the old token, but only with the key of the server. Nothing readable has to be stored for a repeat. */
  private successorOf(value: string): string {
    return this.crypto.mac('refresh-token', value).toString('base64url');
  }

  private async punishReuse(tx: Tx, session: Session): Promise<void> {
    await this.end(tx, session.id, session.userId, 'REUSE_DETECTED');
    await this.security.recordInTx(tx, {
      type: 'REFRESH_TOKEN_REUSED',
      severity: 'HIGH',
      userId: session.userId,
      sessionId: session.id,
    });
    const user = await tx.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { email: true, uiLocale: true },
    });
    if (user.email !== null) {
      await this.mail.queue(tx, {
        toUserId: session.userId,
        toEmail: user.email,
        template: 'auth.session-ended',
        locale: user.uiLocale,
        params: {},
      });
    }
  }

  private async issue(
    tx: Tx,
    session: Session,
    now: Date,
    refreshToken = this.crypto.randomToken(),
  ): Promise<{ tokens: IssuedTokens; tokenId: string }> {
    const refreshExpiresAt = this.refreshExpiry(now, session.absoluteExpiresAt);
    const { id } = await tx.refreshToken.create({
      data: {
        sessionId: session.id,
        tokenHash: this.crypto.hashToken(refreshToken),
        issuedAt: now,
        expiresAt: refreshExpiresAt,
        createdAt: now,
      },
      select: { id: true },
    });
    return { tokenId: id, tokens: this.tokensOf(session, refreshToken, refreshExpiresAt) };
  }

  private tokensOf(session: Session, refreshToken: string, refreshExpiresAt: Date): IssuedTokens {
    const access = this.accessTokens.issue(session.userId, session.id, session.absoluteExpiresAt);
    return {
      userId: session.userId,
      sessionId: session.id,
      accessToken: access.token,
      accessExpiresAt: access.expiresAt,
      refreshToken,
      refreshExpiresAt,
    };
  }

  private refreshExpiry(now: Date, absolute: Date): Date {
    const sliding = addMs(now, this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY);
    return sliding < absolute ? sliding : absolute;
  }

  /** Ends one session. Already ended: nothing happens. */
  async revoke(tx: Tx, sessionId: string, reason: RevokeReason): Promise<void> {
    const session = await tx.session.findUnique({ where: { id: sessionId }, select: { userId: true } });
    if (session) await this.end(tx, sessionId, session.userId, reason);
  }

  /** Returns the number of sessions that ended. */
  async revokeAll(tx: Tx, userId: string, reason: RevokeReason, exceptSessionId?: string): Promise<number> {
    const sessions = await tx.session.findMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    let ended = 0;
    for (const { id } of sessions) ended += (await this.end(tx, id, userId, reason)) ? 1 : 0;
    return ended;
  }

  /** The session that a refresh token belongs to, dead or alive. */
  async sessionIdOfRefreshToken(refreshToken: string): Promise<string | null> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.crypto.hashToken(refreshToken) },
      select: { sessionId: true },
    });
    return row?.sessionId ?? null;
  }

  private async end(tx: Tx, sessionId: string, userId: string, reason: RevokeReason): Promise<boolean> {
    const now = this.clock.now();
    const { count } = await tx.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revokeReason: reason },
    });
    if (count === 0) return false;
    await tx.refreshToken.updateMany({ where: { sessionId, revokedAt: null }, data: { revokedAt: now } });
    await this.outbox.publish(tx, 'session.revoked', { sessionId, userId, reason });
    if (reason !== 'LOGOUT') {
      await this.security.recordInTx(tx, {
        type: 'SESSION_REVOKED',
        severity: 'INFO',
        userId,
        sessionId,
        signals: { reason },
      });
    }
    this.forget(tx, sessionId);
    return true;
  }

  private forget(tx: Tx, sessionId: string): void {
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`session:${sessionId}`));
  }
}

const expiredCode = (session: Pick<Session, 'isStaffSession'>) =>
  session.isStaffSession ? ('STAFF_SESSION_EXPIRED' as const) : ('REFRESH_TOKEN_INVALID' as const);

/** A name people recognize in the list of devices, for example "Chrome on Windows". */
export function deviceName(userAgent: string | null, platform: string): string {
  const ua = userAgent ?? '';
  const system = [
    ['iPhone', /iPhone/],
    ['iPad', /iPad/],
    ['Android', /Android/],
    ['Windows', /Windows/],
    ['macOS', /Mac OS X|Macintosh/],
    ['Linux', /Linux/],
  ].find(([, pattern]) => (pattern as RegExp).test(ua))?.[0] as string | undefined;
  if (platform !== 'WEB') return system ?? (platform === 'IOS' ? 'iPhone' : 'Android');
  const browser = [
    ['Edge', /Edg(e|A|iOS)?\//],
    ['Opera', /OPR\//],
    ['Yandex Browser', /YaBrowser\//],
    ['Samsung Internet', /SamsungBrowser\//],
    ['Firefox', /(Firefox|FxiOS)\//],
    ['Chrome', /(Chrome|CriOS)\//],
    ['Safari', /Safari\//],
  ].find(([, pattern]) => (pattern as RegExp).test(ua))?.[0] as string | undefined;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Web browser';
}
