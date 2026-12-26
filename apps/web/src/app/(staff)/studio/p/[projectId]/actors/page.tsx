import type { Metadata } from 'next';
import { ActorsPage } from '@/features/studio-actors/ActorsPage';
import { actorsTitle } from '@/features/studio-actors/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: actorsTitle((await staffLocale()).code) };
}

/** «Актёры»: the people of a series, made before its scenes. */
export default async function ActorsRoute({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <PermissionGate permission="studio.project.read">
      <ActorsPage projectId={projectId} />
    </PermissionGate>
  );
}
