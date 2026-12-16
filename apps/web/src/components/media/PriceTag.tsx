'use client';

import { useI18n } from '@/i18n/provider';
import { CoinIcon } from '@/components/ui/CoinIcon';

/** A price in coins. The compact form shows the number only; screen readers always hear "60 coins". */
export function CoinPrice({ amount, compact }: { amount: number; compact?: boolean }) {
  const { t, format } = useI18n();
  return (
    <span className="inline-flex items-center gap-1 text-label-md text-coin tabular-nums">
      <CoinIcon size={14} />
      {compact ? (
        <>
          <span aria-hidden>{format.number(amount)}</span>
          <span className="sr-only">{t('common.coins', { n: amount })}</span>
        </>
      ) : (
        t('common.coins', { n: amount })
      )}
    </span>
  );
}

/**
 * A price in money. `display` is the text of the store or of the API and is never composed here (BR-411), because
 * stores round and tax differently.
 */
export function MoneyPrice({ display, period }: { display: string; period?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 tabular-nums">
      <bdi className="type-title-lg">{display}</bdi>
      {period && <span className="text-body-sm text-fg-muted">{period}</span>}
    </span>
  );
}
