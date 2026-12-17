import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Clock } from '../../kernel/clock/clock';
import type { Actor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY, addMs, dateInZone } from '../../kernel/util/time';
import { knowsTimeZone } from '../../kernel/util/time-zone';
import { AccountsService } from '../auth/accounts.service';
import { ConsentsService } from './consents.service';
import { effectiveAge, ratingLimit } from './effective-age';
import { nextMidnight, requireTimeZone } from './time-zones';
import type { ViewerContext } from './users.types';

const TTL_SECONDS = 30;

/** Facts about viewers for the other modules. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly accounts: AccountsService,
    private readonly consents: ConsentsService,
  ) {}

  /** Cached for 30 s. A change of preferences or consent drops the entry in this process. */
  async viewerContext(actor: Actor, countryCode: string | null): Promise<ViewerContext> {
    if (actor.kind === 'user') {
      const facts = await this.cache.wrap(
        `viewer:${actor.userId}:${countryCode}`,
        TTL_SECONDS,
        () => this.factsOfUser(actor, countryCode),
        [`user:${actor.userId}`],
      );
      return { actor, countryCode, ...facts };
    }
    const guest =
      actor.kind === 'guest'
        ? await this.cache.wrap(
            `viewer:guest:${actor.guestSessionId}`,
            TTL_SECONDS,
            async () => ({
              row: await this.prisma.guestSession.findUnique({
                where: { id: actor.guestSessionId },
                select: { uiLocale: true, contentLanguages: true },
              }),
            }),
            [`guest:${actor.guestSessionId}`],
          )
        : { row: null };
    const uiLocale = guest.row?.uiLocale ?? this.context.peek()?.locale ?? 'en-US';
    return {
      actor,
      countryCode,
      isTest: false,
      ageYears: null,
      isMinor: false,
      maxRating: await this.settings.get('guest.max_rating'),
      uiLocale,
      contentLanguages: guest.row?.contentLanguages.length ? guest.row.contentLanguages : [uiLocale],
      personalizedAds: false,
    };
  }

  /** Calendar date of the reward day (BR-452). UTC until the first claim has set the zone. */
  async rewardDay(userId: string, at: Date): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { rewardTimezone: true, rewardTimezoneNext: true, rewardTimezoneNextFrom: true },
    });
    return dateInZone(at, rewardZoneAt(user, at) ?? 'UTC');
  }

  /** First claim: the zone of the device becomes the zone of the account. Later it changes only through the settings. */
  async initRewardTimeZone(tx: Tx, userId: string, reported: string | null): Promise<string> {
    const user = await this.accounts.lock(tx, userId);
    const current = rewardZoneAt(user, this.clock.now());
    if (current) return current;
    const timeZone = reported !== null && (await knowsTimeZone(tx, reported)) ? reported : 'UTC';
    await this.accounts.setRewardTimeZone(tx, userId, { rewardTimezone: timeZone });
    return timeZone;
  }

  /**
   * At most once in `rewards.tz_change_min_days` days. The new zone starts at its next midnight, so a change never makes a
   * second reward day out of the running one (BR-453).
   */
  async changeRewardTimeZone(
    userId: string,
    timeZone: string,
  ): Promise<{ startsAt: Date; nextChangeAt: Date }> {
    await requireTimeZone(this.prisma, timeZone);
    const waitMs = (await this.settings.get('rewards.tz_change_min_days')) * DAY;
    return this.prisma.inTransaction(async (tx) => {
      const user = await this.accounts.lock(tx, userId);
      const now = this.clock.now();
      const allowedAt = user.rewardTimezoneChangedAt ? addMs(user.rewardTimezoneChangedAt, waitMs) : now;
      const current = rewardZoneAt(user, now);
      if ((user.rewardTimezoneNext ?? user.rewardTimezone) === timeZone) {
        const startsAt = current === timeZone ? now : user.rewardTimezoneNextFrom!;
        return { startsAt, nextChangeAt: allowedAt };
      }
      if (allowedAt > now) throw new AppError('TZ_CHANGE_LIMIT', { allowedAt: allowedAt.toISOString() });
      const startsAt = current === null ? now : await nextMidnight(tx, now, timeZone);
      await this.accounts.setRewardTimeZone(tx, userId, {
        rewardTimezone: current ?? timeZone,
        rewardTimezoneNext: current === null ? null : timeZone,
        rewardTimezoneNextFrom: current === null ? null : startsAt,
        rewardTimezoneChangedAt: now,
      });
      return { startsAt, nextChangeAt: addMs(now, waitMs) };
    });
  }

  private async factsOfUser(
    actor: Extract<Actor, { kind: 'user' }>,
    countryCode: string | null,
  ): Promise<Omit<ViewerContext, 'actor' | 'countryCode'>> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: { profile: { select: { contentLanguages: true } } },
    });
    const { years, band } = effectiveAge(user, this.clock.now());
    const languages = user.profile?.contentLanguages ?? [];
    return {
      isTest: user.isTestAccount,
      ageYears: years,
      isMinor: band === 'AGE_13_15' || band === 'AGE_16_17',
      maxRating: ratingLimit(band, await this.settings.get('guest.max_rating')),
      uiLocale: user.uiLocale,
      contentLanguages: languages.length > 0 ? languages : [user.uiLocale],
      personalizedAds: (await this.consents.personalizedAds(actor, countryCode)) === 'ALLOWED',
    };
  }
}

/** The zone that counts at `at`. A change waits in the `Next` columns until its first midnight. */
const rewardZoneAt = (
  user: Pick<User, 'rewardTimezone' | 'rewardTimezoneNext' | 'rewardTimezoneNextFrom'>,
  at: Date,
): string | null =>
  user.rewardTimezoneNextFrom && user.rewardTimezoneNextFrom <= at
    ? user.rewardTimezoneNext
    : user.rewardTimezone;
