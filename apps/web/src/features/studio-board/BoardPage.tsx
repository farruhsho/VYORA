'use client';

/**
 * «Съёмочная доска» (spec 4), the heart of the studio: the three steps of a series, scenes as rows of 9:16 shot cards,
 * filters as a to-do list, the storyboard strip, the shot panel (`?shot=` deep link), the script (`?script=1`) and the
 * banners for ComfyUI and a busy GPU. One yellow button at a time says what comes next (`boardStep`): the card «Проверьте
 * сценарий», «Создать шоты из сценария» while scenes or shots of it are missing, «Снять шот 1.1», and at the end the film.
 * As long as nobody knows whether the script waits, there is no board: nobody is led to pay for words that were changed.
 * Nothing here starts a paid job: every start goes through the two-step rule, and above $0 nothing starts. With HappyWan
 * every take is bought in its own shot, so the buttons of the board lead there.
 */
import type { AiJobSummary, AiResult, SceneSummary, Shot } from '@platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Clapperboard, FileText, Plus, Sparkles, Undo2, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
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
import { ShootLink } from '@/features/studio-shoot/ShootLink';
import { useActors } from '@/features/studio-actors/useActors';
import { api } from '@/features/video-studio/api';
import { GpuChip } from '@/features/video-studio/GpuChip';
import { roundPrice } from '@/features/video-studio/Composer';
import { memoryDrafts, raiseQuality } from '@/features/video-studio/draft';
import { useGpuStatus, useModelViews } from '@/features/video-studio/hooks';
import { AUTO_SHOT_MS, isMock, offersCloud, queuePositions } from '@/features/video-studio/logic';
import { QueueDrawer } from '@/features/video-studio/QueueDrawer';
import { useQueueJobs } from '@/features/video-studio/QueueTable';
import { readReject, useRejectVersion } from '@/features/video-studio/rejects';
import { lastModelOf, rememberQuality } from '@/features/video-studio/remembered';
import type { StageNext } from '@/features/video-studio/Stage';
import { runTwoStep, type RunAnswer } from '@/features/video-studio/spend';
import { spendErrorText } from '@/features/video-studio/spendError';
import { useJobDetails } from '@/features/video-studio/TakesGrid';
import { useNow } from '@/features/video-studio/TakeCard';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { AutoShotsDialog, KeepStaleDialog, SceneDialog, ShootSceneDialog } from './BoardDialogs';
import { VIEWER_QUALITY, nextSmallShot, smallShotsOf, viewerPriceOf } from './film';
import { FilmCard, FilmDialogs } from './FilmCard';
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
  boardStep,
  episodeCounts,
  filmOf,
  gpuLockOwner,
  hasTake,
  isOfOldScript,
  isShotOfScript,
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
  shotCountOf,
  shotLint,
  shotTitle,
  takeCountsOf,
  withRemoved,
  type BoardFilter,
  type ScriptBoardStep,
} from './logic';
import { useScreensI18n } from './messages';
import { ScriptApprovalCard, lockOf, useScriptApproval } from './ScriptApproval';
import { ShotCard, type ShotCardAction } from './ShotCard';
import { ShotPanel, type ShotPanelTab } from './ShotPanel';
import { StoryboardStrip } from './StoryboardStrip';
import { useFilm } from './useFilm';
import { useUrlParam } from './useUrlParam';
import { WideOnly } from './WideOnly';

type DialogState =
  | { kind: 'addScene' }
  | { kind: 'editScene'; scene: SceneSummary }
  | { kind: 'autoShots' }
  | { kind: 'shoot'; scene: SceneSummary }
  | { kind: 'keep'; scene: SceneSummary }
  | { kind: 'deleteShot'; shot: Shot }
  | { kind: 'deleteOld' }
  | null;

/** The scenes that can be shot first; those of an older script version stand at the end. */
const byOrder = (a: SceneSummary, b: SceneSummary) =>
  Number(isOfOldScript(a)) - Number(isOfOldScript(b)) || a.sceneNumber - b.sceneNumber;

/** The first button of the next step. The board stands in the page twice, and only one of the two can be seen. */
function focusNextStep(page: HTMLElement) {
  const steps = [...page.querySelectorAll<HTMLElement>('[data-next-step]')];
  const buttons = steps.flatMap((step) => [...step.querySelectorAll<HTMLElement>('a, button:enabled')]);
  buttons.find((button) => button.checkVisibility?.() ?? true)?.focus({ preventScroll: true });
}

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
  icon = Clapperboard,
  hint,
  isWaiting = false,
  actorsHref = null,
  ...target
}: {
  label: string;
  icon?: LucideIcon;
  /** What the press costs, beside it. */
  hint?: string;
  /** Something that the press needs is still loading. */
  isWaiting?: boolean;
  /** While the series has nobody who plays in it: that comes before the first shot. */
  actorsHref?: string | null;
} & ({ onClick: () => void } | { href: string })) {
  const { x } = useScreensI18n();
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="board-next">
      {actorsHref && <Button variant="primary" label={x('board.next.actors')} href={actorsHref} />}
      <Button
        variant={actorsHref ? 'secondary' : 'primary'}
        iconStart={icon}
        label={label}
        disabled={isWaiting}
        {...target}
      />
      {hint && <span className="text-caption text-fg-muted">{hint}</span>}
    </div>
  );
}

/** The board on a phone: every shot with its state, and the way to its own page, where it is made. */
function NarrowShots({
  scenes,
  shots,
  statusOf,
  hasFilm,
}: {
  scenes: readonly SceneSummary[];
  shots: readonly Shot[];
  statusOf: (shot: Shot) => string;
  /** The film can be watched here, so nobody is sent to a larger screen. */
  hasFilm: boolean;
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
      {!hasFilm && <p className="px-2 text-caption text-fg-muted">{x('wide.body')}</p>}
    </div>
  );
}

export function BoardPage({ projectId, episodeId }: { projectId: string; episodeId: string }) {
  const { x, s, t, locale, format, story } = useScreensI18n();
  const { can, me } = useSession();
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
  const [watching, setWatching] = useUrlParam('film');
  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyShot, setBusyShot] = useState<string | null>(null);
  const [deletingOld, setDeletingOld] = useState(false);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const page = useRef<HTMLDivElement>(null);
  /** How often a window over the board has led back to its next step. */
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    if (returns > 0 && page.current) focusNextStep(page.current);
  }, [returns]);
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
  useRejectVersion();
  const newestResult = new Map<string, AiResult>();
  thumbDetails.forEach((query, index) => {
    const result = query.data?.results[0];
    if (result) newestResult.set(needThumb[index]!.id, result);
  });
  const now = useNow(shots.some((shot) => shot.activeJob?.status === 'RUNNING'));

  /** With its form and its price, so the script has to be known first. */
  const openShot = (script.data && shots.find((shot) => shot.id === shotId)) ?? null;
  const openScene = useScene(openShot?.sceneId);
  const episode = episodes.data?.items.find((entry) => entry.id === episodeId) ?? null;
  const g1Approved = script.data !== undefined && script.data.approvedVersion !== null;
  const g1Gate =
    script.data?.current?.gate ?? episode?.gates.find((gate) => gate.gate === 'G1_SCRIPT') ?? null;
  const mayEdit = can('studio.project.edit');
  const mayGenerate = can('studio.generate');
  const approval = useScriptApproval({
    episodeId,
    script: script.data,
    cloud: paidOffered,
    waiting: models.loading,
  });
  const approved = approvedScript(script.data);
  /** Scenes and shots of the approved script that are not on the board yet: without and with those that a person removed. */
  const [scriptPlan, wholePlan] = useMemo(
    () =>
      approved && scenesQuery.data && shotsQuery.data
        ? [approved, withRemoved(approved)].map((version) => scriptBoardPlan(version, scenes, shots))
        : [[], []],
    [approved, scenesQuery.data, shotsQuery.data, scenes, shots],
  ) as [ScriptBoardStep[], ScriptBoardStep[]];
  const lockOwner = gpuLockOwner(queue.data?.items ?? jobs);
  const film = filmOf(scenes, shots);
  const counts = episodeCounts(film.scenes, film.shots, takeCounts);
  const oldScenes = scenes.filter(isOfOldScript);
  const oldSceneIds = new Set(oldScenes.map((scene) => scene.id));
  const joined = useFilm({
    episodeId,
    shots: film.shots,
    jobs: jobsQuery.data?.items,
    enabled: counts.takes > 0,
    isAllTaken: counts.shots > 0 && counts.takes === counts.shots,
    isWatching: watching !== null,
  });
  const sceneGate = new Map(scenes.map((scene) => [scene.id, scene.gate.state]));

  const refresh = () => void client.invalidateQueries({ queryKey: boardKeys.all });

  // ---- the next step -------------------------------------------------------------------------------

  const waits = (shot: Shot) => needsChoice(shot, takeCounts.get(shot.id));
  const isTaken = (shot: Shot) => hasTake(shot, takeCounts.get(shot.id));
  const numberOf = (shot: Shot) => `${shot.sceneNumber}.${shot.shotNumber}`;
  const open = (shot: Shot, tab: ShotPanelTab = 'shoot') => {
    setStartTab(tab);
    setShotId(shot.id);
  };
  /** Its only take has been marked as bad: that one is not to be chosen, and the way to a better one stands beside it. */
  const isRefused = (shot: Shot) => {
    const result = newestResult.get(shot.id);
    return takeCounts.get(shot.id) === 1 && result !== undefined && readReject(result.id) !== null;
  };
  /** Finished takes are chosen from before anything new is shot and paid for. */
  const stepLabel = (shot: Shot) => {
    const waitsFor = isRefused(shot) ? 'reshoot' : 'choose';
    return x(`board.next.${waits(shot) ? waitsFor : 'shoot'}`, { n: numberOf(shot) });
  };
  const openStep = (shot: Shot) => open(shot, waits(shot) ? 'takes' : 'shoot');
  const step = boardStep({
    isScriptWaiting: approval.need !== null,
    plan: scriptPlan,
    film,
    counts,
    mayEdit,
    mayGenerate,
  });
  const isShooting = mayGenerate && g1Approved && step?.kind !== 'script' && step?.kind !== 'create';
  const nextShot = isShooting ? nextFilmShot(scenes, shots) : null;
  /** The next step of the board stands at its top. The focus goes there too, once the window over the board is gone. */
  const toNextStep = () => {
    window.scrollTo({ top: 0 });
    setReturns((n) => n + 1);
  };
  const leaveShot = () => {
    setExpanded(false);
    setShotId(null);
    toNextStep();
  };
  /** The form of the shot has to open with the quality that the button has named. */
  const chooseViewerQuality = (shot: Shot) => {
    rememberQuality(me?.id, projectId, VIEWER_QUALITY);
    raiseQuality(draftOf(shot.id), VIEWER_QUALITY);
  };
  const nextSmall = isShooting ? nextSmallShot(joined.job, film.shots, openShot) : null;
  const shootLarge = (shot: Shot) => {
    chooseViewerQuality(shot);
    open(shot);
  };
  let afterChoice: StageNext = {
    label: x(step?.kind === 'film' ? 'film.go' : 'board.next.board'),
    onClick: leaveShot,
  };
  if (nextShot && nextShot.id !== openShot?.id)
    afterChoice = {
      label: x('board.next.go', { n: numberOf(nextShot) }),
      onClick: () => openStep(nextShot),
    };
  else if (nextSmall)
    afterChoice = {
      label: x('board.next.go', { n: numberOf(nextSmall) }),
      onClick: () => shootLarge(nextSmall),
    };
  const scriptLock = lockOf(script.data);
  let wayOut: StageNext = { label: x('board.next.board'), onClick: leaveShot };
  if (scriptLock?.way === 'check') wayOut = { label: x('script.toCheck'), onClick: leaveShot };
  else if (mayEdit)
    wayOut = {
      label: x('approval.open'),
      // One address: the shot closes and the script opens.
      href: `/studio/p/${projectId}/episodes/${episodeId}?script=1`,
      onClick: () => setExpanded(false),
    };
  const lock = scriptLock && { title: x(scriptLock.title), action: wayOut };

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

  // ---- what stands above the scenes, for a computer and for a phone ----------------------------------

  const phonePage = (shot: Shot) => `/studio/generate?shot=${shot.id}${waits(shot) ? '&show=takes' : ''}`;
  const small = isShooting ? smallShotsOf(film.shots) : [];
  const smallPrice = viewerPriceOf(models.views, small, lastModelOf(me?.id, 'VIDEO'));
  const reshootOf = (isPhone: boolean) => {
    const [first] = small;
    if (!first || smallPrice === null) return null;
    return {
      label: x('film.reshoot', {
        p: parseInt(VIEWER_QUALITY, 10),
        n: small.length,
        price: roundPrice(smallPrice, format),
      }),
      target: isPhone
        ? { href: `/studio/generate?shot=${first.id}`, onClick: () => chooseViewerQuality(first) }
        : { onClick: () => shootLarge(first) },
    };
  };
  /** Below the one thing to do now: a page that shoots all scenes by itself. */
  const shootLink = approved && !scriptLock && film.shots.length > 1 && (
    <ShootLink projectId={projectId} episodeId={episodeId} />
  );
  const topOf = (isPhone: boolean) => (
    <div className="grid gap-3 empty:hidden" data-next-step>
      {step?.kind === 'shots' && (
        <NextStep
          label={x('board.next.shots')}
          icon={Sparkles}
          hint={x('approval.free')}
          onClick={() => setDialog({ kind: 'autoShots' })}
        />
      )}
      {step?.kind === 'create' && (
        <NextStep
          label={x('board.next.create')}
          icon={FileText}
          hint={x('approval.free')}
          isWaiting={approval.waiting}
          onClick={approval.fill}
        />
      )}
      {step?.kind === 'shot' && (
        <NextStep
          label={stepLabel(step.shot)}
          actorsHref={
            mayEdit && actors?.length === 0 && !waits(step.shot) ? `/studio/p/${projectId}/actors` : null
          }
          {...(isPhone ? { href: phonePage(step.shot) } : { onClick: () => openStep(step.shot) })}
        />
      )}
      {step?.kind !== 'film' && shootLink}
      {counts.takes > 0 && (
        <FilmCard
          film={joined}
          shots={film.shots}
          isTaken={isTaken}
          removed={approved?.removedFromBoard ?? []}
          isMain={step?.kind === 'film'}
          publication={episode?.status === 'PUBLISHED' ? null : `/admin/episodes/${episodeId}`}
          onWatch={() => setWatching('1')}
          targetOf={(shot) => {
            // The yellow button leads there already.
            if (step?.kind === 'shot' && step.shot.id === shot.id) return null;
            if (!isPhone) return { onClick: () => openStep(shot) };
            return mayGenerate ? { href: phonePage(shot) } : null;
          }}
          reshoot={reshootOf(isPhone)}
        />
      )}
      {step?.kind === 'film' && shootLink}
    </div>
  );

  /** Behind the shots that the script still has for this scene, so none of them finds its number taken. */
  const ownNumber = (sceneId: string): { shotNumber?: number } => {
    const shotNumber = nextShotNumber(sceneId, shots, wholePlan);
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
      // First that it was removed on purpose, then that it is gone: else the board would offer it anew for a moment.
      await client.invalidateQueries({ queryKey: boardKeys.script(episodeId) });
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
            disabled: busyShot === shot.id || lock !== null || oldSceneIds.has(shot.sceneId),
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

  const primary = [scenesQuery, shotsQuery, script];
  const failed = primary.find((query) => query.isLoadingError);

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

  /** About the computer with the free models, so a phone does not show them. */
  const banners = (
    <div className="hidden gap-2 min-[840px]:grid">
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
      isOld: oldSceneIds.has(shot.sceneId),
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
    const own = nextShotOf(all);
    const again = all.find((shot) => shot.status === 'STALE') ?? own ?? all[0];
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
                disabled={lock !== null || old}
                onClick={() => setDialog({ kind: 'shoot', scene })}
              />
            )}
            {isShooting &&
              byShot &&
              own &&
              !old &&
              !stale &&
              !(step?.kind === 'shot' && step.shot.id === own.id) && (
                <Button size="sm" variant="secondary" label={stepLabel(own)} onClick={() => openStep(own)} />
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
            {mayGenerate && !old && lock === null && (!byShot || again) && (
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

  const loading = primary.some((query) => query.isPending);
  const isWorking = expanded && openShot !== null;
  /** Without scenes there is one card in the middle, the same on every screen. */
  const hasScenes = scenes.length > 0 && !loading && !failed;
  /** One card instead of an empty board; a board with scenes stays under it. */
  const hasBoard = approval.need === null || scenes.length > 0 || isWorking;

  const tools = (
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
          {shotCountOf(wholePlan) > shotCountOf(scriptPlan) && (
            <Button
              size="sm"
              variant="secondary"
              iconStart={Undo2}
              label={x('board.bringBack')}
              disabled={approval.waiting || approval.busy}
              onClick={approval.bringBack}
              testId="board-bring-back"
            />
          )}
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
        lock={lock}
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
        body={x(step?.kind === 'create' ? 'board.emptyFromScript' : 'board.emptyBody')}
        {...(mayEdit && g1Approved
          ? {
              action:
                step?.kind === 'create'
                  ? {
                      label: x('board.next.create'),
                      onClick: approval.fill,
                      disabled: approval.waiting,
                    }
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
          {topOf(false)}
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
      <div ref={page} className="flex min-h-0 flex-1 flex-col gap-4" data-testid="board-page">
        {header}
        {/* An opened shot needs the height for its picture. */}
        {!isWorking && (
          <>
            <SeriesPath projectId={projectId} episode={episode} current="shoot" />
            <ScriptApprovalCard approval={approval} scenes={scenes} onOpenScript={() => setScriptOpen('1')} />
          </>
        )}
        {hasBoard && banners}
        {hasBoard && !hasScenes && !isWorking && board}
        {hasBoard && (hasScenes || isWorking) && (
          <WideOnly
            narrow={
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                {topOf(true)}
                <NarrowShots
                  scenes={film.scenes}
                  shots={film.shots}
                  statusOf={(shot) => {
                    const chip = chipOf(shot);
                    return x(chip.key, chip.values);
                  }}
                  hasFilm={joined.file !== null}
                />
              </div>
            }
          >
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              {board}
              {!isWorking && (
                <StoryboardStrip
                  scenes={film.scenes}
                  shots={film.shots}
                  takeCounts={takeCounts}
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

      <FilmDialogs film={joined} isWatching={watching !== null} onClose={() => setWatching(null)} />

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
          lock={lock}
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
          nextNumber={nextSceneNumber(scenes, wholePlan)}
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
      {scriptOpen && episode && !approval.busy && (
        <ScriptEditor
          episode={episode}
          onClose={() => setScriptOpen(null)}
          onCheck={() => {
            setScriptOpen(null);
            toNextStep();
          }}
        />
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
        body={x(
          dialog?.kind === 'deleteShot' && approved && isShotOfScript(approved, scenes, dialog.shot)
            ? 'shot.deleteBodyScript'
            : 'shot.deleteBody',
        )}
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
