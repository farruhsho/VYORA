'use client';

import type { AiTaskType } from '@platform/contracts';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { ModelCatalog } from './ModelCatalog';
import type { ModelView } from './logic';
import { useStudioI18n } from './messages';

/**
 * The model as one small line with «Сменить»: nobody has to choose it. A press opens the list of the mode, with prices and
 * badges, in a side sheet; only a usable model can be chosen there, and HappyWan, whose missing key or limit the form explains.
 */
export function ModelPicker({
  taskType,
  projectId,
  value,
  loading,
  hasModels,
  open,
  onOpenChange,
  onChange,
}: {
  taskType: AiTaskType;
  projectId?: string;
  value: ModelView | null;
  loading: boolean;
  /** Something can be chosen, although nothing is yet. */
  hasModels: boolean;
  /** The list, also opened by the button beside the reason that stops a take. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (view: ModelView) => void;
}) {
  const { s } = useStudioI18n();
  return (
    <>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 rounded-control text-start text-label-md hover:text-fg-muted"
        onClick={() => onOpenChange(true)}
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
      <Sheet
        open={open}
        onClose={() => onOpenChange(false)}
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
            onOpenChange(false);
          }}
        />
      </Sheet>
    </>
  );
}
