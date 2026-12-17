import { COOKIES } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import { ANONYMOUS, type Actor, type UserActor } from '../../kernel/context/actor';
import { bearerToken, cookieOf, guestHeaderToken } from '../../kernel/http/cookies';
import type { AccountStatePort, ActorResolver } from '../../kernel/ports/ports';
import { MINUTE, addMs } from '../../kernel/util/time';
import { AccessTokenService } from './access-token.service';
import { GuestsService } from './guests.service';
import { RolesService } from './roles.service';
import { STAFF_IDLE_MS, SessionsService, isExpired } from './sessions.service';

const SNAPSHOT_TTL_SECONDS = 30;
/** `last_seen_at` is for people, so it need not be exact. */
const VIEWER_TOUCH_MS = 5 * MINUTE;
const STAFF_TOUCH_MS = MINUTE;

type Snapshot = NonNullable<Awaited<ReturnType<SessionActorResolver['load']>>>;

/** Turns the credentials of a request into an actor. Provided to the kernel as ACTOR_RESOLVER. */
@Injectable()
export class SessionActorResolver implements ActorResolver, AccountStatePort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly accessTokens: AccessTokenService,
    private readonly guests: GuestsService,
    private readonly roles: RolesService,
    private readonly sessions: SessionsService,
  ) {}

  async resolve(req: Request, { fresh }: { fresh: boolean }): Promise<Actor> {
    const bearer = bearerToken(req);
    if (bearer !== null) return this.userOf(bearer, fresh);
    const guestHeader = guestHeaderToken(req);
    if (guestHeader !== null) return this.guestOf(guestHeader);
    const accessCookie = cookieOf(req, COOKIES.accessToken);
    if (accessCookie !== null) return this.userOf(accessCookie, fresh);
    const guestCookie = cookieOf(req, COOKIES.guestToken);
    if (guestCookie !== null) return this.guestOf(guestCookie);
    return ANONYMOUS;
  }

  /** Ids named by authentic cookies, also of sessions that have ended. The CSRF token must belong to one of them. */
  async cookieBindings(req: Request): Promise<string[]> {
    const ids: string[] = [];
    const accessCookie = cookieOf(req, COOKIES.accessToken);
    if (accessCookie !== null) {
      const token = this.accessTokens.inspect(accessCookie);
      if (token.state !== 'INVALID') ids.push(token.claims.sid);
    }
    const refreshCookie = cookieOf(req, COOKIES.refreshToken);
    if (ids.length === 0 && refreshCookie !== null) {
      const sessionId = await this.sessions.sessionIdOfRefreshToken(refreshCookie);
      if (sessionId !== null) ids.push(sessionId);
    }
    const guest = await this.guestOfCookie(req);
    if (guest) ids.push(guest.id);
    return ids;
  }

  async guestOfCookie(req: Request): Promise<{ id: string } | null> {
    const token = cookieOf(req, COOKIES.guestToken);
    return token === null ? null : this.guests.find(token);
  }

  async stateOf(
    userId: string,
  ): Promise<{ mfaEnabled: boolean; suspendedUntil: Date | null; deletionScheduledFor: Date | null } | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaEnabled: true, suspendedUntil: true, deletionScheduledFor: true },
    });
  }

  private async userOf(token: string, fresh: boolean): Promise<UserActor> {
    const access = this.accessTokens.inspect(token);
    if (access.state === 'INVALID') throw new AppError('UNAUTHORIZED');
    if (access.state === 'EXPIRED') throw new AppError('TOKEN_EXPIRED');
    const { sid, sub } = access.claims;
    const snapshot = fresh
      ? await this.load(sid)
      : (
          await this.cache.wrap(
            `session:${sid}`,
            SNAPSHOT_TTL_SECONDS,
            async () => ({ row: await this.load(sid) }),
            [`session:${sid}`, `user:${sub}`],
          )
        ).row;
    if (!snapshot || snapshot.userId !== sub || snapshot.user.status === 'DELETED')
      throw new AppError('UNAUTHORIZED');
    if (isExpired(snapshot, this.clock.now())) {
      throw new AppError(snapshot.isStaffSession ? 'STAFF_SESSION_EXPIRED' : 'UNAUTHORIZED');
    }
    await this.touch(snapshot);
    const { user, access: held } = snapshot;
    return {
      kind: 'user',
      userId: snapshot.userId,
      sessionId: snapshot.id,
      deviceId: snapshot.deviceId,
      status: user.status,
      isTestAccount: user.isTestAccount,
      emailVerified: user.emailVerifiedAt !== null,
      authenticatedAt: snapshot.authenticatedAt,
      isStaffSession: snapshot.isStaffSession,
      mfaVerifiedAt: snapshot.mfaVerifiedAt,
      roles: held.roles,
      permissions: snapshot.isStaffSession ? held.permissions : [],
    };
  }

  private async guestOf(token: string): Promise<Actor> {
    const guest = await this.guests.findActive(token);
    if (!guest) throw new AppError('UNAUTHORIZED');
    return { kind: 'guest', guestSessionId: guest.id, deviceId: guest.deviceId };
  }

  /** Public only for the type above. */
  async load(sessionId: string) {
    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, revokedAt: null },
      select: {
        id: true,
        userId: true,
        deviceId: true,
        isStaffSession: true,
        mfaVerifiedAt: true,
        authenticatedAt: true,
        absoluteExpiresAt: true,
        idleExpiresAt: true,
        lastSeenAt: true,
        user: { select: { status: true, isTestAccount: true, emailVerifiedAt: true } },
      },
    });
    if (!session) return null;
    return { ...session, access: await this.roles.permissionsOf(session.userId) };
  }

  /** Staff: 30 minutes without a request end the session, so every request moves the end. */
  private async touch(session: Snapshot): Promise<void> {
    const now = this.clock.now();
    const every = session.isStaffSession ? STAFF_TOUCH_MS : VIEWER_TOUCH_MS;
    if (now.getTime() - session.lastSeenAt.getTime() < every) return;
    const idleExpiresAt = session.isStaffSession ? addMs(now, STAFF_IDLE_MS) : session.idleExpiresAt;
    await this.prisma.session.updateMany({
      where: { id: session.id, revokedAt: null, lastSeenAt: { lt: now } },
      data: { lastSeenAt: now, idleExpiresAt },
    });
    // The cached copy is the same object, so the next request does not write again.
    session.lastSeenAt = now;
    session.idleExpiresAt = idleExpiresAt;
  }
}
