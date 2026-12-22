import type { Metadata } from 'next';
import { Languages } from '@/features/admin-content/Languages';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.languagesTitle') };
}

export default function Page() {
  return (
    <PermissionGate permission={'platform.languages.edit'}>
      <Languages />
    </PermissionGate>
  );
}
