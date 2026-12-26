import type { Metadata } from 'next';
import { BoardPage } from '@/features/studio-board/BoardPage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.board') };
}

/** «Съёмочная доска» of one episode; `?shot=` opens the shot panel (spec 4). */
export default async function BoardRoute({
  params,
}: {
  params: Promise<{ projectId: string; episodeId: string }>;
}) {
  const { projectId, episodeId } = await params;
  return (
    <PermissionGate permission="studio.project.read">
      <BoardPage projectId={projectId} episodeId={episodeId} />
    </PermissionGate>
  );
}
