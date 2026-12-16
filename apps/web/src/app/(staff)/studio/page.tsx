import type { Metadata } from 'next';
import { ProjectList } from '@/features/studio/ProjectList';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: getI18n(await staffLocale()).t('staff.projectsTitle') };
}

export default function ProjectsPage() {
  return (
    <PermissionGate permission="studio.project.read">
      <ProjectList />
    </PermissionGate>
  );
}
