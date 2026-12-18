import type { PlanPeriod, PlanTier } from '@platform/contracts';
import { DAY } from '../../../kernel/util/time';

const PERIOD_DAYS: Record<Exclude<PlanPeriod, 'NONE' | 'CUSTOM'>, number> = { WEEKLY: 7, MONTHLY: 30, ANNUAL: 365 };
const TIER_RANK: Record<PlanTier, number> = { FREE: 0, BASIC: 1, STANDARD: 2, PREMIUM: 3, CUSTOM: 3 };

export interface PlanShape {
  tier: PlanTier;
  period: PlanPeriod;
  periodDays: number | null;
}

/** Days of one period. A month counts 30 days, so that the arithmetic of BR-613 stays in whole days. */
export function periodDaysOf(plan: PlanShape): number {
  if (plan.periodDays) return plan.periodDays;
  if (plan.period === 'NONE' || plan.period === 'CUSTOM') throw new Error('A plan without a period length');
  return PERIOD_DAYS[plan.period];
}

/** BR-613: a higher tier, or the same tier with a longer period; CUSTOM plans compare their price per day. */
export function isUpgrade(from: PlanShape & { priceMinor: number }, to: PlanShape & { priceMinor: number }): boolean {
  if (from.tier === 'CUSTOM' || to.tier === 'CUSTOM') {
    return to.priceMinor * periodDaysOf(from) > from.priceMinor * periodDaysOf(to);
  }
  if (TIER_RANK[to.tier] !== TIER_RANK[from.tier]) return TIER_RANK[to.tier] > TIER_RANK[from.tier];
  return periodDaysOf(to) > periodDaysOf(from);
}

/**
 * BR-613 by value: `credit = floor(period_value × unused_days / period_days)`, `extra_days = floor(credit × new_period_days
 * / new_price)`. Unused days are whole days.
 */
export function upgradeCredit(cmd: {
  periodValueMinor: number;
  periodStart: Date;
  periodEnd: Date;
  at: Date;
  newPriceMinor: number;
  newPeriodDays: number;
}): { credit: number; extraDays: number } {
  const periodDays = Math.max(1, Math.round((cmd.periodEnd.getTime() - cmd.periodStart.getTime()) / DAY));
  const unusedDays = Math.max(0, Math.floor((cmd.periodEnd.getTime() - cmd.at.getTime()) / DAY));
  const credit = Number((BigInt(cmd.periodValueMinor) * BigInt(Math.min(unusedDays, periodDays))) / BigInt(periodDays));
  const extraDays = cmd.newPriceMinor > 0 ? Number((BigInt(credit) * BigInt(cmd.newPeriodDays)) / BigInt(cmd.newPriceMinor)) : 0;
  return { credit, extraDays };
}
