'use client';

/**
 * The takes column (spec 3.3): newest first, a grid of 9:16 cards (two in a row in the narrow column) with every JobStatus
 * state. It polls every 3 s while a visible job is unfinished and not at all otherwise (no SSE, U-10). A finished take raises
 * the toast «Дубль готов» and «(1) Готово» in the tab title. A job whose state at ComfyUI is unknown is never offered a retry.
 */
import type { AiJob, AiJobSummary, AiResult } from '@platform/contracts';
import { REJECT_TAGS } from '@platform/contracts/dist/video-studio';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { ApiError, describeError, isTransient } from '@/lib/api/errors';
import { api, keys, type JobFilter } from './api';
import { useCancelQuestion, useCostQuestion } from './CostDialog';
import {
  POLL_MS,
  cancelToastOf,
  isUnfinished,
  queuePositions,
  valuesFromJobInput,
  type ComposerValues,
} from './logic';
import { useStudioI18n, type StudioKey } from './messages';
import { readReject, useRejectVersion } from './rejects';
import { runTwoStep, type PendingStart, type RunAnswer } from './spend';
import { spendErrorText } from './spendError';
import { TakeCard } from './TakeCard';

export type TakesSource =
  { kind: 'shot'; shotId: string; label: string } | { kind: 'sandbox'; projectId: string };

export interface Take {
  job: AiJobSummary;
  result: AiResult | null;
  takeNo: number;
  /** The job is done and its video is being asked for. */
  isReading?: boolean;
}

type Filter = 'all' | 'video' | 'image' | 'selected' | 'rejected';
/** Among so few nothing has to be sorted out. */
const FEW = 6;
const FILTERS: readonly { id: Filter; key: StudioKey }[] = [
  { id: 'all', key: 'takes.filter.all' },
  { id: 'video', key: 'takes.filter.video' },
  { id: 'image', key: 'takes.filter.image' },
  { id: 'selected', key: 'takes.filter.selected' },
  { id: 'rejected', key: 'takes.filter.rejected' },
];

const hasUnfinished = (jobs: readonly AiJobSummary[] | undefined) =>
  (jobs ?? []).some((job) => isUnfinished(job.status));

export function filterOf(source: TakesSource): JobFilter {
  return source.kind === 'shot' ? { shotId: source.shotId } : { projectId: source.projectId };
}

/** The jobs of a shot or of the sandbox, polled every 3 s while one is unfinished. */
export function useTakeJobs(source: TakesSource) {
  const filter = filterOf(source);
  return useQuery({
    queryKey: keys.jobs(filter),
    queryFn: ({ signal }) => api.ai.listJobs({ query: { ...filter, limit: 48 } }, { signal }),
    refetchInterval: (query) => (hasUnfinished(query.state.data?.items) ? POLL_MS : false),
  });
}

/**
 * What a take held of the limits is spent or free again once it ends, so the price under the form is asked for again. It
 * stands beside the form, not in the grid: in the side sheet of the board the grid is another tab.
 */
export function useLimitsAfterTakes(source: TakesSource) {
  const client = useQueryClient();
  const jobs = useTakeJobs(source).data?.items;
  const seen = useRef<Map<string, AiJobSummary['status']> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    const before = seen.current;
    seen.current = new Map(jobs.map((job) => [job.id, job.status]));
    const ended = jobs.some(
      (job) => !isUnfinished(job.status) && isUnfinished(before?.get(job.id) ?? job.status),
    );
    if (ended) void client.invalidateQueries({ queryKey: keys.estimates() });
  }, [jobs, client]);
}

/** «Не так часто»: the seconds that the server asks to wait. A long list is read job by job, so it can meet the limit. */
const waitOf = (error: unknown): number | null =>
  error instanceof ApiError && error.status === 429 ? (error.retryAfterSeconds ?? 10) : null;

/** Results of finished jobs. A finished job does not change, so it is read once. */
export function useJobDetails(jobIds: readonly string[]) {
  return useQueries({
    queries: jobIds.map((jobId) => ({
      queryKey: keys.job(jobId),
      queryFn: ({ signal }: { signal: AbortSignal }) => api.ai.getJob({ params: { jobId } }, { signal }),
      staleTime: Infinity,
      // Without another try a paid clip would stand there without its picture until the page is loaded again.
      retry: (failures: number, error: Error) =>
        waitOf(error) !== null ? failures < 4 : failures < 2 && isTransient(error),
      retryDelay: (attempt: number, error: Error) =>
        (waitOf(error) ?? Math.min(2 ** attempt, 8)) * 1000 * (1 + Math.random() / 4),
    })),
  });
}

export function TakesGrid({
  source,
  activeResultId,
  etaPerTakeSec,
  onOpen,
  onReuse,
  locked = false,
  isNewestShown = false,
}: {
  source: TakesSource;
  activeResultId?: string | null;
  /** Seconds per take from the last estimate, for «1:12 из ~1:40». */
  etaPerTakeSec?: number | null;
  onOpen?: (take: Take) => void;
  /** Puts the settings and the pictures of a refused take into the composer. */
  onReuse?: (values: Partial<ComposerValues>) => void;
  /** Nothing can be shot now, so a failed take is not started once more. */
  locked?: boolean;
  /** The newest take opens by itself, in sight of the person: no message stands over it. */
  isNewestShown?: boolean;
}) {
  const { s, sKey, t } = useStudioI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useRef<PendingStart | null>(null);
  const cost = useCostQuestion();
  const cancelling = useCancelQuestion();
  useRejectVersion();

  const jobsQuery = useTakeJobs(source);
  const jobs = useMemo(() => jobsQuery.data?.items ?? [], [jobsQuery.data]);
  const doneIds = jobs.filter((job) => job.status === 'SUCCEEDED').map((job) => job.id);
  const details = useJobDetails(doneIds);
  const detailById = new Map<string, AiJob>();
  details.forEach((query, index) => {
    if (query.data) detailById.set(doneIds[index]!, query.data);
  });

  const chronological = [...jobs].sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  const numberOf = new Map(chronological.map((job, index) => [job.id, index + 1]));
  const positions = queuePositions(jobs);
  const takes: Take[] = jobs.map((job) => ({
    job,
    result: detailById.get(job.id)?.results[0] ?? null,
    takeNo: numberOf.get(job.id) ?? 0,
  }));

  const belongs = ({ job, result }: Take, to: Filter): boolean => {
    switch (to) {
      case 'video':
        return job.taskType === 'VIDEO_GENERATION';
      case 'image':
        return job.taskType === 'IMAGE_GENERATION';
      case 'selected':
        return Boolean(result?.isSelected);
      case 'rejected':
        return result ? readReject(result.id) !== null : false;
      default:
        return true;
    }
  };
  const shown = takes.filter((take) => belongs(take, filter));
  /** Only what tells some takes from the others. */
  const filters = FILTERS.filter(({ id }) => {
    const count = takes.filter((take) => belongs(take, id)).length;
    return id === 'all' || id === filter || (count > 0 && count < takes.length);
  });

  // A take that finished since the last answer: a toast and «(n) Готово» in the tab title until the tab is looked at.
  const seen = useRef<Map<string, string> | null>(null);
  /** The message «Дубль готов» goes away with the first look at that take, and with its button when this list goes. */
  const [message, setMessage] = useState<{ jobId: string; close: () => void } | null>(null);
  /** The same words for a screen reader alone, when the take opened by itself. */
  const [spoken, setSpoken] = useState<string | null>(null);
  const open =
    onOpen &&
    ((take: Take) => {
      if (take.job.id === message?.jobId) message.close();
      onOpen(take);
    });
  const now = useRef({ open, isNewestShown, message });
  useEffect(() => {
    now.current = { open, isNewestShown, message };
  });
  const isMessageSeen = isNewestShown && message !== null && message.jobId === doneIds[0];
  useEffect(() => {
    if (isMessageSeen) message.close();
  }, [isMessageSeen, message]);
  useEffect(() => () => message?.close(), [message]);
  useEffect(() => {
    if (!jobsQuery.data) return;
    const before = seen.current;
    seen.current = new Map(jobs.map((job) => [job.id, job.status]));
    if (!before) return;
    const finished = jobs.filter(
      (job) => job.status === 'SUCCEEDED' && before.get(job.id) && before.get(job.id) !== 'SUCCEEDED',
    );
    if (finished.length === 0) return;
    const first = finished[0]!;
    const newest = jobs.find((job) => job.status === 'SUCCEEDED');
    if (now.current.isNewestShown && newest?.id === first.id) setSpoken(first.id);
    else {
      // One message at a time, and its button leads to the take that ended last.
      now.current.message?.close();
      const close = toast.show({
        variant: 'success',
        message: s('takes.ready'),
        action: {
          label: s('takes.show'),
          onClick: () => {
            const detail = client.getQueryData<AiJob>(keys.job(first.id));
            now.current.open?.({ job: first, result: detail?.results[0] ?? null, takeNo: 0 });
          },
        },
      });
      setMessage({ jobId: first.id, close });
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      const original = document.title.replace(/^\(\d+\) [^·]+· /, '');
      document.title = `${s('takes.titleReady', { n: finished.length })} · ${original}`;
      const restore = () => {
        if (document.visibilityState === 'visible') {
          document.title = original;
          document.removeEventListener('visibilitychange', restore);
        }
      };
      document.addEventListener('visibilitychange', restore);
    }
  }, [jobsQuery.data, jobs, toast, s, client]);

  const refresh = () => void client.invalidateQueries({ queryKey: keys.all });

  const cancel = async (job: AiJobSummary) => {
    if (!(await cancelling.ask([job]))) return;
    setBusy(job.id);
    try {
      const answer = await api.ai.cancelJob({ params: { jobId: job.id }, body: {} });
      toast.show({ message: s(cancelToastOf(answer)) });
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusy(null);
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
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: spendErrorText({ s, t }, error) });
      refresh();
    } finally {
      setBusy(null);
    }
  };

  const edit = async (job: AiJobSummary) => {
    setBusy(job.id);
    try {
      const { input } = await api.ai.getJob({ params: { jobId: job.id } });
      onReuse?.(valuesFromJobInput(input, job.taskType, job.selectedModelId));
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusy(null);
    }
  };

  const header =
    source.kind === 'shot'
      ? s('takes.shot', { label: source.label, count: takes.length })
      : s('takes.sandbox', { count: takes.length });

  return (
    <section className="grid min-h-0 content-start gap-3" aria-label={header} data-testid="studio-takes">
      <h2 className="type-title-md">{header}</h2>
      <p role="status" className="sr-only">
        {spoken && <span key={spoken}>{s('takes.ready')}</span>}
      </p>
      {(filter !== 'all' || (takes.length > FEW && filters.length > 1)) && (
        <div className="flex flex-wrap gap-x-1.5 gap-y-3" role="group" aria-label={s('takes.filters')}>
          {filters.map(({ id, key }) => (
            <Chip key={id} label={s(key)} selected={filter === id} onClick={() => setFilter(id)} />
          ))}
        </div>
      )}
      {jobsQuery.isPending ? (
        <LoadingRegion className="grid grid-cols-2 gap-2">
          <Skeleton shape="poster" />
          <Skeleton shape="poster" />
        </LoadingRegion>
      ) : jobsQuery.isError ? (
        <ErrorState error={jobsQuery.error} onRetry={() => void jobsQuery.refetch()} compact />
      ) : shown.length === 0 ? (
        <p className="text-body-sm text-fg-muted" data-testid="studio-takes-empty">
          {s(takes.length === 0 ? 'takes.empty' : 'takes.emptyFiltered')}
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
          {shown.map((take) => {
            const note = take.result ? readReject(take.result.id) : null;
            const tag = note?.tags[0] ? REJECT_TAGS.find((entry) => entry.id === note.tags[0]) : undefined;
            return (
              <li key={take.job.id} className="min-w-0">
                <TakeCard
                  job={take.job}
                  result={take.result}
                  takeNo={take.takeNo}
                  position={positions.get(take.job.id) ?? null}
                  etaSec={etaPerTakeSec ?? null}
                  active={Boolean(activeResultId && take.result?.id === activeResultId)}
                  rejectLabel={tag ? sKey(tag.labelKey) : note && s('stage.rejectedLocal')}
                  busy={busy === take.job.id}
                  {...(open ? { onOpen: () => open(take) } : {})}
                  onCancel={() => void cancel(take.job)}
                  {...(locked ? {} : { onRetry: () => void retry(take.job) })}
                  {...(onReuse ? { onEdit: () => void edit(take.job) } : {})}
                />
              </li>
            );
          })}
        </ul>
      )}
      {cost.dialog}
      {cancelling.dialog}
    </section>
  );
}
