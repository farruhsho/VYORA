'use client';

/**
 * «Генератор» at /studio/generate (spec 5): the three panes of the expanded shot panel. Without `?shot=` it works in the
 * person's sandbox («Песочница — {name}», never publishable, created on first use); with `?shot=` the composer is filled
 * from that shot and Generate calls `studio.generateShot`, exactly like the board. Unlike the board it also works on a phone.
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { sessionDraft } from '@/features/video-studio/draft';
import { GpuChip } from '@/features/video-studio/GpuChip';
import { QueueDrawer } from '@/features/video-studio/QueueDrawer';
import { useSession } from '@/lib/session/provider';
import { useEpisodes, useProject, useSandboxProject, useScene, useShot } from './hooks';
import { useScreensI18n } from './messages';
import { ShotWorkspace, type WorkspaceContext } from './ShotWorkspace';

function Loading({ label }: { label: string }) {
  return (
    <LoadingRegion className="grid gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton shape="title" />
      <Skeleton shape="stat" />
    </LoadingRegion>
  );
}

function TopStrip({ context }: { context: React.ReactNode }) {
  const { x } = useScreensI18n();
  return (
    <header className="flex flex-wrap items-center gap-3">
      <h1 className="sr-only">{x('title.generate')}</h1>
      <div className="flex min-w-0 items-center gap-2" aria-label={x('generate.context')} role="group">
        {context}
      </div>
      <span className="ms-auto flex flex-wrap items-center gap-2">
        <GpuChip />
        <QueueDrawer />
      </span>
    </header>
  );
}

function SandboxGenerator() {
  const { x } = useScreensI18n();
  const { me } = useSession();
  const sandbox = useSandboxProject();
  const [userId, projectId] = [me?.id, sandbox.data?.id];
  // Nothing of the sandbox is saved on the server before a take starts, so a reload would lose it.
  const draft = useMemo(
    () => (userId && projectId ? sessionDraft(userId, projectId) : undefined),
    [userId, projectId],
  );
  const label = (
    <span className="type-title-lg" data-testid="generate-context">
      {x('generate.sandboxOf', { name: me?.displayName ?? '' })}
    </span>
  );
  let body: React.ReactNode;
  if (sandbox.isError) body = <ErrorState error={sandbox.error} onRetry={() => void sandbox.refetch()} />;
  else if (sandbox.isPending) body = <Loading label={x('generate.preparing')} />;
  else if (sandbox.data === null)
    body = (
      <EmptyState
        variant="permission"
        level={2}
        title={x('generate.sandbox')}
        body={x('generate.noCreate')}
      />
    );
  else
    body = (
      <>
        <p className="text-caption text-fg-muted">{x('generate.sandboxNote')}</p>
        <ShotWorkspace
          page
          context={{ kind: 'sandbox', projectId: sandbox.data.id }}
          {...(draft ? { draft } : {})}
        />
      </>
    );
  return (
    <>
      <TopStrip context={label} />
      {body}
    </>
  );
}

function ShotGenerator({ shotId }: { shotId: string }) {
  const { x } = useScreensI18n();
  const shot = useShot(shotId);
  const scene = useScene(shot.data?.sceneId);
  const project = useProject(scene.data?.projectId ?? '');
  const episodes = useEpisodes(scene.data?.projectId ?? '', Boolean(scene.data));
  const episodeNumber =
    episodes.data?.items.find((entry) => entry.id === scene.data?.episodeId)?.episodeNumber ?? null;
  const failed = shot.error ?? scene.error;
  const ready = shot.data && scene.data;
  const label = ready ? (
    <>
      <Link
        href={`/studio/p/${scene.data!.projectId}/episodes/${scene.data!.episodeId}?shot=${shotId}`}
        className="truncate type-title-lg text-link hover:underline"
        data-testid="generate-context"
        dir="auto"
      >
        {x('generate.contextShot', {
          series: project.data?.title ?? x('board.series'),
          episode: episodeNumber ?? '…',
          shot: `${shot.data!.sceneNumber}.${shot.data!.shotNumber}`,
        })}
      </Link>
      <Link href="/studio/generate" className="text-label-md text-link hover:underline">
        {x('generate.toSandbox')}
      </Link>
    </>
  ) : (
    <Badge label={x('panel.loading')} />
  );
  let body: React.ReactNode;
  if (failed) body = <ErrorState error={failed} onRetry={() => void shot.refetch()} />;
  else if (!ready) body = <Loading label={x('panel.loading')} />;
  else {
    const context: WorkspaceContext = {
      kind: 'shot',
      projectId: scene.data!.projectId,
      episodeId: scene.data!.episodeId,
      shot: shot.data!,
      cast: scene.data!.characters,
    };
    body = <ShotWorkspace page context={context} />;
  }
  return (
    <>
      <TopStrip context={label} />
      {body}
    </>
  );
}

export function GeneratePage() {
  const shotId = useSearchParams().get('shot');
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="generate-page">
      {shotId ? <ShotGenerator key={shotId} shotId={shotId} /> : <SandboxGenerator />}
    </div>
  );
}
