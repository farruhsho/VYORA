import type { Metadata } from 'next';
import { EpisodeReportScreen } from '@/features/insights/TitleReports';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = getI18n(await staffLocale());
  return { title: t('insights.episodes') };
}

export default async function EpisodeReportPage({ params }: { params: Promise<{ episodeId: string }> }) {
  const { episodeId } = await params;
  return (
    <PermissionGate permission={['analytics.content.read']}>
      <EpisodeReportScreen episodeId={episodeId} />
    </PermissionGate>
  );
}
