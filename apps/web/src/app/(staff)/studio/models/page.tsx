import type { Metadata } from 'next';
import { ModelsPage } from '@/features/studio-board/ModelsPage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.models') };
}

/** «Модели»: the read-only catalogue of the studio (spec 7). */
export default function ModelsRoute() {
  return (
    <PermissionGate permission={['studio.generate', 'ai.registry.read']}>
      <ModelsPage />
    </PermissionGate>
  );
}
