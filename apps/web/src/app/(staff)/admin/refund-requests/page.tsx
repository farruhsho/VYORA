import type { Metadata } from 'next';
import { OwnerText } from '@/features/economy/OwnerText';
import { RefundRequests } from '@/features/trust/RefundRequests';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.refundRequestsTitle') };
}

export default function RefundRequestsPage() {
  return (
    <PermissionGate permission="finance.refund.manage">
      <OwnerText>
        <RefundRequests />
      </OwnerText>
    </PermissionGate>
  );
}
