import type { Metadata } from 'next';
import { GeneratePage } from '@/features/studio-board/GeneratePage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.generate') };
}

/** «Генератор»: the sandbox, or a shot of the board with `?shot=` (spec 5). */
export default function GenerateRoute() {
  return (
    <PermissionGate permission="studio.generate">
      <GeneratePage />
    </PermissionGate>
  );
}
