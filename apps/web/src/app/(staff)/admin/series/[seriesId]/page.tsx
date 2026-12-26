import type { Metadata } from 'next';
import { SeriesDetail } from '@/features/admin-content/SeriesDetail';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.seriesTitle') };
}

export default async function Page({ params }: { params: Promise<{ seriesId: string }> }) {
  const { seriesId } = await params;
  return (
    <PermissionGate permission={['content.edit', 'content.publish', 'content.preview']}>
      <SeriesDetail seriesId={seriesId} />
    </PermissionGate>
  );
}
