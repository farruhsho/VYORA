import type { Money, Plan, PlanList, PremiumEntitlement } from '@platform/contracts';
import type { Formatter } from '@/i18n/format';
import type { Translator } from '@/i18n/translator';

/** A plan that can be bought on the web: it has a price here. The FREE plan, which everybody has, has none. */
export type WebPlan = Plan & {
  offer: { store: 'WEB'; price: Money; compareAt: Money | null; taxInclusive: boolean };
};

export const isWebPlan = (plan: Plan): plan is WebPlan => plan.offer?.store === 'WEB';

/** "month", "year", "30 days". */
export function periodText(t: Translator, plan: Pick<Plan, 'period' | 'periodDays'>): string {
  switch (plan.period) {
    case 'WEEKLY':
      return t('access.perWeek');
    case 'MONTHLY':
      return t('access.perMonth');
    case 'ANNUAL':
      return t('access.perYear');
    default:
      return t('access.perDays', { n: plan.periodDays ?? 0 });
  }
}

/** "KGS 299 / month" for a plan that renews; the price alone for a pass. */
export function priceText(t: Translator, format: Formatter, plan: WebPlan): string {
  const price = format.money(plan.offer.price);
  return plan.isAutoRenewing ? t('access.pricePer', { price, period: periodText(t, plan) }) : price;
}

/** What renews when, said beside the button (BR-626): price per period, or that a pass ends by itself. */
export function renewalText(t: Translator, format: Formatter, plan: WebPlan): string {
  return plan.isAutoRenewing
    ? t('access.renewsAt', { price: format.money(plan.offer.price), period: periodText(t, plan) })
    : t('access.passFor', { n: plan.periodDays ?? 0 });
}

/** The benefits as lines, from the flags of the plan and its own extra lines. */
export function benefitLines(
  t: Translator,
  plan: Pick<Plan, 'benefits' | 'extraBenefits' | 'monthlyBonusCoins'>,
) {
  const { benefits } = plan;
  const lines = [
    t(`access.content${benefits.contentAccess}`),
    t(`access.ads${benefits.adExperience}`),
    benefits.earlyAccess ? t('access.earlyAccess') : undefined,
    t('access.quality', { height: benefits.maxQualityHeight }),
    t('access.streams', { n: benefits.maxStreams }),
    plan.monthlyBonusCoins > 0
      ? t('access.monthlyCoins', { coins: t('common.coins', { n: plan.monthlyBonusCoins }) })
      : undefined,
    ...plan.extraBenefits,
  ];
  return lines.filter((line): line is string => line !== undefined);
}

/** The ways to pay that can sell this plan: one that renews needs a way that can charge again (`supportsRenewal`). */
export const optionsFor = (list: Pick<PlanList, 'paymentOptions'>, plan: Pick<Plan, 'isAutoRenewing'>) =>
  plan.isAutoRenewing ? list.paymentOptions.filter((option) => option.supportsRenewal) : list.paymentOptions;

/** Plans of a store renew there and are managed there; ours are managed on the plan page. */
export const isWebSubscription = (item: PremiumEntitlement): boolean =>
  item.subscriptionId !== null && (item.store === 'GATEWAY' || item.store === 'STRIPE');

/** Access now: ACTIVE and GRACE (BR-603). */
export const givesAccess = (item: PremiumEntitlement): boolean =>
  item.state === 'ACTIVE' || item.state === 'GRACE';

const LIVE: readonly PremiumEntitlement['state'][] = ['PENDING', 'ACTIVE', 'GRACE', 'ON_HOLD', 'PAUSED'];

/**
 * A plan of a bank gateway that the server still counts as running, whether it renews or not (LIVE_SUBSCRIPTION of the
 * subscriptions service): nobody holds two of them, so every other plan is a change of this one (BR-611).
 */
export const isLiveGatewayPlan = (item: PremiumEntitlement): boolean =>
  item.store === 'GATEWAY' && item.subscriptionId !== null && LIVE.includes(item.state);

/** Days of one period, as the server counts them: a month is 30 days. */
const PERIOD_DAYS: Partial<Record<Plan['period'], number>> = { WEEKLY: 7, MONTHLY: 30, ANNUAL: 365 };
const daysOf = (plan: Pick<Plan, 'period' | 'periodDays'>): number =>
  plan.periodDays ?? PERIOD_DAYS[plan.period] ?? 0;
const DAY_MS = 86_400_000;

/**
 * The plan of an entitlement, by its id. An entitlement without a plan id (a promotion or a gift) is matched by tier
 * and name, and between plans with the same name by the length of the period: an upgrade adds days to the first period
 * and never takes any (BR-613).
 */
export function planOf<P extends Plan>(item: PremiumEntitlement, plans: readonly P[]): P | undefined {
  if (item.planId !== null) return plans.find((plan) => plan.id === item.planId);
  const named = plans.filter((plan) => plan.tier === item.tier && plan.name === item.planName);
  if (named.length < 2) return named[0];
  const days = Math.round((Date.parse(item.periodEnd) - Date.parse(item.startsAt)) / DAY_MS);
  const fitting = named.filter((plan) => daysOf(plan) <= days);
  return fitting.sort((a, b) => daysOf(b) - daysOf(a))[0] ?? named[0];
}

/**
 * The way to pay that a failed renewal is paid again with: the one the subscription already runs on (`providerKey`),
 * because the server refuses any other provider for it. Undefined when that provider is not offered here now.
 */
export const payAgainOption = <O extends { key: string }>(
  item: { providerKey: string | null } | undefined,
  options: readonly O[],
): O | undefined =>
  item?.providerKey ? options.find((option) => option.key === item.providerKey) : undefined;
