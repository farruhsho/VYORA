'use client';

/**
 * The queue (spec 6) as a compact table: position, job with the start of its prompt and its time, status with «Попытка n из
 * m», model, elapsed, author and the actions «Отменить» / «Повторить», plus bulk cancel. On a phone every job is a card.
 * Data: `ai.listJobs` (own jobs; `ai.queue.manage` sees all). Only jobs of our one GPU have a position: they run one at a
 * time, while a paid seller starts at once.
 */
import type { AiJobSummary, GenerationJobStatus } from '@platform/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { JobStatus, type JobState } from '@/components/ui/JobStatus';
import { useToast } from '@/components/ui/Toast';
import { describeError } from '@/lib/api/errors';
import { PHONE, useMediaQuery } from '@/lib/utils/useMediaQuery';
import { api, keys } from './api';
import { cloudLabelOf, fileWaitOf, lateCancelOf, serverTextOf } from './cloud';
import { useCancelQuestion, useCostQuestion } from './CostDialog';
import { POLL_MS, cardStateOf, clock, isUnfinished, ownText, queuePositions } from './logic';
import { useStudioI18n, type StudioKey } from './messages';
import { runTwoStep, type PendingStart, type RunAnswer } from './spend';
import { spendErrorText } from './spendError';
import { useNow } from './TakeCard';

export type QueueFilter = 'active' | 'done' | 'failed' | 'review';

export const QUEUE_FILTERS: Record<QueueFilter, { key: StudioKey; statuses: GenerationJobStatus[] }> = {
  active: {
    key: 'queue.filter.active',
    statuses: ['QUEUED', 'SUBMITTING', 'RUNNING', 'PENDING_APPROVAL', 'BLOCKED_BUDGET'],
  },
  done: { key: 'queue.filter.done', statuses: ['SUCCEEDED'] },
  failed: { key: 'queue.filter.failed', statuses: ['FAILED_NEEDS_REVIEW', 'REJECTED_SAFETY', 'CANCELLED'] },
  review: { key: 'queue.filter.review', statuses: ['UNKNOWN_NEEDS_RECONCILE', 'FAILED_NEEDS_REVIEW'] },
};

const JOB_STATE: Record<GenerationJobStatus, JobState> = {
  QUEUED: 'queued',
  SUBMITTING: 'running',
  RUNNING: 'running',
  SUCCEEDED: 'succeeded',
  FAILED_NEEDS_REVIEW: 'failed_needs_review',
  UNKNOWN_NEEDS_RECONCILE: 'unknown_needs_reconcile',
  PENDING_APPROVAL: 'waiting_budget',
  BLOCKED_BUDGET: 'waiting_budget',
  REJECTED_SAFETY: 'failed',
  CANCELLED: 'cancelled',
};

/** A longer state does not fit a badge: the badge says the state in a word, and the sentence stands below it. */
const BADGE_LENGTH = 30;

/** Jobs of one queue filter, polled every 3 s while one is unfinished. */
export function useQueueJobs(filter: QueueFilter, projectId?: string) {
  const statuses = QUEUE_FILTERS[filter].statuses;
  const query = { status: statuses, limit: 50, ...(projectId ? { projectId } : {}) };
  return useQuery({
    queryKey: keys.jobs({ status: statuses.join(','), ...(projectId ? { projectId } : {}) }),
    queryFn: ({ signal }) =>
      api.ai.listJobs(
        { query: { ...query, sort: filter === 'active' ? 'queuedAt' : '-queuedAt' } },
        { signal },
      ),
    refetchInterval: (state) =>
      (state.state.data?.items ?? []).some((job) => isUnfinished(job.status)) ? POLL_MS : false,
  });
}

/** The start of the prompt: it tells one take of the sandbox from the next. */
function JobPrompt({ jobId }: { jobId: string }) {
  const prompt = useQuery({
    queryKey: keys.jobPrompt(jobId),
    queryFn: async ({ signal }) => {
      const { input } = await api.ai.getJob({ params: { jobId } }, { signal });
      return typeof input.prompt === 'string' ? ownText(input.prompt) : '';
    },
    staleTime: Infinity,
    retry: false,
  });
  if (!prompt.data) return null;
  return (
    <span className="line-clamp-2 max-w-72 text-caption text-fg-muted" dir="auto">
      {prompt.data}
    </span>
  );
}

export function QueueTable({
  projectId,
  initialFilter = 'active',
  density = 'compact',
  cards = false,
}: {
  projectId?: string;
  initialFilter?: QueueFilter;
  density?: 'compact' | 'comfortable';
  /** In the side sheet, which is too narrow for the table. */
  cards?: boolean;
}) {
  const { s, t, format, locale } = useStudioI18n();
  const asCards = useMediaQuery(PHONE) || cards;
  const toast = useToast();
  const client = useQueryClient();
  const [filter, setFilter] = useState<QueueFilter>(initialFilter);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useRef<PendingStart | null>(null);
  const cost = useCostQuestion();
  const cancelling = useCancelQuestion();
  const jobs = useQueueJobs(filter, projectId);
  const rows = jobs.data?.items;
  const now = useNow((rows ?? []).some((job) => job.status === 'RUNNING' || job.status === 'SUBMITTING'));
  const positions = queuePositions(rows ?? []);

  const refresh = () => void client.invalidateQueries({ queryKey: keys.all });

  const cancel = async (ids: readonly string[]) => {
    if (!(await cancelling.ask((rows ?? []).filter((job) => ids.includes(job.id))))) return;
    setBusy(ids.length === 1 ? ids[0]! : 'bulk');
    let ended = 0;
    let asked = 0;
    try {
      for (const jobId of ids) {
        const { status } = await api.ai.cancelJob({ params: { jobId }, body: {} });
        if (status === 'CANCELLED') ended += 1;
        else asked += 1;
      }
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      const said = [
        ...(ended > 0 ? [s('queue.cancelled', { n: ended })] : []),
        // A take that is being made only gets the request, and a seller may finish it all the same.
        ...(asked > 0 ? [s('queue.cancelAsked', { n: asked })] : []),
      ];
      if (said.length > 0) toast.show({ message: said.join('. ') });
      setSelected(new Set());
      setBusy(null);
      refresh();
    }
  };

  const retry = async (job: AiJobSummary) => {
    setBusy(job.id);
    try {
      const result = await runTwoStep(
        async ({ estimateToken, idempotencyKey }) =>
          (await api.ai.retryJob({
            params: { jobId: job.id },
            body: estimateToken ? { estimateToken } : {},
            idempotencyKey,
          })) as RunAnswer,
        { pending, confirm: (estimate) => cost.ask({ estimate }) },
      );
      if (result.kind === 'started') toast.show({ variant: 'success', message: s('job.retried') });
      else if (result.kind === 'blocked') {
        toast.show({
          variant: 'error',
          message: result.estimate.blockers.map((b) => b.message).join('; ') || s('job.retryBlocked'),
        });
      }
    } catch (error) {
      toast.show({ variant: 'error', message: spendErrorText({ s, t }, error) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const jobCell = (job: AiJobSummary) => (
    <span className="grid min-w-40 gap-0.5">
      <span dir="auto">{job.shotId ? job.label || s('queue.context.shot') : s('queue.context.sandbox')}</span>
      <JobPrompt jobId={job.id} />
      <time dateTime={job.queuedAt} className="text-caption text-fg-subtle tabular-nums">
        {format.date(job.queuedAt, 'dateTime')}
      </time>
    </span>
  );
  const modelOf = (job: AiJobSummary) => cloudLabelOf(job.modelKey) ?? job.modelKey ?? '—';
  const statusCell = (job: AiJobSummary) => {
    const state = cardStateOf(job, { position: positions.get(job.id) ?? null, now });
    const text = s(state.key, state.values);
    const fits = text.length <= BADGE_LENGTH;
    const note = fileWaitOf(job) ?? lateCancelOf(job);
    const explained = serverTextOf(job, locale.code) ?? (note ? s(note) : fits ? null : text);
    return (
      <span className="grid gap-0.5">
        <JobStatus
          state={JOB_STATE[job.status]}
          {...(fits ? { label: text } : {})}
          {...(job.maxAttempts > 1 && job.attemptCount > 0
            ? { attempt: { n: job.attemptCount, max: job.maxAttempts } }
            : {})}
        />
        {explained && (
          <span
            className="max-w-64 text-caption [overflow-wrap:anywhere] text-fg-muted"
            data-testid="studio-queue-reason"
          >
            {explained}
          </span>
        )}
        {job.isTest && <span className="text-caption text-danger">{s('takes.test')}</span>}
      </span>
    );
  };
  const elapsedOf = (job: AiJobSummary) => {
    const { elapsedSec } = cardStateOf(job, { now });
    return elapsedSec === null ? null : clock(elapsedSec);
  };
  const actionsCell = (job: AiJobSummary) => {
    const state = cardStateOf(job, { now });
    return (
      <span className="flex gap-1">
        {state.canCancel && (
          <Button
            size="sm"
            variant="ghost"
            label={s('job.cancel')}
            loading={busy === job.id}
            onClick={() => void cancel([job.id])}
          />
        )}
        {state.canRetry && (
          <Button
            size="sm"
            label={s('job.retry')}
            loading={busy === job.id}
            onClick={() => void retry(job)}
          />
        )}
      </span>
    );
  };

  const columns: Column<AiJobSummary>[] = [
    {
      id: 'position',
      header: s('queue.col.position'),
      align: 'end',
      width: '3.5rem',
      cell: (job) =>
        positions.get(job.id) ?? (job.status === 'RUNNING' || job.status === 'SUBMITTING' ? '▶' : '—'),
    },
    { id: 'context', header: s('queue.col.context'), cell: jobCell },
    { id: 'status', header: s('queue.col.status'), cell: statusCell },
    { id: 'model', header: s('queue.col.model'), mono: true, cell: modelOf },
    {
      id: 'eta',
      header: s('queue.col.elapsed'),
      align: 'end',
      cell: (job) => elapsedOf(job) ?? '—',
    },
    {
      id: 'author',
      header: s('queue.col.author'),
      cell: (job) => <bdi>{job.requestedBy?.displayName ?? s('queue.system')}</bdi>,
    },
    { id: 'actions', header: s('queue.col.actions'), cell: actionsCell },
  ];
  /** On a phone and in the side sheet. Every card has its own buttons, so there is nothing to select. */
  const card = (job: AiJobSummary) => (
    <div className="grid justify-items-start gap-2" data-testid="studio-queue-card">
      {jobCell(job)}
      {statusCell(job)}
      <span className="text-caption text-fg-muted">
        {[modelOf(job), elapsedOf(job), job.requestedBy?.displayName].filter(Boolean).join(' · ')}
      </span>
      {actionsCell(job)}
    </div>
  );

  const cancellable = (rows ?? [])
    .filter((job) => selected.has(job.id) && cardStateOf(job).canCancel)
    .map((job) => job.id);

  return (
    <div className="grid gap-3" data-testid="studio-queue">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={s('queue.filters')}>
        {(Object.keys(QUEUE_FILTERS) as QueueFilter[]).map((id) => (
          <Chip
            key={id}
            label={s(QUEUE_FILTERS[id].key)}
            selected={filter === id}
            onClick={() => {
              setFilter(id);
              setSelected(new Set());
            }}
          />
        ))}
      </div>
      <DataTable
        caption={s('queue.caption')}
        columns={columns}
        rows={rows}
        rowKey={(job) => job.id}
        rowLabel={(job) => job.label || job.id}
        density={density}
        renderCard={card}
        cards={cards}
        {...(asCards
          ? {}
          : {
              selected,
              onSelectedChange: setSelected,
              bulkActions: [
                {
                  label: s('queue.bulkCancel'),
                  variant: 'danger' as const,
                  disabled: cancellable.length === 0,
                  loading: busy === 'bulk',
                  onClick: () => void cancel(cancellable),
                },
              ],
            })}
        loading={jobs.isPending}
        error={jobs.error}
        onRetry={() => void jobs.refetch()}
        empty={{ title: s('queue.empty'), body: s('queue.emptyBody'), variant: 'first-use' }}
      />
      {cost.dialog}
      {cancelling.dialog}
    </div>
  );
}
