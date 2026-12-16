'use client';

import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock,
  RefreshCw,
  RotateCcw,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useI18n } from '@/i18n/provider';
import { Spinner } from './Spinner';

export type JobState =
  | 'queued'
  | 'waiting_budget'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'failed_needs_review'
  | 'unknown_needs_reconcile'
  | 'cancelled'
  | 'stale';

const NEUTRAL = 'bg-surface-3 text-fg-muted';
const STYLE = {
  queued: [NEUTRAL, Clock, 'common.jobQueued'],
  waiting_budget: ['bg-warning-subtle text-warning', Wallet, 'common.jobWaitingBudget'],
  running: ['bg-info-subtle text-info', null, 'common.jobRunning'],
  succeeded: ['bg-success-subtle text-success', CircleCheck, 'common.jobSucceeded'],
  failed: ['bg-danger-subtle text-danger', CircleAlert, 'common.jobFailed'],
  failed_needs_review: ['bg-danger-subtle text-danger', CircleHelp, 'common.jobNeedsReview'],
  unknown_needs_reconcile: ['bg-warning-subtle text-warning', RefreshCw, 'common.jobReconcile'],
  cancelled: [NEUTRAL, Ban, 'common.jobCancelled'],
  stale: ['bg-warning-subtle text-warning', RotateCcw, 'common.jobStale'],
} as const satisfies Record<JobState, readonly [string, LucideIcon | null, string]>;

/** State of an AI job or a render. Always an icon and a word. */
export function JobStatus({
  state,
  label,
  progress,
  attempt,
}: {
  state: JobState;
  /** Replaces the standard text, for example "Failed: content rejected". */
  label?: string;
  /** 0 to 1, only when the provider reports it. Never estimated. */
  progress?: number;
  attempt?: { n: number; max: number };
}) {
  const { t, format } = useI18n();
  const [style, Icon, text] = STYLE[state];
  return (
    <span
      className={clsx(
        'inline-flex min-h-6 items-center gap-1.5 rounded-chip px-2 text-label-md whitespace-nowrap',
        style,
      )}
    >
      {Icon ? <Icon size={14} strokeWidth={2} aria-hidden /> : <Spinner size={14} />}
      {label ?? t(text)}
      {progress !== undefined && <span className="tabular-nums">{format.percent(progress)}</span>}
      {attempt && <span className="text-fg-muted">· {t('common.attempt', attempt)}</span>}
    </span>
  );
}
