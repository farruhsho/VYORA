'use client';

/**
 * «Снять клип» at /studio/generate (docs/design/SIMPLE_UI.md, «Clip»): the three panes of the expanded shot panel. Without
 * `?shot=` the clip belongs to nothing: it goes to the person's sandbox project, which is made on first use and is never
 * published. With `?shot=` the form is filled from that shot and starts `studio.generateShot`, exactly like the board. Unlike
 * the board it also works on a phone.
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { lazy, Suspense, useMemo, useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { HelpTip } from '@/components/ui/HelpTip';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { savedDraft } from '@/features/video-studio/draft';
import { QueueDrawer } from '@/features/video-studio/QueueDrawer';
import { rememberQuality } from '@/features/video-studio/remembered';
import type { StageNext } from '@/features/video-studio/Stage';
import { useSession } from '@/lib/session/provider';
import { VIEWER_QUALITY, nextSmallShot } from './film';
import {
  useEpisodes,
  useFilmCounts,
  useProject,
  useSandboxProject,
  useScene,
  useScenes,
  useScript,
  useShot,
  useShots,
} from './hooks';
import { approvedScript, boardStep, filmOf, needsChoice, nextFilmShot, scriptBoardPlan } from './logic';
import { useScreensI18n } from './messages';
import { lockOf } from './ScriptApproval';
import { LockBanner } from './ShotPanel';
import { ShotWorkspace, type WorkspaceContext, type WorkspacePane } from './ShotWorkspace';
import { useFilmJob } from './useFilm';

/** Most clips are no script, so the reader of Word files comes with the press. */
const SeriesFromScript = lazy(async () => ({
  default: (await import('@/features/studio/SeriesFromScript')).SeriesFromScript,
}));

function Loading({ label }: { label: string }) {
  return (
    <LoadingRegion className="grid gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton shape="title" />
      <Skeleton shape="stat" />
    </LoadingRegion>
  );
}

/** The title, «Снять клип» or the shot that is open, with what it is for, and the takes that are being made. */
function TopStrip({ title, help, children }: { title?: string; help?: string; children?: React.ReactNode }) {
  const { s } = useScreensI18n();
  return (
    <header className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="type-title-lg" data-testid="generate-title">
          {title ?? s('clip.title')}
        </h1>
        {help && <HelpTip about={s('clip.title')}>{help}</HelpTip>}
        {children}
      </div>
      <QueueDrawer />
    </header>
  );
}

function SandboxGenerator({ start }: { start: WorkspacePane }) {
  const { s } = useScreensI18n();
  const { me, can } = useSession();
  const sandbox = useSandboxProject();
  const [script, setScript] = useState<string | null>(null);
  const mayMakeSeries = can('studio.project.create') && can('studio.project.edit');
  const [userId, projectId] = [me?.id, sandbox.data?.id];
  // Nothing of the sandbox is saved on the server before a take starts, so a closed page would lose it.
  const draft = useMemo(
    () => (userId && projectId ? savedDraft(userId, projectId) : undefined),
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
        start={start}
        {...(draft ? { draft } : {})}
        {...(mayMakeSeries ? { onScript: setScript } : {})}
      />
    );
  return (
    <>
      <TopStrip help={s('clip.help')} />
      {body}
      {script !== null && (
        <Suspense fallback={null}>
          <SeriesFromScript text={script} onClose={() => setScript(null)} />
        </Suspense>
      )}
    </>
  );
}

/** Where a phone goes on once the take of this shot is chosen: the next shot, then the film, both by the rule of the board. */
function useAfterChoice(shotId: string, projectId: string, episodeId: string): StageNext {
  const { x } = useScreensI18n();
  const { can, me } = useSession();
  const board = `/studio/p/${projectId}/episodes/${episodeId}`;
  const script = useScript(episodeId, Boolean(episodeId)).data;
  const scenes = useScenes(episodeId).data?.items;
  const shots = useShots(episodeId).data?.items;
  const { counts } = useFilmCounts(episodeId);
  const { data: job } = useFilmJob(episodeId, Boolean(episodeId));
  const back = { label: x('board.next.board'), href: board };
  if (!script || !scenes || !shots || !counts) return back;
  const film = filmOf(scenes, shots);
  const approved = approvedScript(script);
  const step = boardStep({
    isScriptWaiting: lockOf(script) !== null,
    plan: approved ? scriptBoardPlan(approved, scenes, shots) : [],
    film,
    counts,
    mayEdit: can('studio.project.edit'),
    mayGenerate: can('studio.generate'),
  });
  if (step?.kind === 'script' || step?.kind === 'create') return back;
  // The list can still have this shot as it was before the choice.
  const others = film.shots.filter(({ id }) => id !== shotId);
  const next = nextFilmShot(film.scenes, others);
  if (next)
    return {
      label: x('board.next.go', { n: `${next.sceneNumber}.${next.shotNumber}` }),
      href: `/studio/generate?shot=${next.id}${needsChoice(next) ? '&show=takes' : ''}`,
    };
  if (step?.kind !== 'film') return back;
  const small = can('studio.generate')
    ? nextSmallShot(
        job,
        film.shots,
        film.shots.find(({ id }) => id === shotId),
      )
    : null;
  return small
    ? {
        label: x('board.next.go', { n: `${small.sceneNumber}.${small.shotNumber}` }),
        href: `/studio/generate?shot=${small.id}`,
        onClick: () => rememberQuality(me?.id, projectId, VIEWER_QUALITY),
      }
    : { label: x('film.go'), href: board };
}

function ShotGenerator({ shotId, start }: { shotId: string; start: WorkspacePane }) {
  const { s, x } = useScreensI18n();
  const { can } = useSession();
  const shot = useShot(shotId);
  const scene = useScene(shot.data?.sceneId);
  const [projectId, episodeId] = [scene.data?.projectId ?? '', scene.data?.episodeId ?? ''];
  const board = `/studio/p/${projectId}/episodes/${episodeId}`;
  const project = useProject(projectId);
  const episodes = useEpisodes(projectId, Boolean(scene.data));
  const episodeNumber = episodes.data?.items.find((entry) => entry.id === episodeId)?.episodeNumber ?? null;
  const next = useAfterChoice(shotId, projectId, episodeId);
  const script = useScript(episodeId, Boolean(episodeId));
  const lock = lockOf(script.data);
  // A shot from the memory of the page may be older than the last save: the form waits for the answer of the server.
  // It waits for the script too: nobody pays for words that were changed meanwhile.
  const broken = shot.isError ? shot : [scene, script].find((query) => query.isLoadingError);
  const ready = shot.data && shot.isFetchedAfterMount && scene.data && script.data;
  let wayOut: StageNext = { label: x('board.next.board'), href: board };
  if (lock?.way === 'check') wayOut = { label: x('script.toCheck'), href: board };
  else if (can('studio.project.edit')) wayOut = { label: x('approval.open'), href: `${board}?script=1` };
  let body: React.ReactNode;
  if (broken) body = <ErrorState error={broken.error} onRetry={() => void broken.refetch()} />;
  else if (!ready) body = <Loading label={x('panel.loading')} />;
  else {
    const context: WorkspaceContext = {
      kind: 'shot',
      projectId: scene.data!.projectId,
      episodeId: scene.data!.episodeId,
      shot: shot.data!,
      cast: scene.data!.characters,
    };
    body = (
      <>
        {lock && <LockBanner lock={{ title: x(lock.title), action: wayOut }} />}
        <ShotWorkspace page context={context} start={start} next={next} locked={lock !== null} />
      </>
    );
  }
  return (
    <>
      <TopStrip
        {...(ready
          ? { title: x('panel.title', { n: `${shot.data!.sceneNumber}.${shot.data!.shotNumber}` }) }
          : {})}
      >
        {ready && (
          // A long name of the series is cut, never the episode behind it.
          <Link
            href={board}
            className="flex min-w-0 max-w-full gap-1 text-label-md text-link hover:underline"
            data-testid="generate-context"
          >
            <span className="min-w-0 truncate" dir="auto">
              {project.data?.title ?? x('board.series')}
            </span>
            <span className="shrink-0">
              {x('generate.contextEpisode', { episode: episodeNumber ?? '…' })}
            </span>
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

/** `?show=`: what a phone shows first instead of the form. */
const START_OF: Readonly<Record<string, WorkspacePane>> = { takes: 'stage', list: 'takes' };

export function GeneratePage() {
  const params = useSearchParams();
  const shotId = params.get('shot');
  // The board of a phone leads here also to choose a take, and the home page to the last clip.
  const start = START_OF[params.get('show') ?? ''] ?? 'composer';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="generate-page">
      {shotId ? (
        <ShotGenerator key={shotId} shotId={shotId} start={start} />
      ) : (
        <SandboxGenerator start={start} />
      )}
    </div>
  );
}
