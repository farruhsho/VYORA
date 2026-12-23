import type { Metadata } from 'next';
import { StudioHome } from '@/features/studio/StudioHome';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.home') };
}

export default function ProjectsPage() {
  return (
    <PermissionGate permission="studio.project.read">
      <StudioHome />
    </PermissionGate>
  );
}
