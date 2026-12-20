import type { Metadata } from 'next';
import { QueuePage } from '@/features/studio-board/QueuePage';
import { screenTitle } from '@/features/studio-board/titles';
import { staffLocale } from '@/i18n/staff-locale';
import { PermissionGate } from '@/lib/session/gates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: screenTitle((await staffLocale()).code, 'title.queue') };
}

/** «Очередь GPU» (spec 6): own jobs, or everybody's with `ai.queue.manage`. */
export default function QueueRoute() {
  return (
    <PermissionGate permission={['studio.generate', 'ai.queue.manage']}>
      <QueuePage />
    </PermissionGate>
  );
}
