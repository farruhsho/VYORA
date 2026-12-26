import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { economyText } from '@/features/economy/text';
import { SpendLimits } from '@/features/spend-limits/SpendLimits';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: economyText((await staffLocale()).code)('limitsTitle') };
}

/** A12, first part: the owner's limits on paid generation. Routing, retries and safety lists come later (SCREENS A12). */
export default function SpendLimitsPage() {
  return (
    <PermissionGate permission="ai.budget.edit">
      <OwnerText>
        <SpendLimits />
      </OwnerText>
    </PermissionGate>
  );
}
