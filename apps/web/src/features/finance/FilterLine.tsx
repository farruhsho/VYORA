'use client';

import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';

/**
 * The filters of a report or a list as one line that says what is chosen now, for example «7 дней · все страны». A press
 * opens the fields below it (docs/design/SIMPLE_UI.md, Admin). Nothing that changes the numbers may be missing in the
 * line: test data and a narrower choice stand there too.
 */
export function FilterLine({
  chosen,
  children,
  testId = 'app-filters',
}: {
  /** In the words of the screen, the most important first. */
  chosen: readonly string[];
  children: ReactNode;
  testId?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mb-5" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-control border border-line px-3 py-1.5 text-start text-label-lg hover:bg-hover"
      >
        <SlidersHorizontal size={18} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
        <span className="min-w-0">
          <span className="sr-only">{t('nav.filters')}: </span>
          {chosen.join(' · ')}
        </span>
        <ChevronDown
          size={18}
          strokeWidth={1.75}
          className={clsx(
            'shrink-0 text-fg-muted transition-transform duration-(--vy-duration-fast) motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      <div id={id} hidden={!open} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {children}
      </div>
    </div>
  );
}
