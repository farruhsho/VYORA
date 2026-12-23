'use client';

/**
 * «Снять клип» at /studio/generate (docs/design/SIMPLE_UI.md, «Clip»): the three panes of the expanded shot panel. Without
 * `?shot=` the clip belongs to nothing: it goes to the person's sandbox project, which is made on first use and is never
 * published. With `?shot=` the form is filled from that shot and starts `studio.generateShot`, exactly like the board. Unlike
 * the board it also works on a phone.
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { HelpTip } from '@/components/ui/HelpTip';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { sessionDraft } from '@/features/video-studio/draft';
import { QueueDrawer } from '@/features/video-studio/QueueDrawer';
import type { StageNext } from '@/features/video-studio/Stage';
import { useSession } from '@/lib/session/provider';
import {
  useEpisodes,
  useProject,
  useSandboxProject,
  useScene,
  useScenes,
  useScript,
  useShot,
  useShots,
} from './hooks';
import { needsChoice, nextFilmShot } from './logic';
import { useScreensI18n } from './messages';
import { approvalNeed } from './ScriptApproval';
import { ShotWorkspace, type WorkspaceContext, type WorkspacePane } from './ShotWorkspace';

function Loading({ label }: { label: string }) {
  return (
    <LoadingRegion className="grid gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton shape="title" />
      <Skeleton shape="stat" />
    </LoadingRegion>
  );
}

/** The title with what the clip is for, and the takes that are being made. */
function TopStrip({ help, children }: { help?: string; children?: React.ReactNode }) {
  const { s } = useScreensI18n();
  return (
    <header className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="type-title-lg" data-testid="generate-title">
          {s('clip.title')}
        </h1>
        {help && <HelpTip about={s('clip.title')}>{help}</HelpTip>}
        {children}
      </div>
      <QueueDrawer />
    </header>
  );
}

function SandboxGenerator() {
  const { s } = useScreensI18n();
  const { me } = useSession();
  const sandbox = useSandboxProject();
  const [userId, projectId] = [me?.id, sandbox.data?.id];
  // Nothing of the sandbox is saved on the server before a take starts, so a reload would lose it.
  const draft = useMemo(
    () => (userId && projectId ? sessionDraft(userId, projectId) : undefined),
    [userId, projectId],
  );
  let body: React.ReactNode;
  if (sandbox.isError) body = <ErrorState error={sandbox.error} onRetry={() => void sandbox.refetch()} />;
  else if (sandbox.isPending) body = <Loading label={s('clip.preparing')} />;
  else if (sandbox.data === null)
    body = (
      <EmptyState variant="permission" level={2} title={s('clip.noCreateTitle')} body={s('clip.noCreate')} />
    );
  else
    body = (
      <ShotWorkspace
        page
        context={{ kind: 'sandbox', projectId: sandbox.data.id }}
        {...(draft ? { draft } : {})}
      />
    );
  return (
    <>
      <TopStrip help={s('clip.help')} />
      {body}
    </>
  );
}

/** Where a phone goes on once the take of this shot is chosen: the next shot, or the board when there is none. */
function useAfterChoice(shotId: string, board: string, episodeId: string): StageNext {
  const { x } = useScreensI18n();
  const script = useScript(episodeId, Boolean(episodeId)).data;
  const scenes = useScenes(episodeId).data?.items;
  const shots = useShots(episodeId).data?.items;
  const next =
    script && scenes && shots && approvalNeed(script) === null
      ? // The list can still have this shot as it was before the choice.
        nextFilmShot(
          scenes,
          shots.filter(({ id }) => id !== shotId),
        )
      : null;
  return next
    ? {
        label: x('board.next.go', { n: `${next.sceneNumber}.${next.shotNumber}` }),
        href: `/studio/generate?shot=${next.id}${needsChoice(next) ? '&show=takes' : ''}`,
      }
    : { label: x('board.next.board'), href: board };
}

function ShotGenerator({ shotId, start }: { shotId: string; start: WorkspacePane }) {
  const { s, x } = useScreensI18n();
  const shot = useShot(shotId);
  const scene = useScene(shot.data?.sceneId);
  const project = useProject(scene.data?.projectId ?? '');
  const episodes = useEpisodes(scene.data?.projectId ?? '', Boolean(scene.data));
  const episodeNumber =
    episodes.data?.items.find((entry) => entry.id === scene.data?.episodeId)?.episodeNumber ?? null;
  const board = scene.data ? `/studio/p/${scene.data.projectId}/episodes/${scene.data.episodeId}` : '';
  const next = useAfterChoice(shotId, board, scene.data?.episodeId ?? '');
  const failed = shot.error ?? scene.error;
  // A shot from the memory of the page may be older than the last save: the form waits for the answer of the server.
  const ready = shot.data && shot.isFetchedAfterMount && scene.data;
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
    body = <ShotWorkspace page context={context} start={start} next={next} />;
  }
  return (
    <>
      <TopStrip>
        {ready && (
          <Link
            href={board}
            className="truncate text-label-md text-link hover:underline"
            data-testid="generate-context"
            dir="auto"
          >
            {x('generate.contextShot', {
              series: project.data?.title ?? x('board.series'),
              episode: episodeNumber ?? '…',
              shot: `${shot.data!.sceneNumber}.${shot.data!.shotNumber}`,
            })}
          </Link>
        )}
        <Link href="/studio/generate" className="text-label-md text-link hover:underline">
          {s('clip.single')}
        </Link>
      </TopStrip>
      {body}
    </>
  );
}

export function GeneratePage() {
  const params = useSearchParams();
  const shotId = params.get('shot');
  // The board of a phone leads here also to choose a take.
  const start = params.get('show') === 'takes' ? 'stage' : 'composer';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="generate-page">
      {shotId ? <ShotGenerator key={shotId} shotId={shotId} start={start} /> : <SandboxGenerator />}
    </div>
  );
}
