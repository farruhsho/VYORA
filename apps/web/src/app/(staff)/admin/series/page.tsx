import type { Metadata } from 'next';
import { SeriesList } from '@/features/admin-content/SeriesList';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.seriesTitle') };
}

export default function Page() {
  return (
    <PermissionGate permission={['content.edit', 'content.publish', 'content.preview']}>
      <SeriesList />
    </PermissionGate>
  );
}
