import type {
  BillingStore,
  PaymentEventType,
  PaymentKind,
  PaymentStatus,
  RefundKind,
  RefundStatus,
  SettlementStatus,
  SubscriptionStatus,
} from '@platform/contracts';
import type { BadgeVariant } from '@/components/ui/Badge';
import type { EconomyKey, EconomyText } from '@/features/economy/text';
import type { Formatter } from '@/i18n/format';

/** A value of the API in words; an unknown value (a newer API) stays as it is. */
const word = (e: EconomyText, prefix: string, value: string): string => {
  const key = `${prefix}${value}`;
  return e.has(key) ? e(key as EconomyKey) : value;
};

export const paymentStatusLabel = (e: EconomyText, value: PaymentStatus) => word(e, 'payStatus_', value);
export const paymentKindLabel = (e: EconomyText, value: PaymentKind) => word(e, 'payKind_', value);
export const paymentEventLabel = (e: EconomyText, value: PaymentEventType) => word(e, 'payEvent_', value);
export const settlementLabel = (e: EconomyText, value: SettlementStatus) => word(e, 'settle_', value);
export const refundKindLabel = (e: EconomyText, value: RefundKind) => word(e, 'refundKind_', value);
export const refundStatusLabel = (e: EconomyText, value: RefundStatus) => word(e, 'refundStatus_', value);
export const subscriptionStatusLabel = (e: EconomyText, value: SubscriptionStatus) =>
  word(e, 'subStatus_', value);
export const storeLabel = (e: EconomyText, value: BillingStore) => word(e, 'store_', value);

export const PAYMENT_STATUS_VARIANT: Record<PaymentStatus, BadgeVariant> = {
  PENDING: 'neutral',
  AUTHORIZED: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REFUNDED: 'warning',
  PARTIALLY_REFUNDED: 'warning',
  CHARGEBACK_OPEN: 'danger',
  CHARGEBACK_LOST: 'danger',
};

export const REFUND_STATUS_VARIANT: Record<RefundStatus, BadgeVariant> = {
  PENDING: 'neutral',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  REVERSED: 'warning',
};

export const SUBSCRIPTION_STATUS_VARIANT: Record<SubscriptionStatus, BadgeVariant> = {
  PENDING: 'neutral',
  ACTIVE: 'success',
  IN_GRACE: 'warning',
  ON_HOLD: 'warning',
  PAUSED: 'neutral',
  EXPIRED: 'neutral',
  REVOKED: 'danger',
  REFUNDED: 'warning',
  SUPERSEDED: 'neutral',
};

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What a list of money shows, for its filter line. Dates and test records always have a word: they change every total. */
export function chosenFilters(
  e: EconomyText,
  format: Formatter,
  values: { from: string; to: string; test: string },
  others: readonly (string | false)[],
): string[] {
  const day = (value: string) => format.date(`${value}T12:00:00Z`, 'date', 'UTC');
  const from = DAY.test(values.from) && e('filterFrom', { day: day(values.from) });
  const to = DAY.test(values.to) && e('filterUntil', { day: day(values.to) });
  return [
    [from, to].filter(Boolean).join(' ') || e('filterAllTime'),
    ...others.filter((word) => word !== false),
    e(values.test === '1' ? 'filterWithTest' : 'filterNoTest'),
  ];
}
