'use client';

/**
 * «Очередь» (spec 6): what runs on our GPU now, if there is one, and the job table with its filters and bulk
 * cancel. People see their own jobs; with `ai.queue.manage` the table shows everybody's and the platform counts
 * (`ai.getQueue`) are added. Pause and resume are P2 and not shown.
 */
import { useQuery } from '@tanstack/react-query';
import { Banner } from '@/components/ui/Banner';
import { PageHeader } from '@/components/shell/StaffShell';
import { api } from '@/features/video-studio/api';
import { GpuChip } from '@/features/video-studio/GpuChip';
import { useGpuStatus, useModelViews } from '@/features/video-studio/hooks';
import { offersCloud } from '@/features/video-studio/logic';
import { NowOnGpu } from '@/features/video-studio/QueueDrawer';
import { QueueTable } from '@/features/video-studio/QueueTable';
import { useSession } from '@/lib/session/provider';
import { useScreensI18n } from './messages';

function PlatformQueue() {
  const { x } = useScreensI18n();
  const queue = useQuery({
    queryKey: ['video-studio', 'screens', 'admin-queue'],
    queryFn: ({ signal }) => api.ai.getQueue({}, { signal }),
    refetchInterval: 15_000,
  });
  if (!queue.data) return null;
  const count = (...statuses: string[]) =>
    queue.data.counts
      .filter((entry) => statuses.includes(entry.status))
      .reduce((sum, entry) => sum + entry.count, 0);
  return (
    <section
      className="grid gap-1 rounded-card border border-line-subtle bg-surface-1 p-4"
      data-testid="queue-platform"
    >
      <h2 className="type-title-sm">{x('queue.summary')}</h2>
      <p className="text-body-sm text-fg-muted">
        {x('queue.summaryValue', {
          queued: count('QUEUED'),
          running: count('SUBMITTING', 'RUNNING'),
          failed: count('FAILED_NEEDS_REVIEW', 'UNKNOWN_NEEDS_RECONCILE'),
        })}
      </p>
      {queue.data.paused && <Banner variant="warning" body={x('queue.paused')} live={false} />}
    </section>
  );
}

export function QueuePage() {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const gpu = useGpuStatus();
  // With HappyWan nobody misses a free model, so its warning is left out.
  const paidOffered = offersCloud(useModelViews('VIDEO_GENERATION').views);
  return (
    <div className="grid gap-4" data-testid="queue-page">
      <PageHeader
        title={x('title.queue')}
        body={x('queue.body')}
        actions={(!paidOffered || gpu.state === 'ready') && <GpuChip />}
      />
      <NowOnGpu />
      {can('ai.queue.manage') && <PlatformQueue />}
      <QueueTable density="comfortable" />
    </div>
  );
}
