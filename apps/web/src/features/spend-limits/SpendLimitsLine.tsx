'use client';

import { Clapperboard, Wallet } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { LIMITS_PAGE, STUDIO_PAGE, centsUp, useSpendLimits } from './limits';

/** The limits in one line, for the page of the keys: the second thing the owner needs before the first paid take. */
export function SpendLimitsLine() {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const mayEdit = can('ai.budget.edit');
  const { daily, monthly } = useSpendLimits(mayEdit);
  if (!mayEdit || !daily || !monthly) return null;
  const isSet = daily.limitMicrosUsd > 0 && monthly.limitMicrosUsd > 0;
  if (!isSet) {
    return (
      <div data-testid="app-limits-line">
        <Banner
          variant="warning"
          live={false}
          title={e('limitsZeroTitle')}
          body={e('limitsZeroBody')}
          action={{ label: e('limitSet'), href: LIMITS_PAGE, iconStart: Wallet }}
        />
      </div>
    );
  }
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface-2 p-4"
      data-testid="app-limits-line"
    >
      <p className="min-w-0 flex-[1_1_16rem] text-body-sm">
        {e('limitsLine', {
          day: format.usdCents(daily.limitMicrosUsd),
          month: format.usdCents(monthly.limitMicrosUsd),
          spent: format.usdCents(centsUp(daily.spentMicrosUsd)),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button label={e('limitsChange')} href={LIMITS_PAGE} iconStart={Wallet} />
        {can('studio.generate') && (
          <Button label={e('openStudio')} href={STUDIO_PAGE} iconStart={Clapperboard} />
        )}
      </div>
    </div>
  );
}
