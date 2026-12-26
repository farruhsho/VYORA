import type { Metadata } from 'next';
import { PublishingQueue } from '@/features/admin-content/PublishingQueue';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.queueTitle') };
}

export default function Page() {
  return (
    <PermissionGate permission={'content.publish'}>
      <PublishingQueue />
    </PermissionGate>
  );
}
