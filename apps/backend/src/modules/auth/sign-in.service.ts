import type { LoginRequest, OAuthCredential, ReauthRequest, SecondFactor } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/sqlstate';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { MailService } from '../../kernel/mail/mail.service';
import { ANALYTICS_TRACKER, PortsService, type AnalyticsTrackerPort } from '../../kernel/ports/ports';
import { SecurityEventsService } from '../../kernel/security-events/security-events.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { MINUTE, addMs } from '../../kernel/util/time';
import {
  DEFAULT_MAX_DEVICES,
  DEVICE_LIMIT_POLICY,
  type DeviceLimitPort,
  type SessionView,
} from './auth.types';
import { DevicesService } from './devices.service';
import { LoginThrottleService } from './login-throttle.service';
import { MfaService } from './mfa.service';
import { OidcVerifier, type OAuthProviderKey, type ProviderIdentity } from './oidc.verifier';
import { PasswordService } from './password.service';
import { SessionsService, type IssuedTokens } from './sessions.service';
import { SignInTickets, type PendingSignIn, type SignInMethod } from './sign-in-tickets';

export type SignInStep =
  | { status: 'AUTHENTICATED'; tokens: IssuedTokens }
  | { status: 'MFA_REQUIRED'; ticket: string; expiresAt: Date }
  | {
      status: 'DEVICE_LIMIT';
      ticket: string;
      expiresAt: Date;
      sessions: SessionView[];
      suggestedSessionId: string;
    }
  | { status: 'PROFILE_REQUIRED'; ticket: string; expiresAt: Date; suggestedDisplayName: string | null };

export const PROVIDER_ENUM = { google: 'GOOGLE', apple: 'APPLE' } as const;

type Proven = Pick<PendingSignIn, 'sessionId' | 'mfaVerified' | 'method'> & { isNewAccount?: boolean };

/**
 * Every way to sign in ends in `proceed`: first factor, second factor, device limit, session. No step can be skipped,
 * because only `proceed` opens a session.
 */
@Injectable()
export class SignInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly passwords: PasswordService,
    private readonly throttle: LoginThrottleService,
    private readonly devices: DevicesService,
    private readonly mfa: MfaService,
    private readonly oidc: OidcVerifier,
    private readonly sessions: SessionsService,
    private readonly tickets: SignInTickets,
    private readonly security: SecurityEventsService,
    private readonly mail: MailService,
    private readonly ports: PortsService,
  ) {}

  async withPassword({ email, password }: LoginRequest): Promise<SignInStep> {
    const deviceId = (await this.devices.current())?.id ?? null;
    const step = await this.prisma.inTransaction(async (tx) => {
      const user = await this.checkPassword(tx, email, password, deviceId);
      return user && this.proceed(tx, user, deviceId, this.firstFactor('EMAIL'));
    });
    if (!step) throw new AppError('INVALID_CREDENTIALS');
    return step;
  }

  async withProvider(provider: OAuthProviderKey, credential: OAuthCredential): Promise<SignInStep> {
    const identity = await this.oidc.verify(provider, credential);
    const deviceId = (await this.devices.current())?.id ?? null;
    return this.prisma.inTransaction(async (tx) => {
      const account = await tx.oAuthAccount.findUnique({
        where: {
          provider_providerSubject: { provider: PROVIDER_ENUM[provider], providerSubject: identity.subject },
        },
        include: { user: true },
      });
      if (account) {
        await tx.oAuthAccount.update({ where: { id: account.id }, data: { lastUsedAt: this.clock.now() } });
        return this.proceed(tx, account.user, deviceId, this.firstFactor(PROVIDER_ENUM[provider]));
      }
      return this.newIdentity(tx, identity);
    });
  }

  async withSecondFactor(ticket: string, factor: SecondFactor): Promise<SignInStep> {
    const pending = this.tickets.open(ticket, 'MFA');
    const deviceId = (await this.devices.current())?.id ?? null;
    return this.mfa.orCommitFailure(async (tx) => {
      const user = await this.userOfTicket(tx, pending);
      if (!(await this.mfa.check(tx, user.id, factor))) return null;
      return this.proceed(tx, user, deviceId, { ...pending, mfaVerified: true });
    });
  }

  async afterSigningOut(ticket: string, sessionId: string): Promise<SignInStep> {
    const pending = this.tickets.open(ticket, 'DEVICE_LIMIT');
    const deviceId = (await this.devices.current())?.id ?? null;
    return this.prisma.inTransaction(async (tx) => {
      const user = await this.userOfTicket(tx, pending);
      const active = await this.sessions.active(tx, user.id);
      // Somebody else's session, or one that ended meanwhile: nothing to do, the limit is checked again below.
      if (active.some(({ id }) => id === sessionId))
        await this.sessions.revoke(tx, sessionId, 'DEVICE_LIMIT');
      return this.proceed(tx, user, deviceId, pending);
    });
  }

  /** Opens the session, or says what is still missing. */
  async proceed(tx: Tx, user: User, deviceId: string | null, proven: Proven): Promise<SignInStep> {
    if (user.status === 'DELETED') throw new AppError('INVALID_CREDENTIALS');
    if (user.mfaEnabled && !proven.mfaVerified) {
      return {
        status: 'MFA_REQUIRED',
        ...this.tickets.seal({ step: 'MFA', userId: user.id, ...pick(proven) }),
      };
    }
    // Two sign-ins of one account wait for each other, so both cannot take the last place.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
    const others = (await this.sessions.active(tx, user.id)).filter(
      (session) => deviceId === null || session.deviceId !== deviceId,
    );
    if (others.length >= (await this.maxDevices(user.id))) {
      return {
        status: 'DEVICE_LIMIT',
        ...this.tickets.seal({ step: 'DEVICE_LIMIT', userId: user.id, ...pick(proven) }),
        sessions: others,
        suggestedSessionId: others.at(-1)!.id,
      };
    }
    const isKnown = await this.isKnownDevice(tx, user.id, deviceId);
    let tokens: IssuedTokens;
    try {
      tokens = await this.sessions.open(tx, {
        sessionId: proven.sessionId,
        userId: user.id,
        deviceId,
        mfaVerified: proven.mfaVerified,
      });
    } catch (error) {
      // The ticket was used before: its session id exists.
      if (isUniqueViolation(error)) throw new AppError('SIGN_IN_TICKET_INVALID');
      throw error;
    }
    await this.record(tx, user, deviceId, proven, isKnown);
    return { status: 'AUTHENTICATED', tokens };
  }

  firstFactor(method: SignInMethod): Proven {
    return { sessionId: this.crypto.newId(), mfaVerified: false, method };
  }

  async maxDevices(userId: string): Promise<number> {
    return (
      (await this.ports.find<DeviceLimitPort>(DEVICE_LIMIT_POLICY)?.maxDevices(userId)) ?? DEFAULT_MAX_DEVICES
    );
  }

  /** G-REAUTH. Returns the moment until which sensitive actions work. */
  async confirm(actor: UserActor, request: ReauthRequest): Promise<Date> {
    const identity =
      request.method === 'OAUTH' ? await this.oidc.verify(request.provider, request.credential) : null;
    const refusal = await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId } });
      if (request.method === 'PASSWORD') {
        // An account that only uses a provider has no password, and no e-mail is needed to fail.
        const checked = await this.checkPassword(tx, user.email ?? user.id, request.password, actor.deviceId);
        if (checked?.id !== user.id) return 'INVALID_CREDENTIALS' as const;
      } else if (!(await this.isLinked(tx, user.id, identity!))) {
        return 'OAUTH_TOKEN_INVALID' as const;
      }
      if (user.mfaEnabled) {
        if (!request.factor || !(await this.mfa.check(tx, user.id, request.factor)))
          return 'MFA_CODE_INVALID' as const;
        await this.sessions.elevate(tx, actor.sessionId, user.id);
      } else {
        await this.sessions.confirm(tx, actor.sessionId);
      }
      await this.security.recordInTx(tx, {
        type: 'LOGIN_SUCCEEDED',
        severity: 'INFO',
        userId: user.id,
        sessionId: actor.sessionId,
        ...(user.email ? { accountKeyHash: this.throttle.accountKey(user.email) } : {}),
        signals: { reauth: true },
      });
      return null;
    });
    if (refusal) throw new AppError(refusal);
    return addMs(this.clock.now(), (await this.settings.get('auth.reauth_max_age_min')) * MINUTE);
  }

  /** Null: wrong. The failure is stored in `tx`, which the caller must commit. */
  private async checkPassword(
    tx: Tx,
    email: string,
    password: string,
    deviceId: string | null,
  ): Promise<User | null> {
    const accountKeyHash = this.throttle.accountKey(email);
    const user = await tx.user.findUnique({ where: { email } });
    const isKnownDevice =
      user !== null && deviceId !== null && (await this.devices.isLinked(deviceId, user.id));
    await this.throttle.enterPassword(tx, accountKeyHash, isKnownDevice);
    if (!(await this.passwords.verify(user?.passwordHash ?? null, password)) || !user) {
      await this.throttle.passwordFailed(tx, accountKeyHash, user?.id ?? null);
      return null;
    }
    if (user.passwordHash !== null && this.passwords.needsRehash(user.passwordHash)) {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: await this.passwords.hash(password) },
      });
    }
    return user;
  }

  /** A provider account that we do not know. It never joins an existing account by its e-mail alone. */
  private async newIdentity(tx: Tx, identity: ProviderIdentity): Promise<SignInStep> {
    if (identity.email !== null && (await tx.user.count({ where: { email: identity.email } })) > 0) {
      throw new AppError('OAUTH_LINK_REQUIRED');
    }
    const { name, ...rest } = identity;
    return {
      status: 'PROFILE_REQUIRED',
      ...this.tickets.seal({ step: 'PROFILE', identity: rest }),
      suggestedDisplayName: name,
    };
  }

  private async isLinked(tx: Tx, userId: string, identity: ProviderIdentity): Promise<boolean> {
    const count = await tx.oAuthAccount.count({
      where: { userId, provider: PROVIDER_ENUM[identity.provider], providerSubject: identity.subject },
    });
    return count > 0;
  }

  /** A changed password also ends the sign-ins that were waiting for a code. */
  private async userOfTicket(tx: Tx, pending: PendingSignIn & { issuedAt: Date }): Promise<User> {
    const user = await tx.user.findUnique({ where: { id: pending.userId } });
    const isStale = user?.passwordChangedAt != null && user.passwordChangedAt > pending.issuedAt;
    if (!user || user.status === 'DELETED' || isStale) throw new AppError('SIGN_IN_TICKET_INVALID');
    if ((await tx.session.count({ where: { id: pending.sessionId } })) > 0)
      throw new AppError('SIGN_IN_TICKET_INVALID');
    return user;
  }

  private async isKnownDevice(tx: Tx, userId: string, deviceId: string | null): Promise<boolean> {
    if (deviceId !== null) return !(await this.devices.link(tx, deviceId, userId));
    const { userAgent } = this.context.get();
    return (await tx.session.count({ where: { userId, userAgent } })) > 0;
  }

  private async record(
    tx: Tx,
    user: User,
    deviceId: string | null,
    proven: Proven,
    isKnown: boolean,
  ): Promise<void> {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: this.clock.now(), failedLoginCount: 0, loginLockedUntil: null },
    });
    const event = {
      severity: 'INFO' as const,
      userId: user.id,
      sessionId: proven.sessionId,
      ...(user.email ? { accountKeyHash: this.throttle.accountKey(user.email) } : {}),
    };
    await this.security.recordInTx(tx, {
      ...event,
      type: 'LOGIN_SUCCEEDED',
      signals: { method: proven.method },
    });
    if (proven.isNewAccount) return;
    await this.ports
      .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
      ?.track(
        tx,
        'login_success',
        { method: proven.method },
        { userId: user.id, isTest: user.isTestAccount },
      );
    if (isKnown) return;
    await this.security.recordInTx(tx, { ...event, type: 'NEW_DEVICE_LOGIN' });
    if (user.email === null) return;
    await this.mail.queue(tx, {
      toUserId: user.id,
      toEmail: user.email,
      template: 'auth.new-device',
      locale: user.uiLocale,
      params: {},
      isTest: user.isTestAccount,
    });
  }
}

const pick = ({ sessionId, mfaVerified, method }: Proven) => ({ sessionId, mfaVerified, method });
