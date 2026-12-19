import type {
  AdConsentAnswer,
  AdNetwork,
  AdVerificationMethod,
  ClientPlatform,
  UnlockDurationMode,
  UnlockScope,
} from '@platform/contracts';
import type { AdProvider, RewardedUnlockPolicy } from '@prisma/client';
import type { IdempotencyContext } from '../../kernel/context/request-context';

/** Types of the rewarded unlock that other modules use (ARCHITECTURE 9.4). */

export interface StartRewardedUnlock {
  episodeId: string;
  bundleId: string | null;
  platform: ClientPlatform;
  /** Null when the client sent no install id. */
  deviceId: string | null;
  /** Of the request: it decides whether an offer exists here at all (BR-217). */
  countryCode: string | null;
  /**
   * The answer of the consent form of the network that the app showed just before (BR-1404). Required where the offer
   * says `consentRequired`; null when the app sent none.
   */
  adConsent: AdConsentAnswer | null;
  idempotency: IdempotencyContext;
}

/** A proof of the network whose signature was checked. Only this can open content (D-028). */
export interface VerifiedAdEvent {
  network: AdNetwork;
  providerEventId: string;
  adSessionId: string;
  userId: string;
  adUnit: string;
  /** The time that the network signed, not the time of arrival (BR-507). */
  occurredAt: Date;
  /** Signed with a test key or for a test ad unit. */
  isTest: boolean;
}

export type CompleteOutcome =
  | 'UNLOCKED'
  | 'ALREADY_DONE'
  | 'ALREADY_UNLOCKED'
  | 'LIMIT_REACHED'
  | 'WEEKLY_LIMIT_REACHED'
  | 'TITLE_LIMIT_REACHED'
  | 'COOLDOWN'
  | 'OFFER_ENDED'
  | 'REJECTED';

/** One version of the rules (BR-217). `countryCode` 'ZZ' is the default of every other country. */
export type RewardPolicyView = RewardedUnlockPolicy;

export interface NewRewardPolicy {
  /** Null = the default 'ZZ'. */
  countryCode: string | null;
  platform: ClientPlatform | null;
  isEnabled: boolean;
  dailyLimit: number;
  weeklyLimit: number | null;
  titleDailyLimit: number | null;
  cooldownSeconds: number;
  minAccountAgeHours: number;
  requireVerifiedEmail: boolean;
  maxRiskScore: number;
  allowedScopes: UnlockScope[];
  durationMode: UnlockDurationMode;
  durationHours: number | null;
  fixedEndAt: Date | null;
  createdById: string;
}

/** What the code of this server can do with a network (BR-503, BR-520). */
export interface AdNetworkSpec {
  verification: AdVerificationMethod;
  /** A verifier of its proof exists here. False: it stays AWAITING_CONFIGURATION, whatever is entered. */
  isBuilt: boolean;
  /** Public ids in `ad_providers.config` without which it cannot serve. */
  requiredConfig: readonly string[];
}

/** The network that may open content on one platform, with its rewarded ad unit. */
export interface UnlockNetwork {
  provider: AdProvider;
  placement: { id: string; key: string; adUnitId: string; isTestUnit: boolean };
}
/** Why no network may open content on a platform, in the order the panel names them (BR-513). */
export type NoNetworkReason = 'AWAITING_CONFIGURATION' | 'NO_NETWORK' | 'NOT_APPROVED';
