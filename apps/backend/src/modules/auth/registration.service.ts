import type { CompleteOAuthRequest, LegalVersionRef, RegisterRequest } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { isUniqueViolation } from '../../prisma/sqlstate';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { MailService } from '../../kernel/mail/mail.service';
import { ANALYTICS_TRACKER, PortsService, type AnalyticsTrackerPort } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs } from '../../kernel/util/time';
import { ageBandOf, ageInYears, assumedBirthDate } from './age';
import { AccountCreationSteps, REGISTRATION_POLICY, type RegistrationPolicyPort } from './auth.types';
import { DevicesService } from './devices.service';
import { EmailLinksService } from './email-links.service';
import { GuestsService } from './guests.service';
import { PasswordService } from './password.service';
import type { IssuedTokens } from './sessions.service';
import { PROVIDER_ENUM, SignInService, type SignInStep } from './sign-in.service';
import { SignInTickets } from './sign-in-tickets';

/** BR-1401 */
const AGE_GATE_BLOCK_MS = DAY;

type Person = Pick<
  RegisterRequest & CompleteOAuthRequest,
  'birthMonth' | 'acceptedDocuments' | 'marketingEmailOptIn' | 'uiLocale' | 'displayName'
>;
interface Credentials {
  email: string | null;
  emailVerified: boolean;
  passwordHash: string | null;
}
interface Gate {
  birthDate: Date;
  ageYears: number;
  deviceId: string | null;
}

@Injectable()
export class RegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly passwords: PasswordService,
    private readonly devices: DevicesService,
    private readonly guests: GuestsService,
    private readonly links: EmailLinksService,
    private readonly signIn: SignInService,
    private readonly tickets: SignInTickets,
    private readonly steps: AccountCreationSteps,
    private readonly mail: MailService,
    private readonly outbox: OutboxService,
    private readonly ports: PortsService,
  ) {}

  /** Open when the switch is on and the legal documents that a person must accept are published. */
  async isOpen(): Promise<boolean> {
    return (await this.settings.flag('registrations')) && (await this.requiredDocuments()).length > 0;
  }

  requiredDocuments(): Promise<LegalVersionRef[]> {
    return this.ports.require<RegistrationPolicyPort>(REGISTRATION_POLICY).requiredDocuments();
  }

  /** Null: the address has an account. Its owner gets a mail, and the caller learns nothing more (J-04 F1). */
  async withPassword(request: RegisterRequest): Promise<IssuedTokens | null> {
    this.passwords.requireAcceptable(request.password, request.email);
    const gate = await this.enter(request);
    // Before the lookup, so both answers take the same time.
    const passwordHash = await this.passwords.hash(request.password);
    const { email } = request;
    if ((await this.prisma.user.count({ where: { email } })) === 0) {
      try {
        const step = await this.create(request, { email, emailVerified: false, passwordHash }, gate);
        if (step.status === 'AUTHENTICATED') return step.tokens;
        throw new Error(`A new account cannot be in the step ${step.status}`);
      } catch (error) {
        if (!isUniqueViolation(error, 'email')) throw error;
      }
    }
    await this.tellOwner(email);
    return null;
  }

  async withProvider(request: CompleteOAuthRequest): Promise<SignInStep> {
    const { identity } = this.tickets.open(request.ticket, 'PROFILE');
    const gate = await this.enter(request);
    const { email, provider, subject, isPrivateRelay } = identity;
    if (email !== null && (await this.prisma.user.count({ where: { email } })) > 0) {
      throw new AppError('OAUTH_LINK_REQUIRED');
    }
    try {
      return await this.create(request, { email, emailVerified: email !== null, passwordHash: null }, gate, {
        method: PROVIDER_ENUM[provider],
        link: {
          provider: PROVIDER_ENUM[provider],
          providerSubject: subject,
          email,
          isPrivateRelayEmail: isPrivateRelay,
        },
      });
    } catch (error) {
      // The address was taken a moment ago, or the same ticket was used twice.
      if (isUniqueViolation(error, 'email')) throw new AppError('OAUTH_LINK_REQUIRED');
      if (isUniqueViolation(error)) throw new AppError('SIGN_IN_TICKET_INVALID');
      throw error;
    }
  }

  /** Somebody used an address that belongs to an account, perhaps its owner, who forgot about it. */
  async tellOwner(email: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email } });
      if (!user) return;
      await this.mail.queue(tx, {
        toUserId: user.id,
        toEmail: email,
        template: 'auth.account-exists',
        locale: user.uiLocale,
        params: {},
        isTest: user.isTestAccount,
      });
    });
  }

  async sendVerification(tx: Tx, user: User): Promise<void> {
    if (user.email === null) return;
    await this.mail.queue(tx, {
      toUserId: user.id,
      toEmail: user.email,
      template: 'auth.verify-email',
      locale: user.uiLocale,
      params: await this.links.create(tx, user.id, 'VERIFY_EMAIL', user.email),
      isTest: user.isTestAccount,
    });
  }

  /** Switch, legal documents and age gate. */
  private async enter(person: Person): Promise<Gate> {
    await this.settings.requireFlag('registrations');
    await this.guests.requireServedCountry();
    const required = await this.requiredDocuments();
    if (required.length === 0) throw new AppError('FEATURE_DISABLED', { feature: 'registrations' });
    const isMissing = required.some(
      ({ docType, version }) =>
        !person.acceptedDocuments.some(
          (accepted) => accepted.docType === docType && accepted.version === version,
        ),
    );
    if (isMissing) {
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'body.acceptedDocuments',
          code: 'custom',
          message: 'Accept the current version of every document',
        },
      ]);
    }
    const now = this.clock.now();
    const device = await this.devices.current();
    if (device?.ageGateBlockedUntil && device.ageGateBlockedUntil > now)
      throw new AppError('REGISTRATION_REFUSED');
    const birthDate = assumedBirthDate(person.birthMonth);
    const ageYears = ageInYears(birthDate, now);
    if (ageYears < (await this.minimumAge())) {
      if (device) await this.devices.blockAgeGate(device.id, addMs(now, AGE_GATE_BLOCK_MS));
      throw new AppError('REGISTRATION_REFUSED');
    }
    return { birthDate, ageYears, deviceId: device?.id ?? null };
  }

  private async minimumAge(): Promise<number> {
    const { countryCode } = this.context.get();
    const byCountry = await this.settings.get('account.min_age_by_country');
    return Math.max(await this.settings.get('account.min_age'), (countryCode && byCountry[countryCode]) || 0);
  }

  private async create(
    person: Person,
    { email, emailVerified, passwordHash }: Credentials,
    gate: Gate,
    provider?: { method: 'GOOGLE' | 'APPLE'; link: Omit<Prisma.OAuthAccountUncheckedCreateInput, 'userId'> },
  ): Promise<SignInStep> {
    const context = this.context.get();
    const now = this.clock.now();
    const method = provider?.method ?? 'EMAIL';
    return this.prisma.inTransaction(async (tx) => {
      const id = this.crypto.newId();
      const user = await tx.user.create({
        data: {
          id,
          email,
          emailVerifiedAt: emailVerified ? now : null,
          passwordHash,
          passwordChangedAt: passwordHash ? now : null,
          birthDate: gate.birthDate,
          ageBand: ageBandOf(gate.ageYears),
          ageSignalSource: 'SELF_DECLARED',
          countryCode: context.countryCode,
          uiLocale: person.uiLocale ?? context.locale,
          referralCode: this.crypto.randomCode(10),
          createdAt: now,
        },
      });
      if (provider) {
        await tx.oAuthAccount.create({
          data: { ...provider.link, userId: id, linkedAt: now, lastUsedAt: now },
        });
      }
      for (const step of this.steps.values()) {
        await step(tx, {
          userId: id,
          email,
          displayName: person.displayName ?? null,
          uiLocale: user.uiLocale,
          countryCode: user.countryCode,
          isAdult: gate.ageYears >= 18,
          acceptedDocuments: person.acceptedDocuments,
          marketingEmailOptIn: person.marketingEmailOptIn,
        });
      }
      if (!emailVerified) await this.sendVerification(tx, user);
      await this.outbox.publish(tx, 'user.registered', {
        userId: id,
        countryCode: user.countryCode,
        isTest: false,
      });
      await this.ports
        .find<AnalyticsTrackerPort>(ANALYTICS_TRACKER)
        ?.track(tx, 'signup_completed', { method }, { userId: id, isTest: false });
      return this.signIn.proceed(tx, user, gate.deviceId, {
        ...this.signIn.firstFactor(method),
        isNewAccount: true,
      });
    });
  }
}
