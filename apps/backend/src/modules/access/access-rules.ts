import type {
  AccessDecision,
  AccessOffer,
  AccessSource,
  ContentRating,
  EpisodeAccessState,
  UnlockSource,
} from '@platform/contracts';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import type { ViewerContext } from '../users/users.types';

/** Effective access type of BR-101 to BR-105. */
export type EffectiveType = 'FREE' | 'LOCKED' | 'PREMIUM_ONLY';

export function effectiveType(
  facts: Pick<
    EpisodeAccessFacts,
    'kind' | 'sequenceIndex' | 'accessOverride' | 'accessTier' | 'freeEpisodeCount'
  >,
): EffectiveType {
  if (facts.kind === 'TRAILER') return 'FREE';
  if (facts.accessOverride !== 'INHERIT') return facts.accessOverride;
  if (facts.sequenceIndex !== null && facts.sequenceIndex <= facts.freeEpisodeCount) return 'FREE';
  return facts.accessTier === 'PREMIUM_ONLY' ? 'PREMIUM_ONLY' : 'LOCKED';
}

/** A live grant. `until` null: it has no end. */
export interface Grant {
  until: Date | null;
}

/** What a person already has for one episode. Null: nothing. */
export interface EpisodeGrants {
  admin: Grant | null;
  promo: Grant | null;
  /** The same promotion or plan, only where it also opens an early release (BR-110). */
  earlyPromo: Grant | null;
  plan: Grant | null;
  earlyPlan: Grant | null;
  unlock: { source: UnlockSource; isRevoked: boolean } | null;
  ad: Grant | null;
  /** Grandfather grant of a guest session (BR-106). */
  guest: boolean;
}

export const NO_GRANTS: EpisodeGrants = {
  admin: null,
  promo: null,
  earlyPromo: null,
  plan: null,
  earlyPlan: null,
  unlock: null,
  ad: null,
  guest: false,
};

/** The decision before anybody was asked about offers. `ask`: the methods that are allowed on this episode. */
export type Verdict =
  | { status: 'ALLOW'; source: AccessSource; until: Date | null }
  | { status: 'DENY'; reason: Extract<AccessDecision, { status: 'DENY' }>['reason'] }
  | { status: 'LOCKED'; requiresAccount: boolean; ask: AccessOffer['type'][] }
  | {
      status: 'LOCKED_PREMIUM';
      requiresAccount: boolean;
      reason: 'PREMIUM_ONLY' | 'EARLY_RELEASE';
      opensAt: Date | null;
      ask: AccessOffer['type'][];
    };

/** An episode nobody outside of the team has ever seen. The answer is NOT_FOUND, so its id says nothing. */
export const wasNeverPublic = (facts: EpisodeAccessFacts): boolean =>
  facts.publishedAt === null || facts.seriesStatus === 'DRAFT';

/** Steps 1 to 5 and 8 of the decision table: everything that needs no row about the person. */
export function decideWithoutGrants(
  viewer: ViewerContext,
  facts: EpisodeAccessFacts,
  at: Date,
): Verdict | null {
  if (!isPublic(facts, at)) return { status: 'DENY', reason: 'NOT_PUBLISHED' };
  if (!isInRegion(facts.geo, viewer.countryCode)) return { status: 'DENY', reason: 'GEO_BLOCKED' };
  if (RATING_ORDER[ratingFor(facts, viewer.countryCode)] > RATING_ORDER[viewer.maxRating])
    return { status: 'DENY', reason: 'RATING_RESTRICTED' };
  if (viewer.actor.kind === 'user' && viewer.actor.status !== 'ACTIVE')
    return { status: 'DENY', reason: 'ACCOUNT_RESTRICTED' };
  if (facts.kind === 'TRAILER') return FREE;
  return !isEarly(facts, at) && effectiveType(facts) === 'FREE' ? FREE : null;
}

/** Steps 6, 7 and 9 to 17 (ARCHITECTURE section 8). The first match wins; the order is BR-202. */
export function decideWithGrants(
  viewer: ViewerContext,
  facts: EpisodeAccessFacts,
  grants: EpisodeGrants,
  at: Date,
): Verdict {
  const isUser = viewer.actor.kind === 'user';
  const askPlan: AccessOffer['type'][] = facts.premiumEligible ? ['PREMIUM'] : [];
  if (isEarly(facts, at)) {
    return (
      firstOf([
        ['ADMIN_GRANT', grants.admin],
        ['PROMO', grants.earlyPromo],
        ['PREMIUM', grants.earlyPlan],
      ]) ?? {
        status: 'LOCKED_PREMIUM',
        requiresAccount: !isUser,
        reason: 'EARLY_RELEASE',
        opensAt: facts.earlyAccessUntil,
        ask: askPlan,
      }
    );
  }
  if (!isUser && grants.guest) return { status: 'ALLOW', source: 'GRANTED_UNLOCK', until: null };
  const { unlock } = grants;
  const allowed = firstOf([
    ['ADMIN_GRANT', grants.admin],
    ['PROMO', grants.promo],
    ['PREMIUM', grants.plan],
    [
      unlock?.source === 'COINS' ? 'COIN_UNLOCK' : 'GRANTED_UNLOCK',
      unlock?.isRevoked === false ? FOREVER : null,
    ],
    ['AD_UNLOCK', grants.ad],
  ]);
  if (allowed) return allowed;
  if (effectiveType(facts) === 'PREMIUM_ONLY') {
    return {
      status: 'LOCKED_PREMIUM',
      requiresAccount: !isUser,
      reason: 'PREMIUM_ONLY',
      opensAt: null,
      ask: askPlan,
    };
  }
  // A revoked unlock can never be bought again, so a purchase or an ad would be for nothing.
  const canUnlock = unlock === null;
  return {
    status: 'LOCKED',
    requiresAccount: !isUser,
    ask: [
      ...(canUnlock && facts.coinUnlockEnabled ? (['COINS'] as const) : []),
      ...(canUnlock && facts.adUnlockEnabled ? (['REWARDED_AD'] as const) : []),
      ...askPlan,
    ],
  };
}

/** State of an episode tile (SER-002). For every list that shows episodes with a lock. */
export function accessStateOf(decision: AccessDecision): EpisodeAccessState {
  const state = { canWatch: false, price: null, opensAt: null, until: null };
  switch (decision.status) {
    case 'ALLOW': {
      const label =
        decision.source === 'FREE' || decision.source === 'TRAILER'
          ? 'FREE'
          : decision.source === 'PREMIUM'
            ? 'PREMIUM'
            : 'UNLOCKED';
      return { ...state, label, canWatch: true, until: decision.until };
    }
    case 'LOCKED': {
      const coins = decision.offers.find((offer) => offer.type === 'COINS');
      return { ...state, label: 'LOCKED', price: coins?.price ?? null };
    }
    case 'LOCKED_PREMIUM':
      return decision.reason === 'EARLY_RELEASE'
        ? { ...state, label: 'EARLY', opensAt: decision.opensAt }
        : { ...state, label: 'PREMIUM' };
    case 'DENY':
      return { ...state, label: 'LOCKED' };
  }
}

const FREE: Verdict = { status: 'ALLOW', source: 'FREE', until: null };
const FOREVER: Grant = { until: null };
const RATING_ORDER: Record<ContentRating, number> = { ALL: 0, AGE_13: 1, AGE_16: 2, AGE_18: 3 };

const isPublic = (facts: EpisodeAccessFacts, at: Date): boolean =>
  facts.status === 'PUBLISHED' &&
  facts.seriesStatus === 'PUBLISHED' &&
  !facts.isDeleted &&
  facts.videoAssetId !== null &&
  (facts.publishAt === null || facts.publishAt <= at);

const isEarly = (facts: EpisodeAccessFacts, at: Date): boolean =>
  facts.earlyAccessUntil !== null && facts.earlyAccessUntil > at;

/** Rights are contracts: where we do not know the country, only worldwide content plays (BR-1340). */
function isInRegion({ mode, countries }: EpisodeAccessFacts['geo'], countryCode: string | null): boolean {
  if (mode === 'WORLDWIDE') return true;
  if (countryCode === null) return false;
  return countries.includes(countryCode) === (mode === 'ALLOW_LIST');
}

const ratingFor = (facts: EpisodeAccessFacts, countryCode: string | null): ContentRating =>
  (countryCode === null ? undefined : facts.countryRatings[countryCode]) ?? facts.rating;

function firstOf(candidates: [AccessSource, Grant | null][]): Verdict | null {
  const found = candidates.find(([, grant]) => grant !== null);
  return found ? { status: 'ALLOW', source: found[0], until: found[1]!.until } : null;
}
