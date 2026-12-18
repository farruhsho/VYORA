import type { AccessRewardQuota } from '@platform/contracts';
import { iso } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';
import type { RewardPolicyView } from './ads.types';

/** Shown ads that wait for their proof, as `in_flight` of `app_reward_quota` counts them. */
const IN_FLIGHT = ['AD_SHOWN', 'VERIFICATION_PENDING', 'VERIFIED'] as const;

/** One row of `app_reward_quota` (003_monetization.sql), and the ads in flight for the titles. */
export interface QuotaRow {
  used: number;
  inFlight: number;
  usedThisWeek: number;
  usedForTitle: number;
  /** Ads in flight that cover the given titles, the highest of them. The SQL function counts them only for the day. */
  inFlightForTitle: number;
  rewardDay: Date;
  resetsAt: Date;
  weekResetsAt: Date;
  lastUnlockedAt: Date | null;
}

export async function readQuota(
  db: Tx,
  userId: string,
  at: Date,
  timeZone: string,
  seriesIds: readonly string[],
): Promise<QuotaRow> {
  const [row] = await db.$queryRaw<Omit<QuotaRow, 'inFlightForTitle'>[]>`
    SELECT used, in_flight AS "inFlight", used_this_week AS "usedThisWeek", used_for_title AS "usedForTitle",
           reward_day AS "rewardDay", resets_at AS "resetsAt", week_resets_at AS "weekResetsAt",
           last_unlocked_at AS "lastUnlockedAt"
      FROM app_reward_quota(${userId}::uuid, ${at}::timestamptz, ${timeZone}, ${[...seriesIds]}::uuid[])`;
  let inFlightForTitle = 0;
  for (const seriesId of seriesIds) {
    const count = await db.rewardedUnlock.count({
      where: {
        userId,
        status: { in: [...IN_FLIGHT] },
        expiresAt: { gt: at },
        OR: [{ seriesId }, { coveredSeriesIds: { has: seriesId } }],
      },
    });
    inFlightForTitle = Math.max(inFlightForTitle, count);
  }
  return { ...row!, inFlightForTitle };
}

export type LimitPeriod = 'DAY' | 'WEEK' | 'TITLE';

/** Why an attempt may not start now. The limits count shown ads that wait for their proof (BR-217). */
export type LimitRefusal =
  | { block: 'LIMIT_DAILY' | 'LIMIT_WEEKLY' | 'LIMIT_TITLE'; period: LimitPeriod; limit: number; used: number; retryAt: Date }
  | { block: 'COOLDOWN'; retryAt: Date };

export function limitRefusal(quota: QuotaRow, policy: RewardPolicyView, at: Date): LimitRefusal | null {
  if (quota.used + quota.inFlight >= policy.dailyLimit) {
    return { block: 'LIMIT_DAILY', period: 'DAY', limit: policy.dailyLimit, used: quota.used, retryAt: quota.resetsAt };
  }
  if (policy.weeklyLimit !== null && quota.usedThisWeek + quota.inFlight >= policy.weeklyLimit) {
    return {
      block: 'LIMIT_WEEKLY',
      period: 'WEEK',
      limit: policy.weeklyLimit,
      used: quota.usedThisWeek,
      retryAt: quota.weekResetsAt,
    };
  }
  if (policy.titleDailyLimit !== null && quota.usedForTitle + quota.inFlightForTitle >= policy.titleDailyLimit) {
    return {
      block: 'LIMIT_TITLE',
      period: 'TITLE',
      limit: policy.titleDailyLimit,
      used: quota.usedForTitle,
      retryAt: quota.resetsAt,
    };
  }
  if (policy.cooldownSeconds > 0 && quota.lastUnlockedAt !== null) {
    const retryAt = new Date(quota.lastUnlockedAt.getTime() + policy.cooldownSeconds * 1000);
    if (retryAt > at) return { block: 'COOLDOWN', retryAt };
  }
  return null;
}

/** "14 of 15 left today". Counts the account, not the device (BR-216). */
export function quotaView(quota: QuotaRow, policy: RewardPolicyView): AccessRewardQuota {
  return {
    dailyLimit: policy.dailyLimit,
    usedToday: quota.used,
    remainingToday: Math.max(0, policy.dailyLimit - quota.used),
    resetsAt: iso(quota.resetsAt),
    remainingThisWeek:
      policy.weeklyLimit === null ? null : Math.max(0, policy.weeklyLimit - quota.usedThisWeek),
  };
}
