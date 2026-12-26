import type { Metadata } from 'next';
import { Assets } from '@/features/admin-content/Assets';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.assetsTitle') };
}

export default function Page() {
  return (
    <PermissionGate permission={['studio.project.read', 'content.edit', 'brand.production.manage']}>
      <Assets />
    </PermissionGate>
  );
}
