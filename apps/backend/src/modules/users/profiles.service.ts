import {
  FEATURE_FLAG_KEYS,
  LAUNCH_LOCALES,
  UpdatePreferencesRequestSchema,
  type Me,
  type Preferences,
  type UpdateMeRequest,
  type UpdatePreferencesRequest,
} from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { GuestSession, Prisma, Profile, User } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { PortsService } from '../../kernel/ports/ports';
import { SettingsService } from '../../kernel/settings/settings.service';
import { iso, isoOrNull } from '../../kernel/util/time';
import { AccountsService } from '../auth/accounts.service';
import {
  AccountCreationSteps,
  PREMIUM_STATE,
  type NewAccount,
  type PremiumStatePort,
} from '../auth/auth.types';
import { GuestsService } from '../auth/guests.service';
import { RolesService } from '../auth/roles.service';
import { ConsentsService } from './consents.service';
import { effectiveAge } from './effective-age';
import { LegalService } from './legal.service';
import { requireTimeZone } from './time-zones';

type Locale = Preferences['uiLocale'];
const SUPPORTED: ReadonlySet<string> = new Set(LAUNCH_LOCALES.map(({ code }) => code));
const NO_PREMIUM: Me['premium'] = { isActive: false, state: null, accessUntil: null };

/** Profile and preferences of the signed-in person, and the preferences a guest can keep. */
@Injectable()
export class ProfilesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly accounts: AccountsService,
    private readonly guests: GuestsService,
    private readonly roles: RolesService,
    private readonly legal: LegalService,
    private readonly consents: ConsentsService,
    private readonly steps: AccountCreationSteps,
    private readonly ports: PortsService,
  ) {}

  onModuleInit(): void {
    this.steps.register('users', (tx, account) => this.createFor(tx, account));
  }

  async me(actor: UserActor): Promise<Me> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: { profile: true },
    });
    const { roles, permissions } = await this.roles.permissionsOf(user.id);
    const session = actor.isStaffSession
      ? await this.prisma.session.findUnique({ where: { id: actor.sessionId } })
      : null;
    const premium = await this.ports.find<PremiumStatePort>(PREMIUM_STATE)?.stateOf(user.id);
    const flags = FEATURE_FLAG_KEYS.map(
      async (key) =>
        [key, await this.settings.flag(key, { userId: user.id, countryCode: user.countryCode })] as const,
    );
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
      status: user.status,
      displayName: user.profile?.displayName ?? '',
      avatarPresetKey: user.profile?.avatarPresetKey ?? null,
      countryCode: user.countryCode,
      ageBand: effectiveAge(user, this.clock.now()).band,
      uiLocale: user.uiLocale as Locale,
      createdAt: iso(user.createdAt),
      roles,
      // Without the second factor a staff member can do nothing yet, and the interface should not promise more.
      permissions: actor.isStaffSession ? permissions : [],
      mfa: {
        enabled: user.mfaEnabled,
        required: roles.length > 0,
        verifiedThisSession: actor.mfaVerifiedAt !== null,
      },
      staffSession: session?.idleExpiresAt
        ? { absoluteExpiresAt: iso(session.absoluteExpiresAt), idleExpiresAt: iso(session.idleExpiresAt) }
        : null,
      premium: premium ?? NO_PREMIUM,
      flags: Object.fromEntries(await Promise.all(flags)),
      pendingDocuments: await this.legal.pending(user.id),
      suspension:
        user.suspensionReason === null
          ? null
          : { until: isoOrNull(user.suspendedUntil), reason: user.suspensionReason },
      deletionScheduledFor: isoOrNull(user.deletionScheduledFor),
    };
  }

  async updateMe(actor: UserActor, { displayName, avatarPresetKey }: UpdateMeRequest): Promise<Me> {
    await this.prisma.profile.update({
      where: { userId: actor.userId },
      data: {
        ...(displayName === undefined ? {} : { displayName }),
        ...(avatarPresetKey === undefined ? {} : { avatarPresetKey }),
      },
    });
    return this.me(actor);
  }

  async preferences(actor: Actor): Promise<Preferences> {
    if (actor.kind === 'guest') {
      return guestPreferences(
        await this.prisma.guestSession.findUniqueOrThrow({ where: { id: actor.guestSessionId } }),
      );
    }
    if (actor.kind !== 'user') throw new AppError('UNAUTHORIZED');
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: { profile: true },
    });
    return userPreferences(user, user.profile!);
  }

  async updatePreferences(actor: Actor, request: UpdatePreferencesRequest): Promise<Preferences> {
    this.requireSupported([
      ...(request.uiLocale ? [request.uiLocale] : []),
      ...(request.contentLanguages ?? []),
      ...(request.subtitleLanguage ? [request.subtitleLanguage] : []),
    ]);
    if (request.timeZone) await requireTimeZone(this.prisma, request.timeZone);
    if (actor.kind === 'guest') return this.updateGuest(actor.guestSessionId, request);
    if (actor.kind !== 'user') throw new AppError('UNAUTHORIZED');
    const { userId } = actor;
    await this.prisma.inTransaction(async (tx) => {
      const user = await this.accounts.lock(tx, userId);
      // BR-215: coins of a minor are never spent without a tap.
      if (request.autoUnlockEnabled && effectiveAge(user, this.clock.now()).band !== 'ADULT') {
        throw new AppError('ADULT_REQUIRED');
      }
      if (request.uiLocale) await this.accounts.setUiLocale(tx, userId, request.uiLocale);
      await tx.profile.update({ where: { userId }, data: toProfileData(request) });
      this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
    });
    return this.preferences(actor);
  }

  /** BR-752: preferences of the guest count only when the account never chose its own. */
  async copyFromGuest(tx: Tx, guest: GuestSession, userId: string): Promise<void> {
    const { count } = await tx.profile.updateMany({
      where: { userId, preferencesExplicitlySet: false },
      data: {
        ...toProfileData(keptByGuest(guest)),
        ...(guest.contentLanguages.length > 0 ? { contentLanguages: guest.contentLanguages } : {}),
      },
    });
    if (count === 0) return;
    await this.accounts.setUiLocale(tx, userId, guest.uiLocale);
    this.prisma.afterCommit(tx, () => this.cache.invalidateTag(`user:${userId}`));
  }

  private async createFor(tx: Tx, account: NewAccount): Promise<void> {
    const { userId, uiLocale } = account;
    // The local part of the address would show it to everybody, so a neutral name it is.
    const displayName = account.displayName ?? `Viewer ${userId.slice(-6).toUpperCase()}`;
    await tx.profile.create({ data: { userId, displayName, contentLanguages: [uiLocale] } });
    await this.legal.store(tx, userId, account.acceptedDocuments, uiLocale);
    await this.consents.append(
      tx,
      { userId },
      {
        source: 'SIGNUP',
        consents: [{ purpose: 'MARKETING_EMAIL', granted: account.marketingEmailOptIn }],
      },
    );
  }

  private async updateGuest(id: string, request: UpdatePreferencesRequest): Promise<Preferences> {
    const { uiLocale, contentLanguages, autoUnlockEnabled, ...rest } = request;
    if (autoUnlockEnabled) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.autoUnlockEnabled', code: 'custom', message: 'Sign in to unlock with coins' },
      ]);
    }
    const row = await this.prisma.inTransaction(async (tx) => {
      const guest = await this.guests.lock(tx, id);
      if (!guest) throw new AppError('UNAUTHORIZED');
      return this.guests.updatePreferences(tx, id, {
        ...(uiLocale ? { uiLocale } : {}),
        ...(contentLanguages ? { contentLanguages: [...new Set(contentLanguages)] } : {}),
        preferences: { ...keptByGuest(guest), ...rest },
      });
    });
    await this.cache.invalidateTag(`guest:${id}`);
    return guestPreferences(row);
  }

  private requireSupported(codes: readonly string[]): void {
    const unknown = codes.find((code) => !SUPPORTED.has(code));
    if (unknown) throw new AppError('LANGUAGE_NOT_SUPPORTED', { languageCode: unknown });
  }
}

const userPreferences = (user: User, profile: Profile): Preferences => ({
  uiLocale: user.uiLocale as Locale,
  contentLanguages: profile.contentLanguages as Locale[],
  subtitlesEnabled: profile.subtitlesEnabled,
  subtitleLanguage: profile.subtitleLanguageCode as Locale | null,
  autoplayEnabled: profile.autoplayEnabled,
  dataSaverEnabled: profile.dataSaverEnabled,
  autoUnlockEnabled: profile.autoUnlockEnabled,
  personalizedFeed: !profile.nonPersonalizedFeed,
  reduceMotion: profile.reduceMotion,
  timeZone: profile.timezone,
});

/** What a guest has not changed has the defaults of a new account. */
const guestPreferences = (guest: GuestSession): Preferences => ({
  subtitlesEnabled: true,
  subtitleLanguage: null,
  autoplayEnabled: true,
  dataSaverEnabled: false,
  personalizedFeed: true,
  reduceMotion: false,
  timeZone: null,
  ...keptByGuest(guest),
  uiLocale: guest.uiLocale as Locale,
  contentLanguages: guest.contentLanguages as Locale[],
  autoUnlockEnabled: false,
});

/** `guest_sessions.preferences`: everything that has no column of its own. Guests have no coins to spend (BR-757). */
const GuestPreferencesSchema = UpdatePreferencesRequestSchema.omit({
  uiLocale: true,
  contentLanguages: true,
  autoUnlockEnabled: true,
});
const keptByGuest = (guest: GuestSession): z.infer<typeof GuestPreferencesSchema> =>
  GuestPreferencesSchema.parse(guest.preferences ?? {});

function toProfileData(request: UpdatePreferencesRequest): Prisma.ProfileUncheckedUpdateManyInput {
  const { contentLanguages, subtitleLanguage, personalizedFeed, timeZone, uiLocale, ...same } = request;
  const isLanguageChoice = Boolean(contentLanguages ?? uiLocale);
  return {
    ...same,
    ...(contentLanguages ? { contentLanguages: [...new Set(contentLanguages)] } : {}),
    ...(subtitleLanguage === undefined ? {} : { subtitleLanguageCode: subtitleLanguage }),
    ...(personalizedFeed === undefined ? {} : { nonPersonalizedFeed: !personalizedFeed }),
    ...(timeZone === undefined ? {} : { timezone: timeZone }),
    ...(isLanguageChoice ? { preferencesExplicitlySet: true } : {}),
  };
}
