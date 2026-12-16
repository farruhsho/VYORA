'use client';

import { Check, CircleAlert, Minus, RotateCcw } from 'lucide-react';
import { clsx } from 'clsx';
import { useI18n } from '@/i18n/provider';
import { Spinner } from './Spinner';

export type StepStatus = 'pending' | 'current' | 'running' | 'succeeded' | 'failed' | 'stale' | 'skipped';

export interface Step {
  id: string;
  label: string;
  status: StepStatus;
  /** For example the state of an approval gate. */
  note?: string;
}

const TEXT = {
  pending: 'common.stepPending',
  current: 'common.stepCurrent',
  running: 'common.stepRunning',
  succeeded: 'common.stepDone',
  failed: 'common.stepFailed',
  stale: 'common.stepStale',
  skipped: 'common.stepSkipped',
} as const;

const MARK: Record<StepStatus, string> = {
  pending: 'border border-line-input text-fg-subtle',
  current: 'border-2 border-accent text-fg',
  running: 'bg-info-subtle text-info',
  succeeded: 'bg-success-subtle text-success',
  failed: 'bg-danger-subtle text-danger',
  stale: 'bg-warning-subtle text-warning',
  skipped: 'border border-line text-fg-subtle',
};

/** The state is always an icon and a word, never a colour alone. `onSelect` makes finished steps clickable. */
export function Stepper({
  steps,
  label,
  onSelect,
}: {
  steps: readonly Step[];
  label: string;
  onSelect?: (id: string) => void;
}) {
  const { t, format } = useI18n();
  return (
    <ol aria-label={label} className="no-scrollbar flex gap-2 overflow-x-auto p-0.5">
      {steps.map((step, index) => {
        const clickable = onSelect && step.status !== 'pending';
        const body = (
          <>
            <span
              className={clsx(
                'grid size-7 shrink-0 place-items-center rounded-full text-label-md tabular-nums',
                MARK[step.status],
              )}
              aria-hidden
            >
              {step.status === 'succeeded' && <Check size={16} strokeWidth={2.25} />}
              {step.status === 'failed' && <CircleAlert size={16} strokeWidth={2} />}
              {step.status === 'stale' && <RotateCcw size={14} strokeWidth={2} />}
              {step.status === 'skipped' && <Minus size={16} strokeWidth={2} />}
              {step.status === 'running' && <Spinner size={16} />}
              {(step.status === 'pending' || step.status === 'current') && format.number(index + 1)}
            </span>
            <span className="text-start">
              <span className="block text-label-lg whitespace-nowrap">{step.label}</span>
              <span className="block text-caption whitespace-nowrap text-fg-subtle">
                {step.note ?? t(TEXT[step.status])}
              </span>
            </span>
          </>
        );
        const className = 'flex min-h-13 items-center gap-2.5 rounded-control pe-4 ps-2';
        return (
          <li
            key={step.id}
            aria-current={step.status === 'current' ? 'step' : undefined}
            className="shrink-0"
          >
            {clickable ? (
              <button
                type="button"
                className={clsx(className, 'hover:bg-hover')}
                onClick={() => onSelect(step.id)}
              >
                {body}
              </button>
            ) : (
              <div className={className}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
