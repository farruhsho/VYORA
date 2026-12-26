'use client';

/**
 * «Модели» (spec 7): the shared catalogue. `/studio/models` is the studio read view; `/admin/ai/models` is the same
 * catalogue in admin mode with the provider check. No switches and no key fields in this build.
 */
import { PageHeader } from '@/components/shell/StaffShell';
import { ModelCatalog } from '@/features/video-studio/ModelCatalog';
import { useScreensI18n } from './messages';

export function ModelsPage({ admin = false }: { admin?: boolean }) {
  const { x } = useScreensI18n();
  return (
    <div className="grid gap-4" data-testid={admin ? 'admin-models-page' : 'studio-models-page'}>
      <PageHeader
        title={x(admin ? 'title.adminModels' : 'title.models')}
        body={x(admin ? 'models.adminBody' : 'models.body')}
      />
      <ModelCatalog mode={admin ? 'admin' : 'studio-read'} />
    </div>
  );
}
