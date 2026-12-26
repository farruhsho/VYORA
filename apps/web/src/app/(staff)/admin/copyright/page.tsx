import type { Metadata } from 'next';
import { Notices } from '@/features/trust/Notices';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('trust.noticesTitle') };
}

export default function CopyrightPage() {
  return (
    <PermissionGate permission="moderation.copyright.manage">
      <Notices />
    </PermissionGate>
  );
}
