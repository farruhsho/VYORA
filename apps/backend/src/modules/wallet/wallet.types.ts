import type {
  ActorType,
  CoinBucket,
  CoinOperationType,
  CoinSource,
  VerificationState,
} from '@platform/contracts';
import type { OverrideReason } from '../../kernel/audit/audit.service';
import type { UserActor } from '../../kernel/context/actor';
import type { IdempotencyContext } from '../../kernel/context/request-context';

/**
 * Types of the wallet that other modules use (ARCHITECTURE 5.1 and 9.1). A client never sends an amount, a reward or a
 * balance: every amount here comes from a server catalogue, a setting or a verified provider fact (BR-355).
 */

// ---- coin unlock (BR-210) -----------------------------------------------------------------------

export interface UnlockCommand {
  user: UserActor;
  episodeId: string;
  /** The price the person saw. Another current price answers PRICE_CHANGED without a debit (BR-211). */
  expectedPrice: number;
  /** AUTO: the auto-unlock of BR-215 with the key `auto:{userId}:{episodeId}`. */
  mode: 'MANUAL' | 'AUTO';
  countryCode: string | null;
  idempotency: IdempotencyContext;
}

/** Coin facts only: a replay returns the same debit, and playback adds a fresh grant (BR-354). */
export interface CoinUnlockResult {
  status: 'UNLOCKED' | 'ALREADY_ENTITLED';
  debited: number;
  /** Total cached balance after the operation, as the ledger shows it. */
  balanceAfter: number;
  replayed: boolean;
}

// ---- credits, clawbacks, corrections (BR-700..712, BR-359) ------------------------------------

/** One new lot of a credit. PURCHASED needs `unitValue` and a payment; BONUS needs `expiresAt`; TEST neither (BR-302..304). */
export interface CreditLot {
  bucket: CoinBucket;
  source: CoinSource;
  amount: number;
  expiresAt: Date | null;
  unitValue?: { micros: bigint; currency: string; usdMicros: bigint };
  originLotId?: string;
}

export interface CreditCommand {
  userId: string;
  operationType: CoinOperationType;
  /** Natural keys of BR-354 for system credits, for example `payment:{paymentId}` or `daily:{userId}:{rewardDay}`. */
  idempotencyKey: string;
  /** SHA-256 hex of the canonical request: the same key with another hash answers IDEMPOTENCY_CONFLICT. */
  requestHash: string;
  /** The sum of `lots` is stored as `credited_amount`. The limits of BR-853 and the CHECK of 5,000 count it, not the net amount after a debt. */
  lots: readonly CreditLot[];
  verification: VerificationState;
  sourceRef: string | null;
  paymentId?: string;
  actor: { type: ActorType; id: string | null };
  reason?: OverrideReason;
  approvalId?: string;
  isTest: boolean;
}

export interface OperationResult {
  operationId: string;
  replayed: boolean;
  /** Change of the spendable balance: credited coins minus what repaid a debt, or minus a debit. */
  netAmount: number;
  balanceAfter: number;
}

/** BR-701. The caller (billing) holds the payment row and computes `coins` with the formula of BR-701. */
export interface ClawbackCommand {
  userId: string;
  paymentId: string;
  refundId: string;
  kind: 'REFUND_CLAWBACK' | 'CHARGEBACK_CLAWBACK';
  coins: number;
  /** `clawback:{refundId}` (BR-354). */
  idempotencyKey: string;
  requestHash: string;
  actor: { type: ActorType; id: string | null };
  isTest: boolean;
}

export type ClawbackResult = OperationResult & { recovered: number; debtCreated: number };

/**
 * BR-712: the refund was reversed or the dispute won. Key `clawback-reversal:{refundId}`. One clawback is reversed once,
 * whatever key a later call brings: that call gets the first answer.
 */
export interface ReverseClawbackCommand {
  clawbackOperationId: string;
  idempotencyKey: string;
}

/** BR-359: executor of an approved LEDGER_REVERSAL. */
export interface ReverseEntryCommand {
  entryId: string;
  approvalId: string;
  reason: OverrideReason;
  actor: UserActor;
}

export interface RemovalRefundPage {
  done: boolean;
  /** Id of the last unlock looked at; the next call goes on after it. */
  last: string | null;
  refunded: number;
  /** Refunds that could not be written; their unlocks stay owed for the next run. */
  failed: number;
}

// ---- ports: what the wallet needs from modules above it (ARCHITECTURE 4.10) --------------------

/** Provided by `playback`, which owns the progress: how far people got in one episode (BR-260). */
export const WATCHED_SHARE = Symbol('WATCHED_SHARE');
export interface WatchedSharePort {
  /**
   * Farthest position as a share of the duration, 0 to 1, by user. Users who never played it are missing. Only the
   * position counts: the credits can begin, and so complete the episode, before 90 %.
   */
  maxShares(episodeId: string, userIds: readonly string[]): Promise<Map<string, number>>;
}

/**
 * Provided by `ads`, which owns `rewarded_unlocks`: the episodes that live rewarded unlocks of one person open now, with
 * the scope resolved to episodes (episode, season, film or bundle). Without the module the lists show permanent unlocks.
 */
export const REWARDED_UNLOCK_LIST = Symbol('REWARDED_UNLOCK_LIST');
export interface RewardedUnlockCover {
  episodeId: string;
  seriesId: string;
  unlockedAt: Date;
  /** Null = permanent (BR-218). */
  accessUntil: Date | null;
}
export interface RewardedUnlockListPort {
  liveCovers(userId: string, at: Date): Promise<RewardedUnlockCover[]>;
}
