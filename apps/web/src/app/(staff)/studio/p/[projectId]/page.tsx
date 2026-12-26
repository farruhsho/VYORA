import type { Metadata } from 'next';
import { ProjectPage } from '@/features/studio/ProjectPage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.project') };
}

/** «Сериал»: episodes, their scripts and G1 (spec 2). */
export default async function ProjectRoute({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <PermissionGate permission="studio.project.read">
      <ProjectPage projectId={projectId} />
    </PermissionGate>
  );
}
