import type { Metadata } from 'next';
import { EpisodeDetail } from '@/features/admin-content/EpisodeDetail';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('content.episodesTitle') };
}

export default async function Page({ params }: { params: Promise<{ episodeId: string }> }) {
  const { episodeId } = await params;
  return (
    <PermissionGate permission={['content.edit', 'content.publish', 'content.preview']}>
      <EpisodeDetail episodeId={episodeId} />
    </PermissionGate>
  );
}
