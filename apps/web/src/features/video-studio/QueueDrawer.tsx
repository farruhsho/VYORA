'use client';

import { ListOrdered } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { JobStatus } from '@/components/ui/JobStatus';
import { Sheet } from '@/components/ui/Sheet';
import { useBackCloses } from '@/lib/utils/useBackCloses';
import { isCloudJob } from './cloud';
import { useGpuStatus } from './hooks';
import { cardStateOf, clock, etaParts } from './logic';
import { useStudioI18n } from './messages';
import { QueueTable, useQueueJobs } from './QueueTable';
import { useNow } from './TakeCard';

/**
 * «Сейчас на GPU» (spec 6): the job that runs, its context and stage, elapsed time, and the single-GPU line with the total
 * wait when the time of one take is known. Shown only while a GPU of ours answers or a job waits for it: without one, every
 * take is made by a seller, and the table below says all there is to say.
 */
export function NowOnGpu({
  etaPerTakeSec,
  projectId,
}: {
  etaPerTakeSec?: number | null;
  projectId?: string;
}) {
  const { s } = useStudioI18n();
  const active = useQueueJobs('active', projectId);
  const gpu = useGpuStatus();
  // A take of a paid seller runs on the internet, never on our GPU.
  const jobs = (active.data?.items ?? []).filter((job) => !isCloudJob(job));
  const running = jobs.find((job) => job.status === 'RUNNING' || job.status === 'SUBMITTING') ?? null;
  const now = useNow(running !== null);
  const waiting = jobs.filter((job) => job.status === 'QUEUED').length + (running ? 1 : 0);
  const total = etaParts(etaPerTakeSec ? etaPerTakeSec * waiting : null);
  const state = running ? cardStateOf(running, { now }) : null;
  if (gpu.state !== 'ready' && jobs.length === 0) return null;
  return (
    <section
      className="grid gap-2 rounded-card border border-line-subtle bg-surface-1 p-4"
      aria-label={s('queue.now')}
      data-testid="studio-now-on-gpu"
    >
      <h3 className="type-title-sm">{s('queue.now')}</h3>
      {running && state ? (
        <div className="flex flex-wrap items-center gap-2">
          <span dir="auto">{running.shotId ? running.label : s('queue.context.sandbox')}</span>
          <JobStatus state="running" label={s(state.key, state.values)} />
          {state.elapsedSec !== null && (
            <span className="tabular-nums text-caption text-fg-muted">
              {etaPerTakeSec
                ? s('job.elapsed', { elapsed: clock(state.elapsedSec), eta: clock(etaPerTakeSec) })
                : clock(state.elapsedSec)}
            </span>
          )}
        </div>
      ) : (
        <p className="text-body-sm text-fg-muted">{s('queue.nowEmpty')}</p>
      )}
      <p className="text-caption text-fg-muted">
        {total.unit === 'unknown'
          ? s('queue.singleUnknown')
          : s('queue.single', { min: total.unit === 'min' ? total.value : 1 })}
      </p>
    </section>
  );
}

/** The header button «Очередь» with the number of active jobs, opening the queue in a side sheet. */
export function QueueDrawer({
  etaPerTakeSec,
  projectId,
}: {
  etaPerTakeSec?: number | null;
  projectId?: string;
}) {
  const { s, format } = useStudioI18n();
  const [open, setOpen] = useState(false);
  useBackCloses(open, () => setOpen(false));
  const active = useQueueJobs('active', projectId);
  const count = (active.data?.items ?? []).filter(
    (job) => job.status !== 'PENDING_APPROVAL' && job.status !== 'BLOCKED_BUDGET',
  ).length;
  return (
    <>
      <Button
        size="sm"
        iconStart={ListOrdered}
        label={s('queue.open')}
        trailing={count > 0 ? <span className="tabular-nums">{format.number(count)}</span> : undefined}
        onClick={() => setOpen(true)}
        testId="studio-queue-button"
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={s('queue.title')}
        variant="side"
        testId="studio-queue-sheet"
      >
        {open && (
          <div className="grid gap-4">
            <NowOnGpu etaPerTakeSec={etaPerTakeSec ?? null} {...(projectId ? { projectId } : {})} />
            <QueueTable cards {...(projectId ? { projectId } : {})} />
          </div>
        )}
      </Sheet>
    </>
  );
}
