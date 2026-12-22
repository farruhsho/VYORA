import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { TaxRates } from '@/features/finance/TaxRates';
import { financeText } from '@/features/finance/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('ratesTitle') };
}

export default function RatesPage() {
  return (
    <PermissionGate permission={['finance.operations.read']}>
      <OwnerText>
        <TaxRates />
      </OwnerText>
    </PermissionGate>
  );
}
