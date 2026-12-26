import type { AccessRewardBlock } from '@platform/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { isoOrNull } from '../../kernel/util/time';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AdOfferPolicy, type OfferPolicy, type RewardedAdOffer } from '../access/access.types';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';
import { AdFreePlans } from './ad-free-plans';
import type { RewardPolicyView } from './ads.types';
import { GuestRewardedUnlocks } from './guest-rewarded-unlocks.service';
import { RewardCountries } from './reward-countries';
import { RewardedUnlocksService, durationOf, type OfferGate } from './rewarded-unlocks.service';
import { limitRefusal, quotaView } from './reward-quota';

/**
 * The REWARDED_AD offer of the resolver (ARCHITECTURE 4.10). Missing in the answer: not offered here at all (rule off,
 * day without ads, no approved network, emergency stop, scope not allowed, a plan without ads). `blockedBy`: offered,
 * but not now; `consentRequired`: offered, after the consent form of the network (BR-1404), which blocks nothing. With
 * `tx` the reads of this module, the switches included, go through `tx`, so a caller that holds a lock does not wait for
 * a second connection.
 */
@Injectable()
export class AdOffers implements OfferPolicy<'REWARDED_AD'>, OnModuleInit {
  constructor(
    private readonly registry: AdOfferPolicy,
    private readonly unlocks: RewardedUnlocksService,
    private readonly countries: RewardCountries,
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly plans: AdFreePlans,
    private readonly guests: GuestRewardedUnlocks,
  ) {}

  onModuleInit(): void {
    this.registry.register('ads', this);
  }

  async offers(
    viewer: ViewerContext,
    episodes: readonly EpisodeAccessFacts[],
    // `offerGate`: given by `RewardedUnlocksService` under its counter lock (the gate it read before the lock, null when
    // only the decision counts); it then checks the person itself.
    { at, tx, offerGate: locked }: { at: Date; tx?: Tx; offerGate?: OfferGate | null },
  ): Promise<ReadonlyMap<string, RewardedAdOffer>> {
    const platform = this.context.peek()?.platform;
    if (!platform || episodes.length === 0) return new Map();
    const gate =
      locked === undefined
        ? await this.unlocks.gate(platform, viewer.countryCode, { isTest: viewer.isTest, at, ...(tx ? { tx } : {}) })
        : locked;
    if (gate === null || !gate.isOpen) return new Map();
    const offered = episodes.filter((facts) => gate.policy.allowedScopes.includes(facts.adUnlockScope));
    if (offered.length === 0) return new Map();
    const { actor } = viewer;
    // A guest whom the owner lets watch rewarded ads (D-035): a real offer with the limits of its session and device.
    if (actor.kind === 'guest' && locked === undefined) {
      const limits = await this.guests.offerLimits(tx ?? this.prisma, actor, gate, viewer.countryCode, at, [
        ...new Set(offered.map((facts) => facts.seriesId)),
      ]);
      if (limits !== null) {
        const quota = quotaView(limits.day, limits.policy);
        return new Map(
          offered.map((facts) => {
            const limit = limitRefusal(limits.quotas.get(facts.seriesId) ?? limits.day, limits.policy, at);
            const isRunning = limits.running.some((row) =>
              row.scope === 'FILM' ? row.seriesId === facts.seriesId : row.episodeId === facts.episodeId,
            );
            const blockedBy: AccessRewardBlock | null = isRunning ? 'ATTEMPT_IN_PROGRESS' : (limit?.block ?? null);
            return [
              facts.episodeId,
              {
                type: 'REWARDED_AD',
                scope: facts.adUnlockScope,
                duration: durationOf(limits.policy),
                quota,
                blockedBy,
                consentRequired: gate.isConsentRequired,
                retryAt: blockedBy !== null && limit && blockedBy === limit.block ? isoOrNull(limit.retryAt) : null,
              },
            ];
          }),
        );
      }
    }
    // Other guests: `quota` null says "with an account" (BR-757), the sheet then offers to sign up.
    if (actor.kind !== 'user' || locked !== undefined) {
      const offer = { quota: null, blockedBy: null, consentRequired: gate.isConsentRequired };
      return new Map(
        offered.map((facts) => [
          facts.episodeId,
          { type: 'REWARDED_AD', scope: facts.adUnlockScope, duration: durationOf(gate.policy), ...offer, retryAt: null },
        ]),
      );
    }

    // BR-532: no rewarded prompt on a plan without ads, so the locked sheet, the eligibility and the start agree.
    if (await this.plans.refusesRewarded(actor.userId, at, tx)) return new Map();
    const db = tx ?? this.prisma;
    const policy = await this.unlocks.limitsOf(db, actor.userId, platform, viewer.countryCode, at);
    const isAccountRefused = !policy.isEnabled || (await this.isAccountRefused(db, actor, policy, at));
    const running = await db.rewardedUnlock.findMany({
      where: { userId: actor.userId, status: { in: ['AD_SHOWN', 'VERIFICATION_PENDING'] }, expiresAt: { gt: at } },
      select: { scope: true, episodeId: true, seasonId: true, seriesId: true },
    });
    const day = await this.unlocks.quotaRow(db, actor.userId, at, []);
    const titles = new Map<string, Awaited<ReturnType<RewardedUnlocksService['quotaRow']>>>();
    if (policy.titleDailyLimit !== null) {
      for (const seriesId of new Set(offered.map((facts) => facts.seriesId))) {
        titles.set(seriesId, await this.unlocks.quotaRow(db, actor.userId, at, [seriesId]));
      }
    }
    const quota = quotaView(day, policy);
    return new Map(
      offered.map((facts) => {
        const limit = limitRefusal(titles.get(facts.seriesId) ?? day, policy, at);
        const isRunning = running.some(
          (row) =>
            row.scope === facts.adUnlockScope &&
            (row.episodeId === facts.episodeId ||
              (row.scope === 'SEASON' && row.seasonId === facts.seasonId) ||
              (row.scope === 'FILM' && row.seriesId === facts.seriesId)),
        );
        const blockedBy: AccessRewardBlock | null = isAccountRefused
          ? 'ACCOUNT_NOT_ELIGIBLE'
          : isRunning
            ? 'ATTEMPT_IN_PROGRESS'
            : (limit?.block ?? null);
        return [
          facts.episodeId,
          {
            type: 'REWARDED_AD',
            scope: facts.adUnlockScope,
            duration: durationOf(policy),
            quota,
            blockedBy,
            consentRequired: gate.isConsentRequired,
            retryAt: blockedBy !== null && limit && blockedBy === limit.block ? isoOrNull(limit.retryAt) : null,
          },
        ];
      }),
    );
  }

  /** The age of the account is read only when the rules ask for one. */
  private async isAccountRefused(db: Tx, actor: UserActor, policy: RewardPolicyView, at: Date): Promise<boolean> {
    if (policy.requireVerifiedEmail && !actor.emailVerified) return true;
    if (policy.minAccountAgeHours === 0) return false;
    const createdAt = await this.countries.createdAt(db, actor.userId);
    return createdAt === null || this.unlocks.accountRefusal({ createdAt, emailVerified: actor.emailVerified }, policy, at) !== null;
  }
}
