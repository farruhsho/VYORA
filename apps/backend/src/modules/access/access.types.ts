import type {
  AccessDecision,
  AccessOffer,
  ActorType,
  AdminReasonCode,
  BillingEventType,
  EntitlementSource,
  EntitlementState,
  PlanAdExperience,
  PlanContentAccess,
  PlanTier,
  UnlockSource,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import type { OverrideReason } from '../../kernel/audit/audit.service';
import type { UserActor } from '../../kernel/context/actor';
import { Registry } from '../../kernel/registry/registry';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';

export type QualityHeight = 360 | 540 | 720 | 1080;

export interface ResolvedAccess {
  decision: AccessDecision;
  facts: EpisodeAccessFacts;
  /** Best picture of the person's plan, whatever opened the episode (PLAY-008). */
  maxHeight: QualityHeight;
}

// ---- unlocks -----------------------------------------------------------------------------------

export interface NewUnlock {
  userId: string;
  episodeId: string;
  seriesId: string;
  source: UnlockSource;
  isTest: boolean;
  /** COINS */
  coinsSpent: number;
  priceSnapshot: number | null;
  operationId: string | null;
  /** PROMO, ADMIN. Rewarded ads do not use this table. */
  promoRedemptionId: string | null;
  grantedById: string | null;
}

// ---- entitlements ------------------------------------------------------------------------------

/** What a plan gives. An entitlement keeps its own copy, so a changed plan takes nothing from a paid period (BR-601). */
export interface PlanBenefits {
  tier: PlanTier;
  contentAccess: PlanContentAccess;
  adExperience: PlanAdExperience;
  earlyAccess: boolean;
  maxQualityHeight: QualityHeight;
  maxStreams: number;
  maxDevices: number;
  downloadsAllowed: boolean;
}

export interface EntitlementTransition {
  userId: string;
  source: EntitlementSource;
  subscriptionId: string | null;
  planId: string | null;
  paymentId: string | null;
  promotionId: string | null;
  to: EntitlementState;
  startsAt: Date;
  periodEnd: Date;
  graceEndsAt: Date | null;
  /** Null in every state without access. */
  accessUntil: Date | null;
  autoRenew: boolean;
  benefits: PlanBenefits;
  event: BillingEventType;
  webhookEventId: string | null;
  actor: { type: ActorType; id: string | null };
  isTest: boolean;
}

/** A plan given by staff (ADMIN_COMP). Above the threshold it comes out of an approval, which is named here. */
export interface CompPremiumCommand {
  userId: string;
  planId: string;
  benefits: PlanBenefits;
  startsAt: Date;
  accessUntil: Date;
  grantedBy: UserActor;
  reason: OverrideReason;
  approvalId: string | null;
  isTest: boolean;
}

/**
 * `benefits` is the union of all live rows, or the FREE plan when `accessUntil` is null. Content is decided per row,
 * because SELECTED differs by plan.
 */
export interface EffectivePlan {
  accessUntil: Date | null;
  benefits: PlanBenefits;
  entitlements: { id: string; planId: string | null; contentAccess: PlanContentAccess }[];
}

// ---- offers ------------------------------------------------------------------------------------

export type OfferOf<T extends AccessOffer['type']> = Extract<AccessOffer, { type: T }>;
export type RewardedAdOffer = OfferOf<'REWARDED_AD'>;

/**
 * A way to open locked episodes, filled by the module that can really do it. The resolver asks only about episodes on
 * which the method is allowed, and lists nothing for a method without a policy: no module, no promise on the screen.
 */
export interface OfferPolicy<T extends AccessOffer['type']> {
  /**
   * Offers by episode id. An episode that is missing in the answer is not offered to this viewer here at all. One call
   * per request, also for a whole feed page.
   */
  offers(
    viewer: ViewerContext,
    episodes: readonly EpisodeAccessFacts[],
    opts: OfferOptions,
  ): Promise<ReadonlyMap<string, OfferOf<T>>>;
}

/**
 * What the module of a method hands to its own policy through the resolver. Access only passes it on to the REWARDED_AD
 * policy, so it stays opaque here: `ads` reads its gate before it takes the counter lock of a person, and under the lock
 * its policy must answer from that gate without reading anything itself (W2-2).
 *   undefined  the policy reads what it needs (every other caller)
 *   null       only the decision counts: the policy offers nothing
 */
export type OfferGateHint = object | null;

export interface OfferOptions {
  at: Date;
  /** The reads of the policy go through `tx`, so a caller that holds a lock does not wait for a second connection. */
  tx?: Tx;
  /** Only for the REWARDED_AD policy; see OfferGateHint. */
  offerGate?: OfferGateHint;
}

/** Options of `AccessService.resolve`. */
export interface ResolveOptions {
  /** Nothing comes from a cache, and every read goes through `tx`. */
  tx?: Tx;
  /** Handed to the REWARDED_AD policy only; see OfferGateHint. */
  offerGate?: OfferGateHint;
}

/** Registered by `ads` as `ads` (ARCHITECTURE 4.10). `blockedBy`: offered, but the limit of the person is used up. */
@Injectable()
export class AdOfferPolicy extends Registry<OfferPolicy<'REWARDED_AD'>> {
  constructor() {
    super('AdOfferPolicy');
  }
}

/** Registered by `wallet`. The price is `EpisodeAccessFacts.price`. */
@Injectable()
export class CoinOfferPolicy extends Registry<OfferPolicy<'COINS'>> {
  constructor() {
    super('CoinOfferPolicy');
  }
}

/** Registered by `billing`: the lowest plan on sale that opens the title. During an early release, one with early access. */
@Injectable()
export class PlanOfferPolicy extends Registry<OfferPolicy<'PREMIUM'>> {
  constructor() {
    super('PlanOfferPolicy');
  }
}

// ---- ports -------------------------------------------------------------------------------------

/** Provided by `playback`, which owns the progress: who has really watched something (BR-106). */
export const WATCHED_EPISODES = Symbol('WATCHED_EPISODES');
export interface WatchedEpisodesPort {
  /**
   * Query with the columns `user_id`, `guest_session_id`, `episode_id` and `series_id`: one row per person and episode
   * with a position above zero. Access wraps it in its own insert, so a popular episode costs one statement.
   */
  watchers(episodeIds: readonly string[]): Prisma.Sql;
}

/** Provided by `wallet`: what the locked sheet says about coins (BR-204). */
export const WALLET_STATE = Symbol('WALLET_STATE');
export interface WalletStatePort {
  stateOf(userId: string): Promise<{ spendable: number; isFrozen: boolean }>;
}

export interface GrandfatherCounts {
  grandfatheredUsers: number;
  grandfatheredGuests: number;
}

/** Why a permanent unlock ends: fraud or law, after a second person agreed (BR-856). */
export interface UnlockRevocation {
  approvalId: string;
  reason: AdminReasonCode;
  caseRef: string;
}
