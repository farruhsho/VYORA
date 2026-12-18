import type { RiskFlagKind } from '@platform/contracts';
import type { Prisma } from '@prisma/client';

/**
 * What the module that pays a reward knows about the attempt (BR-541). Facts about the device come from `auth`; facts
 * about the reward history from the paying module, which owns that history.
 */
export interface RiskSignal {
  action: 'REWARDED_UNLOCK';
  /** Reward days in a row, ending yesterday, on which the person used the whole daily limit. */
  capHitStreakDays: number;
  /** Accounts that used rewarded ads on the device of the attempt in the last 30 days, this one included. */
  accountsOnDevice: number;
  /** Null when no source of address reputation is configured. */
  isDatacenterIp: boolean | null;
}

export interface RiskScore {
  /** 0 to 100: the stored score of the device plus the points of the signals, capped (BR-541). */
  score: number;
  /** Rewards are blocked: a score of 90 or more now, or a block of the device that still runs. */
  blocked: boolean;
}

export interface RiskFlagInput {
  userId?: string;
  deviceId?: string;
  kind: RiskFlagKind;
  score?: number;
  /** Rule keys and counters. Never secrets or contact data. */
  signals: Prisma.InputJsonObject;
}
