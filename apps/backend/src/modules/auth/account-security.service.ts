import type {
  LinkedAccount,
  OAuthCredential,
  SecurityEventItem,
  SecurityEventType,
  SecurityOverview,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/sqlstate';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { MailService } from '../../kernel/mail/mail.service';
import { ANALYTICS_TRACKER, PortsService, type AnalyticsTrackerPort } from '../../kernel/ports/ports';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../kernel/util/pagination';
import { DAY, HOUR, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { DevicesService } from './devices.service';
import { EmailLinksService } from './email-links.service';
import { MfaService } from './mfa.service';
import { OidcVerifier, type OAuthProviderKey } from './oidc.verifier';
import { PasswordService } from './password.service';
import { RegistrationService } from './registration.service';
import { RolesService } from './roles.service';
import { SessionsService, deviceName } from './sessions.service';
import { PROVIDER_ENUM, SignInService, type SignInStep } from './sign-in.service';

/** What a person understands and can act on. Technical refusals stay in the security center of the staff. */
const VISIBLE_EVENTS: SecurityEventType[] = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'NEW_DEVICE_LOGIN',
  'MFA_ENROLLED',
  'MFA_DISABLED',
  'MFA_FAILED',
  'RECOVERY_CODE_USED',
  'PASSWORD_RESET_REQUESTED',
  'PASSWORD_CHANGED',
  'REFRESH_TOKEN_REUSED',
  'SESSION_REVOKED',
];
const EVENTS_SHOWN_MS = 90 * DAY;
/** Links to one account, whatever the network address of the caller. */
const MAX_LINKS_PER_HOUR = 5;

/** What people change about the safety of their account: address, password, providers and devices. */
@Injectable()
export class AccountSecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly cache: CacheService,
    private readonly passwords: PasswordService,
    private readonly links: EmailLinksService,
    private readonly mfa: MfaService,
    private readonly oidc: OidcVerifier,
    private readonly devices: DevicesService,
    private readonly roles: RolesService,
    private readonly sessions: SessionsService,
    private readonly signIn: SignInService,
    private readonly registration: RegistrationService,
    private readonly security: SecurityEventsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly ports: PortsService,
  ) {}

  // ---- e-mail address ----

  async verifyEmail(token: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const { userId, targetEmail } = await this.links.consume(tx, token, 'VERIFY_EMAIL');
      await this.confirmAddress(tx, userId, targetEmail);
    });
  }

  async resendVerification(actor: UserActor): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId } });
      if (user.emailVerifiedAt || !(await this.mayMail(tx, user.id))) return;
      await this.registration.sendVerification(tx, user);
    });
  }

  /** The answer never says whether the new address belongs to somebody. */
  async requestEmailChange(actor: UserActor, newEmail: string): Promise<void> {
    if ((await this.prisma.user.count({ where: { email: newEmail, id: { not: actor.userId } } })) > 0) {
      return this.registration.tellOwner(newEmail);
    }
    await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId } });
      if (user.email?.toLowerCase() === newEmail.toLowerCase() || !(await this.mayMail(tx, user.id))) return;
      const params = await this.links.create(tx, user.id, 'EMAIL_CHANGE', newEmail);
      const common = { toUserId: user.id, locale: user.uiLocale, isTest: user.isTestAccount };
      await this.mail.queue(tx, { ...common, toEmail: newEmail, template: 'auth.change-email', params });
      if (user.email) {
        await this.mail.queue(tx, {
          ...common,
          toEmail: user.email,
          template: 'auth.email-changed',
          params: {},
        });
      }
    });
  }

  async confirmEmailChange(token: string): Promise<void> {
    try {
      await this.prisma.inTransaction(async (tx) => {
        const { userId, targetEmail } = await this.links.consume(tx, token, 'EMAIL_CHANGE');
        const now = this.clock.now();
        await tx.user.update({ where: { id: userId }, data: { email: targetEmail, emailVerifiedAt: now } });
        // A reset link that went to the old address must not open the account any more.
        await tx.emailToken.updateMany({
          where: { userId, consumedAt: null, invalidatedAt: null },
          data: { invalidatedAt: now },
        });
        this.audit.recordSelfService(tx, {
          action: 'auth.email.change',
          entityType: 'user',
          entityId: userId,
        });
        this.forget(tx, userId);
      });
    } catch (error) {
      // Somebody registered with the address since the mail was sent.
      if (isUniqueViolation(error, 'email')) throw new AppError('LINK_INVALID');
      throw error;
    }
  }

  // ---- password ----

  async requestPasswordReset(email: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email } });
      if (!user || user.status === 'DELETED' || !(await this.mayMail(tx, user.id))) return;
      await this.security.recordInTx(tx, {
        type: 'PASSWORD_RESET_REQUESTED',
        severity: 'INFO',
        userId: user.id,
      });
      await this.mail.queue(tx, {
        toUserId: user.id,
        toEmail: email,
        template: 'auth.reset-password',
        locale: user.uiLocale,
        params: await this.links.create(tx, user.id, 'PASSWORD_RESET', email),
        isTest: user.isTestAccount,
      });
    });
  }

  /** A refused password leaves the link usable, because everything rolls back. */
  async resetPassword(token: string, newPassword: string): Promise<SignInStep> {
    const deviceId = (await this.devices.current())?.id ?? null;
    return this.prisma.inTransaction(async (tx) => {
      const { userId, targetEmail } = await this.links.consume(tx, token, 'PASSWORD_RESET');
      const user = await this.confirmAddress(tx, userId, targetEmail);
      await this.setPassword(tx, user, newPassword);
      await this.sessions.revokeAll(tx, userId, 'PASSWORD_RESET');
      await this.track(tx, 'password_reset_completed', user);
      return this.signIn.proceed(tx, user, deviceId, this.signIn.firstFactor('EMAIL'));
    });
  }

  async changePassword(actor: UserActor, newPassword: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId } });
      await this.setPassword(tx, user, newPassword);
      await this.sessions.revokeAll(tx, user.id, 'PASSWORD_RESET', actor.sessionId);
      await this.track(tx, 'password_change', user);
    });
  }

  private async setPassword(tx: Tx, user: User, newPassword: string): Promise<void> {
    this.passwords.requireAcceptable(newPassword, user.email);
    if (user.passwordHash !== null && (await this.passwords.verify(user.passwordHash, newPassword))) {
      throw new AppError('PASSWORD_REJECTED', { reason: 'SAME_AS_CURRENT' });
    }
    const now = this.clock.now();
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await this.passwords.hash(newPassword),
        passwordChangedAt: now,
        failedLoginCount: 0,
        loginLockedUntil: null,
      },
    });
    await tx.emailToken.updateMany({
      where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: now },
    });
    await this.security.recordInTx(tx, { type: 'PASSWORD_CHANGED', severity: 'INFO', userId: user.id });
    if (user.email === null) return;
    await this.mail.queue(tx, {
      toUserId: user.id,
      toEmail: user.email,
      template: 'auth.password-changed',
      locale: user.uiLocale,
      params: {},
      isTest: user.isTestAccount,
    });
  }

  // ---- sign-in providers ----

  async link(
    actor: UserActor,
    provider: OAuthProviderKey,
    credential: OAuthCredential,
  ): Promise<LinkedAccount> {
    const identity = await this.oidc.verify(provider, credential);
    const key = { provider: PROVIDER_ENUM[provider], providerSubject: identity.subject };
    return this.prisma.inTransaction(async (tx) => {
      // Two requests with one provider account: the unique key lets only one row in.
      await tx.oAuthAccount.createMany({
        data: [
          {
            ...key,
            userId: actor.userId,
            email: identity.email,
            isPrivateRelayEmail: identity.isPrivateRelay,
            linkedAt: this.clock.now(),
          },
        ],
        skipDuplicates: true,
      });
      const row = await tx.oAuthAccount.findUniqueOrThrow({ where: { provider_providerSubject: key } });
      if (row.userId !== actor.userId) throw new AppError('OAUTH_ALREADY_LINKED');
      this.audit.recordSelfService(tx, {
        action: 'auth.provider.link',
        entityType: 'user',
        entityId: actor.userId,
        after: { provider },
      });
      return { provider, email: row.email, linkedAt: iso(row.linkedAt) };
    });
  }

  async unlink(actor: UserActor, provider: OAuthProviderKey): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({
        where: { id: actor.userId },
        include: { oauthAccounts: { select: { provider: true } } },
      });
      const removed = PROVIDER_ENUM[provider];
      if (!user.oauthAccounts.some((account) => account.provider === removed))
        throw notFound('linked account');
      const hasAnother = user.oauthAccounts.some((account) => account.provider !== removed);
      if (user.passwordHash === null && !hasAnother) throw new AppError('LAST_SIGN_IN_METHOD');
      await tx.oAuthAccount.deleteMany({ where: { userId: user.id, provider: removed } });
      this.audit.recordSelfService(tx, {
        action: 'auth.provider.unlink',
        entityType: 'user',
        entityId: user.id,
        before: { provider },
      });
    });
  }

  // ---- overview and devices ----

  async overview(actor: UserActor): Promise<SecurityOverview> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: { oauthAccounts: { orderBy: { linkedAt: 'asc' } } },
    });
    const { roles } = await this.roles.permissionsOf(user.id);
    return {
      hasPassword: user.passwordHash !== null,
      passwordChangedAt: isoOrNull(user.passwordChangedAt),
      linkedAccounts: user.oauthAccounts.map((account) => ({
        provider: account.provider === 'GOOGLE' ? 'google' : 'apple',
        email: account.email,
        linkedAt: iso(account.linkedAt),
      })),
      mfa: {
        enabled: user.mfaEnabled,
        enrolledAt: isoOrNull(user.mfaEnrolledAt),
        recoveryCodesLeft: user.mfaEnabled ? await this.mfa.recoveryCodesLeft(user.id) : 0,
        canDisable: user.mfaEnabled && roles.length === 0,
      },
    };
  }

  async events(actor: UserActor, { cursor, limit }: { cursor?: string | undefined; limit: number }) {
    const rows = await this.prisma.securityEvent.findMany({
      where: {
        userId: actor.userId,
        type: { in: VISIBLE_EVENTS },
        occurredAt: { gt: addMs(this.clock.now(), -EVENTS_SHOWN_MS) },
        AND: [keysetWhere('occurredAt', decodeDateCursor(cursor), 'desc')],
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    return toPage(
      rows,
      limit,
      (row) => [iso(row.occurredAt), row.id],
      (row): SecurityEventItem => ({
        id: row.id,
        type: row.type,
        occurredAt: iso(row.occurredAt),
        deviceName: row.userAgent === null ? null : deviceName(row.userAgent, 'WEB'),
        countryCode: row.countryCode,
        sessionId: row.sessionId,
      }),
    );
  }

  /** Somebody else's session is as unknown as a missing one. */
  async endSession(actor: UserActor, sessionId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const session = await tx.session.findFirst({ where: { id: sessionId, userId: actor.userId } });
      if (!session) throw notFound('session');
      await this.sessions.revoke(tx, sessionId, sessionId === actor.sessionId ? 'LOGOUT' : 'LOGOUT_ALL');
      await this.trackRevoked(tx, actor, 'ONE');
    });
  }

  async endAll(actor: UserActor, keepCurrent: boolean): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await this.sessions.revokeAll(
        tx,
        actor.userId,
        'LOGOUT_ALL',
        keepCurrent ? actor.sessionId : undefined,
      );
      await this.trackRevoked(tx, actor, keepCurrent ? 'OTHERS' : 'ALL');
    });
  }

  private async confirmAddress(tx: Tx, userId: string, address: string): Promise<User> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.status === 'DELETED' || user.email?.toLowerCase() !== address.toLowerCase()) {
      throw new AppError('LINK_INVALID');
    }
    if (user.emailVerifiedAt) return user;
    this.forget(tx, userId);
    return tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: this.clock.now() } });
  }

  private async mayMail(tx: Tx, userId: string): Promise<boolean> {
    const recent = await tx.emailToken.count({
      where: { userId, createdAt: { gt: addMs(this.clock.now(), -HOUR) } },
    });
    return recent < MAX_LINKS_PER_HOUR;
  }

  private forget(tx: Tx, userId: string): void {
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
  }

  private async track(
    tx: Tx,
    name: 'password_change' | 'password_reset_completed',
    user: User,
  ): Promise<void> {
    await this.ports
      .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
      ?.track(tx, name, {}, { userId: user.id, isTest: user.isTestAccount });
  }

  private async trackRevoked(tx: Tx, actor: UserActor, scope: 'ONE' | 'OTHERS' | 'ALL'): Promise<void> {
    await this.ports
      .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
      ?.track(tx, 'session_revoked', { scope }, { userId: actor.userId, isTest: actor.isTestAccount });
  }
}
