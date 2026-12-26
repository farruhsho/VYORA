import type { Metadata } from 'next';
import { ShootPage } from '@/features/studio-shoot/ShootPage';
import { shootTitle } from '@/features/studio-shoot/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: shootTitle((await staffLocale()).code) };
}

/** «Снять по очереди»: every scene of an episode with its prompt, its state and its video, shot one after another. */
export default async function ShootRoute({
  params,
}: {
  params: Promise<{ projectId: string; episodeId: string }>;
}) {
  const { projectId, episodeId } = await params;
  return (
    <PermissionGate permission="studio.project.read">
      <ShootPage projectId={projectId} episodeId={episodeId} />
    </PermissionGate>
  );
}
