import type { Metadata } from 'next';
import { SeriesReportScreen } from '@/features/insights/TitleReports';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = getI18n(await staffLocale());
  return { title: t('insights.seriesTitle') };
}

export default async function SeriesReportPage({ params }: { params: Promise<{ seriesId: string }> }) {
  const { seriesId } = await params;
  return (
    <PermissionGate permission={['analytics.content.read']}>
      <SeriesReportScreen seriesId={seriesId} />
    </PermissionGate>
  );
}
