'use client';

import type { AiTaskType } from '@platform/contracts';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { useBackCloses } from '@/lib/utils/useBackCloses';
import { ModelCatalog } from './ModelCatalog';
import type { ModelView } from './logic';
import { useStudioI18n } from './messages';

/** The model as one small line with «Сменить», under «Ещё настройки»: nobody has to choose it. */
export function ModelRow({
  value,
  loading,
  hasModels,
  onOpen,
}: {
  value: ModelView | null;
  loading: boolean;
  /** Something can be chosen, although nothing is yet. */
  hasModels: boolean;
  onOpen: () => void;
}) {
  const { s } = useStudioI18n();
  return (
    <button
      type="button"
      className="flex min-h-11 w-full items-center gap-2 rounded-control text-start text-label-md hover:text-fg-muted"
      onClick={onOpen}
      aria-haspopup="dialog"
      data-testid="studio-model-picker"
    >
      <span className="shrink-0 text-fg-muted">{s('composer.model')}</span>
      {loading ? (
        <Skeleton shape="text" className="min-w-0 flex-1" />
      ) : (
        <span className="min-w-0 flex-1 truncate" dir="auto">
          {value
            ? [value.name, value.cloud ? value.seller : value.local ? s('generate.free') : null]
                .filter(Boolean)
                .join(' · ')
            : s(hasModels ? 'model.notChosen' : 'model.none')}
        </span>
      )}
      <span className="shrink-0 text-link underline-offset-4 hover:underline">{s('model.change')}</span>
    </button>
  );
}

/**
 * The list of the mode, with prices and badges, in a side sheet. Only a usable model can be chosen there, and HappyWan, whose
 * missing key or limit the form explains. The button beside the reason that stops a take opens it as well.
 */
export function ModelSheet({
  taskType,
  projectId,
  value,
  open,
  onClose,
  onChange,
}: {
  taskType: AiTaskType;
  projectId?: string;
  value: ModelView | null;
  open: boolean;
  onClose: () => void;
  onChange: (view: ModelView) => void;
}) {
  const { s } = useStudioI18n();
  useBackCloses(open, onClose);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={s('model.catalogTitle')}
      variant="side"
      testId="studio-model-sheet"
    >
      <ModelCatalog
        mode="picker"
        taskType={taskType}
        {...(projectId ? { projectId } : {})}
        selectedId={value?.modelId ?? null}
        onSelect={(view) => {
          onChange(view);
          onClose();
        }}
      />
    </Sheet>
  );
}
