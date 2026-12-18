import type { BadgeVariant } from '@/components/ui/Badge';
import type { Purchase } from '@platform/contracts';
import type { Translator } from '@/i18n/translator';

/** "550 coins", or the name of the plan. */
export function purchaseTitle(
  t: Translator,
  purchase: Pick<Purchase, 'kind' | 'coins' | 'planName'>,
): string {
  if (purchase.kind === 'COIN_PACK') return t('common.coins', { n: purchase.coins });
  return purchase.planName ?? t('nav.premium');
}

const TONE: Record<Purchase['status'], BadgeVariant> = {
  PENDING: 'info',
  AUTHORIZED: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
  PARTIALLY_REFUNDED: 'neutral',
  CHARGEBACK_OPEN: 'warning',
  CHARGEBACK_LOST: 'warning',
};

export const statusTone = (status: Purchase['status']): BadgeVariant => TONE[status];
