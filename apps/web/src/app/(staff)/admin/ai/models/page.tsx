import type { Metadata } from 'next';
import { ModelsPage } from '@/features/studio-board/ModelsPage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.adminModels') };
}

/** The model catalogue in admin mode: read-only plus the provider check in this build (spec 7). */
export default function AdminModelsRoute() {
  return (
    <PermissionGate permission="ai.registry.read">
      <ModelsPage admin />
    </PermissionGate>
  );
}
