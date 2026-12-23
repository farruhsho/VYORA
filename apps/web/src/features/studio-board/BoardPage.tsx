'use client';

/**
 * «Съёмочная доска» (spec 4), the heart of the studio: the three steps of a series, scenes as rows of 9:16 shot cards,
 * filters as a to-do list, the storyboard strip, the shot panel (`?shot=` deep link), the script (`?script=1`) and the
 * banners for ComfyUI and a busy GPU. Until the script is approved there is one card instead, «Проверьте сценарий», and then
 * one line with the next step, «Снять шот 1.1». Nothing here starts a paid job: every start goes through the two-step rule,
 * and above $0 nothing starts. With HappyWan every take is bought in its own shot, so the buttons of the board lead there.
 */
import type { AiJobSummary, AiResult, SceneSummary, Shot } from '@platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Clapperboard, FileText, Plus, Sparkles } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { ScriptEditor } from '@/features/studio/ScriptEditor';
import { SeriesPath } from '@/features/studio/SeriesPath';
import { useActors } from '@/features/studio-actors/useActors';
import { api } from '@/features/video-studio/api';
import { GpuChip } from '@/features/video-studio/GpuChip';
import { memoryDrafts } from '@/features/video-studio/draft';
import { useGpuStatus, useModelViews } from '@/features/video-studio/hooks';
import { AUTO_SHOT_MS, isMock, offersCloud, queuePositions } from '@/features/video-studio/logic';
import { QueueDrawer } from '@/features/video-studio/QueueDrawer';
import { useQueueJobs } from '@/features/video-studio/QueueTable';
import { runTwoStep, type RunAnswer } from '@/features/video-studio/spend';
import { spendErrorText } from '@/features/video-studio/spendError';
import { useJobDetails } from '@/features/video-studio/TakesGrid';
import { useNow } from '@/features/video-studio/TakeCard';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import {
  AutoShotsDialog,
  KeepStaleDialog,
  SceneDialog,
  ScriptBoardDialog,
  ShootSceneDialog,
} from './BoardDialogs';
import {
  boardKeys,
  useEpisodeJobs,
  useEpisodes,
  useProject,
  useScene,
  useScenes,
  useScript,
  useShots,
} from './hooks';
import {
  BOARD_FILTERS,
  approvedScript,
  autoShotsPlan,
  episodeCounts,
  filmOf,
  gpuLockOwner,
  isOfOldScript,
  matchesFilter,
  needsChoice,
  newestTakeJobs,
  nextFilmShot,
  nextSceneNumber,
  nextShotNumber,
  nextShotOf,
  sceneLength,
  scriptBoardPlan,
  seconds,
  shotChipOf,
  shotLint,
  shotTitle,
  takeCountsOf,
  type BoardFilter,
} from './logic';
import { useScreensI18n } from './messages';
import { ScriptApprovalCard, useScriptApproval } from './ScriptApproval';
import { ShotCard, type ShotCardAction } from './ShotCard';
import { ShotPanel, type ShotPanelTab } from './ShotPanel';
import { StoryboardStrip } from './StoryboardStrip';
import { useUrlParam } from './useUrlParam';
import { WideOnly } from './WideOnly';

type DialogState =
  | { kind: 'addScene' }
  | { kind: 'editScene'; scene: SceneSummary }
  | { kind: 'autoShots' }
  | { kind: 'script' }
  | { kind: 'shoot'; scene: SceneSummary }
  | { kind: 'keep'; scene: SceneSummary }
  | { kind: 'deleteShot'; shot: Shot }
  | { kind: 'deleteOld' }
  | null;

/** The scenes that can be shot first; those of an older script version stand at the end. */
const byOrder = (a: SceneSummary, b: SceneSummary) =>
  Number(isOfOldScript(a)) - Number(isOfOldScript(b)) || a.sceneNumber - b.sceneNumber;

/** What a beginner does not need, behind one press. */
function More({ children }: { children: ReactNode }) {
  const { x } = useScreensI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="grid gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="hit-area flex min-h-9 items-center gap-1 rounded-control px-2 text-label-md text-fg-muted hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="board-more"
      >
        {x('board.more')}
        <ChevronDown size={16} aria-hidden className={clsx(open && 'rotate-180')} />
      </button>
      <div id={id} hidden={!open} className={clsx(open && 'grid gap-2')}>
        {children}
      </div>
    </div>
  );
}

/** The one thing to do now, above the scenes. */
function NextStep({
  label,
  actorsHref,
  ...target
}: {
  label: string;
  /** While the series has nobody who plays in it: that comes before the first shot. */
  actorsHref: string | null;
} & ({ onClick: () => void } | { href: string })) {
  const { x } = useScreensI18n();
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="board-next">
      {actorsHref && <Button variant="primary" label={x('board.next.actors')} href={actorsHref} />}
      <Button
        variant={actorsHref ? 'secondary' : 'primary'}
        iconStart={Clapperboard}
        label={label}
        {...target}
      />
    </div>
  );
}

/** The board on a phone: every shot with its state, and the way to its own page, where it is made. */
function NarrowShots({
  scenes,
  shots,
  statusOf,
}: {
  scenes: readonly SceneSummary[];
  shots: readonly Shot[];
  statusOf: (shot: Shot) => string;
}) {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const row = 'flex min-h-11 items-center gap-3 rounded-control px-2 py-1 text-body-sm';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4" data-testid="board-narrow-shots">
      {scenes.map((scene) => (
        <section key={scene.id} className="grid grid-cols-[minmax(0,1fr)] gap-1">
          <h3 className="px-2 text-label-md text-fg-muted" dir="auto">
            {[x('scene.title', { n: scene.sceneNumber }), scene.heading].filter(Boolean).join(' · ')}
          </h3>
          <ul>
            {shots
              .filter((shot) => shot.sceneId === scene.id)
              .map((shot) => {
                const words = (
                  <>
                    <span className="min-w-0 flex-1 truncate" dir="auto">
                      {shotTitle(x('panel.title', { n: `${shot.sceneNumber}.${shot.shotNumber}` }), shot)}
                    </span>
                    <span className="shrink-0 text-caption text-fg-muted">{statusOf(shot)}</span>
                  </>
                );
                return (
                  <li key={shot.id}>
                    {can('studio.generate') ? (
                      <Link href={`/studio/generate?shot=${shot.id}`} className={clsx(row, 'hover:bg-hover')}>
                        {words}
                      </Link>
                    ) : (
                      <span className={row}>{words}</span>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <p className="px-2 text-caption text-fg-muted">{x('wide.body')}</p>
    </div>
  );
}

export function BoardPage({ projectId, episodeId }: { projectId: string; episodeId: string }) {
  const { x, s, t, locale, story } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const router = useRouter();
  const project = useProject(projectId);
  const episodes = useEpisodes(projectId);
  const script = useScript(episodeId);
  const scenesQuery = useScenes(episodeId);
  const shotsQuery = useShots(episodeId);
  const jobsQuery = useEpisodeJobs(episodeId);
  const queue = useQueueJobs('active');
  const gpu = useGpuStatus();
  // With HappyWan a shot is made without our GPU, and not for free.
  const models = useModelViews('VIDEO_GENERATION', projectId);
  const paidOffered = offersCloud(models.views);
  /** Only HappyWan can make a take: it is bought in its own shot, where the button names the price. */
  const byShot = paidOffered && !models.views.some((view) => view.local && view.available && !isMock(view));
  const [chosenFilter, setFilter] = useState<BoardFilter>('all');
  // HappyWan needs no key frame, so nobody is asked for one.
  const filters = BOARD_FILTERS.filter((id) => !(byShot && id === 'noKey'));
  const filter = filters.includes(chosenFilter) ? chosenFilter : 'all';
  const { data: actors } = useActors(projectId);
  const [shotId, setShotId] = useUrlParam('shot');
  const [startTab, setStartTab] = useState<ShotPanelTab>('shoot');
  const [scriptOpen, setScriptOpen] = useUrlParam('script');
  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyShot, setBusyShot] = useState<string | null>(null);
  const [deletingOld, setDeletingOld] = useState(false);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const [draftOf] = useState(memoryDrafts);

  const scenes = useMemo(() => [...(scenesQuery.data?.items ?? [])].sort(byOrder), [scenesQuery.data]);
  const shots = useMemo(() => {
    // By the place of their scene: two scenes of different script versions can have the same number.
    const place = new Map(scenes.map((scene, index) => [scene.id, index]));
    const placeOf = (shot: Shot) => place.get(shot.sceneId) ?? scenes.length;
    return [...(shotsQuery.data?.items ?? [])].sort(
      (a, b) => placeOf(a) - placeOf(b) || a.shotNumber - b.shotNumber,
    );
  }, [shotsQuery.data, scenes]);
  const jobs: AiJobSummary[] = useMemo(() => jobsQuery.data?.items ?? [], [jobsQuery.data]);
  const takeCounts = useMemo(() => takeCountsOf(jobs), [jobs]);
  const newestJobs = useMemo(() => newestTakeJobs(jobs), [jobs]);
  const positions = useMemo(() => queuePositions(queue.data?.items ?? []), [queue.data]);
  const needThumb = shots.filter((shot) => !shot.selectedTake && newestJobs.has(shot.id));
  const thumbJobIds = needThumb.map((shot) => newestJobs.get(shot.id)!.id);
  const thumbDetails = useJobDetails(thumbJobIds);
  const newestResult = new Map<string, AiResult>();
  thumbDetails.forEach((query, index) => {
    const result = query.data?.results[0];
    if (result) newestResult.set(needThumb[index]!.id, result);
  });
  const now = useNow(shots.some((shot) => shot.activeJob?.status === 'RUNNING'));

  const openShot = shots.find((shot) => shot.id === shotId) ?? null;
  const openScene = useScene(openShot?.sceneId);
  const episode = episodes.data?.items.find((entry) => entry.id === episodeId) ?? null;
  const g1Approved = script.data ? script.data.approvedVersion !== null : true;
  const g1Gate =
    script.data?.current?.gate ?? episode?.gates.find((gate) => gate.gate === 'G1_SCRIPT') ?? null;
  /** Scenes and shots of the approved script that are not on the board yet. */
  const scriptPlan = useMemo(() => {
    const version = approvedScript(script.data);
    return version && scenesQuery.data && shotsQuery.data ? scriptBoardPlan(version, scenes, shots) : [];
  }, [script.data, scenesQuery.data, shotsQuery.data, scenes, shots]);
  const lockOwner = gpuLockOwner(queue.data?.items ?? jobs);
  const film = filmOf(scenes, shots);
  const counts = episodeCounts(film.scenes, film.shots, takeCounts);
  const oldScenes = scenes.filter(isOfOldScript);
  const oldSceneIds = new Set(oldScenes.map((scene) => scene.id));
  const approval = useScriptApproval({
    episodeId,
    script: script.data,
    cloud: paidOffered,
    waiting: models.loading,
  });
  const mayEdit = can('studio.project.edit');
  const mayGenerate = can('studio.generate');
  const sceneGate = new Map(scenes.map((scene) => [scene.id, scene.gate.state]));

  const refresh = () => void client.invalidateQueries({ queryKey: boardKeys.all });

  // ---- the next step -------------------------------------------------------------------------------

  const waits = (shot: Shot) => needsChoice(shot, takeCounts.get(shot.id));
  const numberOf = (shot: Shot) => `${shot.sceneNumber}.${shot.shotNumber}`;
  const open = (shot: Shot, tab: ShotPanelTab = 'shoot') => {
    setStartTab(tab);
    setShotId(shot.id);
  };
  /** Finished takes are chosen from before anything new is shot and paid for. */
  const stepLabel = (shot: Shot) =>
    x(waits(shot) ? 'board.next.choose' : 'board.next.shoot', { n: numberOf(shot) });
  const openStep = (shot: Shot) => open(shot, waits(shot) ? 'takes' : 'shoot');
  /** Nobody is led to pay for a shot while newer words of the script wait, or shots of it are missing. */
  const isShooting =
    mayGenerate && g1Approved && approval.need === null && !(mayEdit && scriptPlan.length > 0);
  const nextShot = isShooting ? nextFilmShot(scenes, shots) : null;
  const afterChoice =
    nextShot && nextShot.id !== openShot?.id
      ? { label: x('board.next.go', { n: numberOf(nextShot) }), onClick: () => openStep(nextShot) }
      : null;
  const actorsHref =
    mayEdit && actors?.length === 0 && nextShot && !waits(nextShot) ? `/studio/p/${projectId}/actors` : null;

  // ---- shot actions --------------------------------------------------------------------------------

  const shootTwo = async (shot: Shot) => {
    setBusyShot(shot.id);
    try {
      const result = await runTwoStep(
        async ({ estimateToken, idempotencyKey }) =>
          (await api.studio.generateShot({
            params: { shotId: shot.id },
            body: { takes: 2, ...(estimateToken ? { estimateToken } : {}) },
            idempotencyKey,
          })) as RunAnswer,
        // Above $0 nothing starts from the board (spec 1.1).
        { pending: { current: null }, confirm: async () => false },
      );
      if (result.kind === 'started') {
        toast.show({ variant: 'success', message: x('shot.started', { n: result.jobs.length }) });
      } else {
        toast.show({
          variant: 'error',
          message:
            result.kind === 'declined'
              ? x('scene.shootPaid')
              : result.estimate.blockers.map((blocker) => blocker.message).join('; ') ||
                x('shot.status.error'),
        });
      }
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: spendErrorText({ s, t }, error) });
      refresh();
    } finally {
      setBusyShot(null);
    }
  };

  /** Behind the shots that the script still has for this scene, so none of them finds its number taken. */
  const ownNumber = (sceneId: string): { shotNumber?: number } => {
    const shotNumber = nextShotNumber(sceneId, shots, scriptPlan);
    return shotNumber === null ? {} : { shotNumber };
  };

  const duplicate = async (shot: Shot) => {
    setBusyShot(shot.id);
    try {
      const copy = await api.studio.createShot({
        params: { sceneId: shot.sceneId },
        body: {
          ...ownNumber(shot.sceneId),
          durationMs: shot.durationMs,
          description: shot.description,
          cameraMovement: shot.cameraMovement,
          framing: shot.framing,
        },
      });
      if (shot.prompt) {
        await api.studio.setShotPrompt({
          params: { shotId: copy.id },
          body: {
            prompt: shot.prompt,
            negativePrompt: shot.negativePrompt,
            settings: shot.settings,
            references: shot.references.map((ref) => ({ assetId: ref.asset.id, kind: ref.kind })),
          },
        });
      }
      toast.show({
        variant: 'success',
        message: x('shot.duplicated', { n: `${copy.sceneNumber}.${copy.shotNumber}` }),
      });
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusyShot(null);
    }
  };

  const removeShot = async (shot: Shot) => {
    setBusyShot(shot.id);
    try {
      await api.studio.deleteShot({ params: { shotId: shot.id } });
      toast.show({ message: x('shot.deleted') });
      if (shotId === shot.id) setShotId(null);
      setDialog(null);
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setBusyShot(null);
    }
  };

  const removeOldScenes = async () => {
    setDeletingOld(true);
    try {
      for (const scene of oldScenes) {
        await api.studio.deleteScene({ params: { sceneId: scene.id } });
        if (openShot?.sceneId === scene.id) setShotId(null);
      }
      toast.show({ message: x('scene.oldDeleted') });
      setDialog(null);
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setDeletingOld(false);
      refresh();
    }
  };

  const addShot = async (scene: SceneSummary) => {
    try {
      await api.studio.createShot({
        params: { sceneId: scene.id },
        body: { ...ownNumber(scene.id), durationMs: AUTO_SHOT_MS },
      });
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    }
  };

  const actionsOf = (shot: Shot): ShotCardAction[] => [
    ...(mayGenerate && !byShot
      ? [
          {
            id: 'shootTwo' as const,
            label: x('shot.shootTwo'),
            onSelect: () => void shootTwo(shot),
            disabled: busyShot === shot.id || !g1Approved || oldSceneIds.has(shot.sceneId),
          },
        ]
      : []),
    ...(mayEdit
      ? [
          {
            id: 'duplicate' as const,
            label: x('shot.duplicate'),
            onSelect: () => void duplicate(shot),
            disabled: busyShot === shot.id,
          },
          {
            id: 'delete' as const,
            label: x('shot.delete'),
            onSelect: () => setDialog({ kind: 'deleteShot', shot }),
          },
        ]
      : []),
  ];

  // ---- keyboard: Enter opens (native button), arrows move between the visible cards --------------------

  const filtered = (id: BoardFilter) =>
    film.shots.filter((shot) => matchesFilter(shot, id, takeCounts.get(shot.id) ?? 0));
  const visible = filter === 'all' ? shots : filtered(filter);
  const onKeyNav = (shot: Shot) => (event: KeyboardEvent<HTMLElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const horizontal = event.key === 'ArrowRight' || event.key === 'ArrowLeft';
    const step = (forward ? 1 : -1) * (rtl && horizontal ? -1 : 1);
    const index = visible.findIndex((entry) => entry.id === shot.id);
    const target = visible[index + step];
    if (!target) return;
    event.preventDefault();
    cards.current.get(target.id)?.focus();
  };

  // ---- loading and errors ---------------------------------------------------------------------------

  const primary = [scenesQuery, shotsQuery];
  const failed = primary.find((query) => query.isError);

  const header = (
    <header className="flex flex-wrap items-center gap-3">
      <nav aria-label={x('board.series')} className="flex min-w-0 items-center gap-2">
        <Link
          href={`/studio/p/${projectId}`}
          className="truncate text-label-lg text-link hover:underline"
          dir="auto"
        >
          {project.data?.title ?? x('board.series')}
        </Link>
        <span aria-hidden className="text-fg-subtle">
          ›
        </span>
        {episodes.data && episodes.data.items.length > 1 ? (
          <span className="w-44">
            <h1 className="sr-only" dir="auto">
              {episode?.title ?? x('board.episode', { n: episode?.episodeNumber ?? '' })}
            </h1>
            <Select
              dense
              ariaLabel={x('board.episode', { n: episode?.episodeNumber ?? '' })}
              value={episodeId}
              onChange={(next) => router.push(`/studio/p/${projectId}/episodes/${next}`)}
              options={episodes.data.items.map((entry) => ({
                value: entry.id,
                label: entry.title ?? x('board.episode', { n: entry.episodeNumber }),
              }))}
            />
          </span>
        ) : (
          <h1 className="type-title-lg" dir="auto">
            {episode?.title ?? x('board.episode', { n: episode?.episodeNumber ?? '' })}
          </h1>
        )}
      </nav>
      <span className="ms-auto hidden flex-wrap items-center gap-2 min-[840px]:flex">
        <QueueDrawer />
        {(!paidOffered || gpu.state === 'ready') && <GpuChip />}
        {!paidOffered && <Badge variant="free" label={x('board.costFree')} />}
      </span>
    </header>
  );

  const banners = (
    <div className="grid gap-2">
      {!paidOffered && (gpu.state === 'down' || gpu.state === 'unconfigured') && (
        <Banner
          variant="warning"
          body={x(gpu.state === 'down' ? 'board.comfyDown' : 'board.comfyUnconfigured')}
          {...(gpu.recheck ? { action: { label: s('provider.test'), onClick: gpu.recheck } } : {})}
        />
      )}
      {lockOwner && <Banner variant="info" body={x('board.gpuBusy', { owner: lockOwner })} />}
    </div>
  );

  const chipOf = (shot: Shot) =>
    shotChipOf(shot, {
      position: shot.activeJob ? (positions.get(shot.activeJob.id) ?? null) : null,
      takeCount: takeCounts.get(shot.id) ?? 0,
      sceneGate: sceneGate.get(shot.sceneId) ?? null,
      now,
    });

  const sceneRow = (scene: SceneSummary) => {
    const all = shots.filter((shot) => shot.sceneId === scene.id);
    const shown = visible.filter((shot) => shot.sceneId === scene.id);
    if (filter !== 'all' && shown.length === 0) return null;
    const length = sceneLength(scene, all);
    const stale = scene.status === 'STALE';
    const old = oldSceneIds.has(scene.id);
    // The first of these buttons stands above the scenes already.
    const step = nextShotOf(all);
    const again = all.find((shot) => shot.status === 'STALE') ?? step ?? all[0];
    return (
      <section
        key={scene.id}
        className="grid gap-2 rounded-card border border-line-subtle bg-surface-1 p-3"
        aria-labelledby={`scene-${scene.id}`}
        data-testid="board-scene-row"
      >
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id={`scene-${scene.id}`} className="type-title-sm">
            {x('scene.title', { n: scene.sceneNumber })}
          </h3>
          <span className={length.warning ? 'text-caption text-warning' : 'text-caption text-fg-muted'}>
            {x('scene.duration', {
              sec: seconds(length.totalMs, locale.code),
              target: seconds(length.targetMs, locale.code),
            })}
            {length.warning &&
              ` · ${
                scene.durationTargetMs
                  ? x(length.warning === 'short' ? 'scene.durationShortPlan' : 'scene.durationLongPlan')
                  : x(length.warning === 'short' ? 'scene.durationShort' : 'scene.durationLong')
              }`}
          </span>
          {all.some(waits) && <span className="text-caption text-danger">⚠ {x('scene.noTake')}</span>}
          {scene.heading && (
            <span className="truncate text-caption text-fg-muted" dir="auto">
              {scene.heading}
            </span>
          )}
          <span className="ms-auto flex gap-2">
            {mayEdit && (
              <Button
                size="sm"
                variant="ghost"
                label={x('scene.edit')}
                onClick={() => setDialog({ kind: 'editScene', scene })}
              />
            )}
            {mayGenerate && !byShot && all.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                label={x('scene.shoot')}
                disabled={!g1Approved || old}
                onClick={() => setDialog({ kind: 'shoot', scene })}
              />
            )}
            {isShooting && byShot && step && !old && !stale && step.id !== nextShot?.id && (
              <Button size="sm" variant="secondary" label={stepLabel(step)} onClick={() => openStep(step)} />
            )}
          </span>
        </header>
        {stale && (
          <Banner
            variant="warning"
            title={x('scene.staleTitle')}
            body={
              <>
                {x('scene.staleBody')}
                {scene.staleReasons.length > 0 && (
                  <span className="block text-caption">{scene.staleReasons.map(story).join(' · ')}</span>
                )}
              </>
            }
            live={false}
          />
        )}
        {stale && mayEdit && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              label={x('scene.keep')}
              onClick={() => setDialog({ kind: 'keep', scene })}
            />
            {mayGenerate && !old && (!byShot || again) && (
              <Button
                size="sm"
                variant="secondary"
                label={byShot && again ? x('scene.reshootShot', { n: numberOf(again) }) : x('scene.reshoot')}
                onClick={() => (byShot && again ? open(again) : setDialog({ kind: 'shoot', scene }))}
              />
            )}
          </div>
        )}
        <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
          {shown.map((shot) => (
            <ShotCard
              key={shot.id}
              shot={shot}
              chip={chipOf(shot)}
              newestTake={newestResult.get(shot.id) ?? null}
              lintCount={byShot ? 0 : shotLint(shot).length}
              waits={waits(shot)}
              active={shot.id === shotId}
              isTest={Boolean(shot.activeJob?.isTest)}
              actions={actionsOf(shot)}
              onOpen={() => open(shot)}
              onKeyNav={onKeyNav(shot)}
              cardRef={(node) => {
                if (node) cards.current.set(shot.id, node);
                else cards.current.delete(shot.id);
              }}
            />
          ))}
          {mayEdit && !old && filter === 'all' && (
            <button
              type="button"
              className="grid aspect-[9/16] w-[8.75rem] shrink-0 place-items-center rounded-card border-2 border-dashed border-line text-label-lg text-fg-muted hover:bg-hover"
              onClick={() => void addShot(scene)}
            >
              {x('scene.addShot')}
            </button>
          )}
        </div>
      </section>
    );
  };

  const loading = scenesQuery.isPending || shotsQuery.isPending;
  const isWorking = expanded && openShot !== null;
  /** One card instead of an empty board; a board with scenes stays under it. */
  const hasBoard = approval.need === null || scenes.length > 0 || isWorking;

  const tools = (
    <div className="grid gap-2">
      {mayEdit && scriptPlan.length > 0 && approval.need === null && (
        <Button
          size="sm"
          variant="primary"
          iconStart={FileText}
          label={x('board.fromScript')}
          onClick={() => setDialog({ kind: 'script' })}
          testId="board-from-script"
        />
      )}
      <More>
        {mayEdit && (
          <>
            <Button
              size="sm"
              variant="secondary"
              iconStart={Plus}
              label={x('board.addScene')}
              disabled={!g1Approved}
              onClick={() => setDialog({ kind: 'addScene' })}
              testId="board-add-scene"
            />
            <Button
              size="sm"
              variant="secondary"
              iconStart={Sparkles}
              label={x('board.autoShots')}
              disabled={autoShotsPlan(scenes).length === 0}
              onClick={() => setDialog({ kind: 'autoShots' })}
              testId="board-auto-shots-button"
            />
          </>
        )}
        <dl
          aria-label={x('board.stepper')}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-2 text-caption"
          data-testid="board-counts"
        >
          {[
            [x('board.step.scenes'), String(counts.scenes)],
            ...(['keys', 'takes', 'selected'] as const)
              .filter((id) => !(byShot && id === 'keys'))
              .map((id) => [
                x(`board.step.${id}`),
                x('board.step.count', { done: counts[id], total: counts.shots }),
              ]),
          ].map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-fg-muted">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </Fragment>
          ))}
        </dl>
      </More>
    </div>
  );

  let board: ReactNode;
  if (isWorking) {
    board = (
      <ShotPanel
        key={openShot.id}
        draft={draftOf(openShot.id)}
        shot={openShot}
        scene={openScene.data ?? null}
        projectId={projectId}
        episodeId={episodeId}
        g1={g1Gate}
        expanded
        next={afterChoice}
        onExpand={setExpanded}
        onClose={() => {
          setExpanded(false);
          setShotId(null);
        }}
      />
    );
  } else if (failed) {
    board = (
      <ErrorState error={failed.error} onRetry={() => primary.forEach((query) => void query.refetch())} />
    );
  } else if (loading) {
    board = (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="title" />
        <div className="flex gap-3">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} shape="poster" className="w-[8.75rem]" />
          ))}
        </div>
      </LoadingRegion>
    );
  } else if (scenes.length === 0) {
    board = (
      <EmptyState
        variant="first-use"
        level={2}
        title={x('board.emptyTitle')}
        body={x(scriptPlan.length > 0 ? 'board.emptyFromScript' : 'board.emptyBody')}
        {...(mayEdit && g1Approved
          ? {
              action:
                scriptPlan.length > 0
                  ? { label: x('board.fromScript'), onClick: () => setDialog({ kind: 'script' }) }
                  : { label: x('board.emptyAction'), onClick: () => setDialog({ kind: 'addScene' }) },
            }
          : {})}
      />
    );
  } else {
    board = (
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[16.25rem_minmax(0,1fr)]">
        <aside className="grid content-start gap-3">
          <div role="group" aria-label={x('board.filters')} className="flex flex-wrap gap-1.5 md:grid">
            {filters.map((id) => (
              <Chip
                key={id}
                label={x(`board.filter.${id}`)}
                count={filtered(id).length}
                selected={filter === id}
                onClick={() => setFilter(id)}
              />
            ))}
          </div>
          {tools}
        </aside>
        <div className="grid min-w-0 content-start gap-3" aria-label={x('board.scenes')} role="region">
          {nextShot && (
            <NextStep
              label={stepLabel(nextShot)}
              onClick={() => openStep(nextShot)}
              actorsHref={actorsHref}
            />
          )}
          {scenes.filter((scene) => !oldSceneIds.has(scene.id)).map(sceneRow)}
          {oldScenes.length > 0 && filter === 'all' && (
            <Banner
              variant="info"
              title={x('scene.oldTitle')}
              body={x('scene.oldBody')}
              live={false}
              {...(mayEdit
                ? { action: { label: x('scene.oldDelete'), onClick: () => setDialog({ kind: 'deleteOld' }) } }
                : {})}
            />
          )}
          {oldScenes.map(sceneRow)}
          {filter !== 'all' && visible.length === 0 && (
            <p className="text-body-sm text-fg-muted">{x('board.filterEmpty')}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="board-page">
        {header}
        {/* An opened shot needs the height for its picture. */}
        {!isWorking && (
          <>
            <SeriesPath projectId={projectId} episode={episode} current="shoot" />
            <ScriptApprovalCard approval={approval} scenes={scenes} onOpenScript={() => setScriptOpen('1')} />
          </>
        )}
        {hasBoard && (
          <WideOnly
            narrow={
              film.scenes.length > 0 && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                  {nextShot && (
                    <NextStep
                      label={stepLabel(nextShot)}
                      href={`/studio/generate?shot=${nextShot.id}${waits(nextShot) ? '&show=takes' : ''}`}
                      actorsHref={actorsHref}
                    />
                  )}
                  <NarrowShots
                    scenes={film.scenes}
                    shots={film.shots}
                    statusOf={(shot) => {
                      const chip = chipOf(shot);
                      return x(chip.key, chip.values);
                    }}
                  />
                </div>
              )
            }
          >
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              {banners}
              {board}
              {!expanded && scenes.length > 0 && !loading && !failed && (
                <StoryboardStrip
                  scenes={film.scenes}
                  shots={film.shots}
                  takeCounts={takeCounts}
                  primary={nextShot === null}
                  onOpenShot={(id) => {
                    setStartTab('shoot');
                    setShotId(id);
                  }}
                />
              )}
            </div>
          </WideOnly>
        )}
      </div>

      {openShot && !expanded && (
        <ShotPanel
          key={openShot.id}
          draft={draftOf(openShot.id)}
          shot={openShot}
          scene={openScene.data ?? null}
          projectId={projectId}
          episodeId={episodeId}
          g1={g1Gate}
          expanded={false}
          start={startTab}
          next={afterChoice}
          onExpand={(next) => {
            setStartTab('shoot');
            setExpanded(next);
          }}
          onClose={() => setShotId(null)}
        />
      )}

      {dialog?.kind === 'addScene' && (
        <SceneDialog
          episodeId={episodeId}
          nextNumber={nextSceneNumber(scenes, scriptPlan)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'editScene' && (
        <SceneDialog
          episodeId={episodeId}
          scene={dialog.scene}
          nextNumber={dialog.scene.sceneNumber}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'script' && (
        <ScriptBoardDialog
          episodeId={episodeId}
          plan={scriptPlan}
          cloud={paidOffered}
          onClose={() => setDialog(null)}
        />
      )}
      {scriptOpen && episode && !approval.busy && (
        <ScriptEditor episode={episode} onClose={() => setScriptOpen(null)} />
      )}
      {dialog?.kind === 'autoShots' && <AutoShotsDialog scenes={scenes} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'shoot' && (
        <ShootSceneDialog
          scene={dialog.scene}
          shots={shots.filter((shot) => shot.sceneId === dialog.scene.id)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'keep' && <KeepStaleDialog scene={dialog.scene} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog?.kind === 'deleteShot'}
        onClose={() => setDialog(null)}
        onConfirm={() => dialog?.kind === 'deleteShot' && void removeShot(dialog.shot)}
        title={
          dialog?.kind === 'deleteShot'
            ? x('shot.deleteTitle', { n: `${dialog.shot.sceneNumber}.${dialog.shot.shotNumber}` })
            : ''
        }
        body={x('shot.deleteBody')}
        confirmLabel={x('shot.delete')}
        danger
        loading={dialog?.kind === 'deleteShot' && busyShot === dialog.shot.id}
      />
      <ConfirmDialog
        open={dialog?.kind === 'deleteOld'}
        onClose={() => setDialog(null)}
        onConfirm={() => void removeOldScenes()}
        title={x('scene.oldDeleteTitle', { n: oldScenes.length })}
        body={x('scene.oldDeleteBody')}
        confirmLabel={x('scene.oldDelete')}
        danger
        loading={deletingOld}
      />
    </>
  );
}
