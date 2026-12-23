'use client';

import type { AiTaskType } from '@platform/contracts';
import { ChevronRight } from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { ModelBadges, ModelCatalog, SellerPrices } from './ModelCatalog';
import type { ModelView } from './logic';
import { useStudioI18n } from './messages';

/**
 * «Модель» of the composer (spec 3.1(2)): the routed default with its badges. A click opens the catalogue of the mode in a
 * side sheet; only a usable model can be chosen there, and HappyWan, whose missing key or limit the composer explains.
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
  /** The list, also opened by the button beside the Generate button. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (view: ModelView) => void;
}) {
  const { s } = useStudioI18n();
  return (
    <>
      <button
        type="button"
        className="grid w-full gap-2 rounded-card border border-line bg-surface-1 p-3 text-start hover:bg-surface-2"
        onClick={() => onOpenChange(true)}
        aria-haspopup="dialog"
        data-testid="studio-model-picker"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-caption text-fg-subtle">{s('composer.model')}</span>
            {loading ? (
              <Skeleton shape="text" className="w-40" />
            ) : (
              <span className="block truncate type-title-sm" dir="auto">
                {value ? value.name : s(hasModels ? 'model.choose' : 'model.none')}
              </span>
            )}
          </span>
          <span className="flex items-center gap-1 text-label-md text-fg-muted">
            {s('model.change')}
            <ChevronRight size={16} aria-hidden className="rtl:rotate-180" />
          </span>
        </span>
        {value && <ModelBadges view={value} compact />}
        {value?.cloud && <SellerPrices view={value} />}
        {value && value.reasons.length > 0 && (
          <span className="text-caption text-danger" data-testid="studio-model-picker-reason">
            {value.reasons.map((key) => s(key)).join(' · ')}
          </span>
        )}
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
