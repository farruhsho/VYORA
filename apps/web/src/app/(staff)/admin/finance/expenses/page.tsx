import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { Expenses } from '@/features/finance/Expenses';
import { financeText } from '@/features/finance/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('expensesTitle') };
}

export default function ExpensesPage() {
  return (
    <PermissionGate permission={['finance.operations.read', 'finance.expense.record', 'finance.report.read']}>
      <OwnerText>
        <Expenses />
      </OwnerText>
    </PermissionGate>
  );
}
