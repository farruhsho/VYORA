import type { Metadata } from 'next';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { OwnerText } from '@/features/economy/OwnerText';
import { Approvals } from '@/features/finance/Approvals';
import { financeText } from '@/features/finance/text';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('approvalsTitle') };
}

export default function ApprovalsPage() {
  return (
    <PermissionGate permission={adminRoutes.listApprovals.auth.permission}>
      <OwnerText>
        <Approvals />
      </OwnerText>
    </PermissionGate>
  );
}
