'use client';

/**
 * «Съёмочная доска» (spec 4), the heart of the studio: scenes as rows of 9:16 shot cards, filters as a to-do list, the
 * storyboard strip, the shot panel (`?shot=` deep link) and the banners for G1, ComfyUI and a busy GPU. Nothing here
 * starts a paid job: every start goes through the two-step rule, and above $0 nothing starts.
 */
import type { AiJobSummary, AiResult, SceneSummary, Shot } from '@platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Plus, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Stepper, type Step } from '@/components/ui/Stepper';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { GpuChip } from '@/features/video-studio/GpuChip';
import { memoryDrafts } from '@/features/video-studio/draft';
import { useGpuStatus, useModelViews } from '@/features/video-studio/hooks';
import { offersCloud, queuePositions } from '@/features/video-studio/logic';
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
  AUTO_SHOT_MS,
  BOARD_FILTERS,
  approvedScript,
  autoShotsPlan,
  episodeCounts,
  gpuLockOwner,
  isOfOldScript,
  matchesFilter,
  newestTakeJobs,
  sceneLength,
  scriptBoardPlan,
  seconds,
  shotChipOf,
  shotLint,
  takeCountsOf,
  type BoardFilter,
} from './logic';
import { useScreensI18n } from './messages';
import { ShotCard, type ShotCardAction } from './ShotCard';
import { ShotPanel } from './ShotPanel';
import { StoryboardStrip } from './StoryboardStrip';
import { WideOnly } from './WideOnly';

type DialogState =
  | { kind: 'addScene' }
  | { kind: 'editScene'; scene: SceneSummary }
  | { kind: 'autoShots' }
  | { kind: 'script' }
  | { kind: 'shoot'; scene: SceneSummary }
  | { kind: 'keep'; scene: SceneSummary }
  | { kind: 'deleteShot'; shot: Shot }
  | { kind: 'deleteScene'; scene: SceneSummary }
  | null;

const byOrder = (a: Shot, b: Shot) => a.sceneNumber - b.sceneNumber || a.shotNumber - b.shotNumber;

/** The shot panel follows `?shot=`: a link to a shot opens it, and opening a shot puts it into the address. */
function useShotParam(): [string | null, (shotId: string | null) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const fromUrl = params.get('shot');
  const [shotId, setShotId] = useState<string | null>(fromUrl);
  const [seenUrl, setSeenUrl] = useState(fromUrl);
  if (fromUrl !== seenUrl) {
    setSeenUrl(fromUrl);
    setShotId(fromUrl);
  }
  const set = (next: string | null) => {
    setShotId(next);
    const query = new URLSearchParams(params);
    if (next) query.set('shot', next);
    else query.delete('shot');
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  };
  return [shotId, set];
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
  const paidOffered = offersCloud(useModelViews('VIDEO_GENERATION', projectId).views);
  const [filter, setFilter] = useState<BoardFilter>('all');
  const [shotId, setShotId] = useShotParam();
  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyShot, setBusyShot] = useState<string | null>(null);
  const [deletingScene, setDeletingScene] = useState(false);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const [draftOf] = useState(memoryDrafts);

  const scenes = useMemo(
    () => [...(scenesQuery.data?.items ?? [])].sort((a, b) => a.sceneNumber - b.sceneNumber),
    [scenesQuery.data],
  );
  const shots = useMemo(() => [...(shotsQuery.data?.items ?? [])].sort(byOrder), [shotsQuery.data]);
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
  const counts = episodeCounts(scenes, shots, takeCounts);
  const mayEdit = can('studio.project.edit');
  const mayGenerate = can('studio.generate');
  const sceneGate = new Map(scenes.map((scene) => [scene.id, scene.gate.state]));

  const refresh = () => void client.invalidateQueries({ queryKey: boardKeys.all });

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

  const duplicate = async (shot: Shot) => {
    setBusyShot(shot.id);
    try {
      const copy = await api.studio.createShot({
        params: { sceneId: shot.sceneId },
        body: {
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

  const removeScene = async (scene: SceneSummary) => {
    setDeletingScene(true);
    try {
      await api.studio.deleteScene({ params: { sceneId: scene.id } });
      toast.show({ message: x('scene.deleted', { n: scene.sceneNumber }) });
      if (openShot?.sceneId === scene.id) setShotId(null);
      setDialog(null);
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setDeletingScene(false);
    }
  };

  const addShot = async (scene: SceneSummary) => {
    try {
      await api.studio.createShot({ params: { sceneId: scene.id }, body: { durationMs: AUTO_SHOT_MS } });
      refresh();
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    }
  };

  const actionsOf = (shot: Shot): ShotCardAction[] => [
    ...(mayGenerate
      ? [
          {
            id: 'shootTwo' as const,
            label: x('shot.shootTwo'),
            onSelect: () => void shootTwo(shot),
            disabled: busyShot === shot.id || !g1Approved,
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

  const visible = shots.filter((shot) => matchesFilter(shot, filter, takeCounts.get(shot.id) ?? 0));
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

  const steps: Step[] = [
    {
      id: 'script',
      label: x('board.step.script'),
      status: g1Approved ? 'succeeded' : 'current',
      note: x(g1Approved ? 'board.step.approved' : 'board.step.missing'),
    },
    {
      id: 'scenes',
      label: x('board.step.scenes'),
      status: counts.scenes > 0 ? 'succeeded' : g1Approved ? 'current' : 'pending',
      note: String(counts.scenes),
    },
    ...(['keys', 'takes', 'selected'] as const).map((id): Step => ({
      id,
      label: x(`board.step.${id}`),
      status:
        counts.shots === 0
          ? 'pending'
          : counts[id] === counts.shots
            ? 'succeeded'
            : counts[id] > 0
              ? 'current'
              : 'pending',
      note: x('board.step.count', { done: counts[id], total: counts.shots }),
    })),
    ...(['lipsync', 'cut', 'qc', 'publish'] as const).map((id): Step => ({
      id,
      label: x(`board.step.${id}`),
      status: 'skipped',
      note: x('board.step.soon'),
    })),
  ];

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
      {/* Only the board exists in this build; the other episode sections are hidden, never shown disabled. */}
      <Tabs label={x('board.tabs')} value="board" items={[{ id: 'board', label: x('board.tab.board') }]} />
      <span className="ms-auto flex flex-wrap items-center gap-2">
        <QueueDrawer />
        <GpuChip />
        {!paidOffered && <Badge variant="free" label={x('board.costFree')} />}
      </span>
    </header>
  );

  const banners = (
    <div className="grid gap-2">
      {script.data && !g1Approved && (
        <Banner
          variant="warning"
          title={x('board.g1Title')}
          body={x('board.g1Body')}
          action={{ label: x('board.g1Action'), href: `/studio/p/${projectId}` }}
        />
      )}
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

  const sceneRow = (scene: SceneSummary) => {
    const all = shots.filter((shot) => shot.sceneId === scene.id);
    const shown = all.filter((shot) => matchesFilter(shot, filter, takeCounts.get(shot.id) ?? 0));
    if (filter !== 'all' && shown.length === 0) return null;
    const length = sceneLength(scene, all);
    const gap = all.some((shot) => shot.selectedTake === null);
    const stale = scene.status === 'STALE';
    const old = isOfOldScript(scene);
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
          {gap && all.length > 0 && <span className="text-caption text-danger">⚠ {x('scene.noTake')}</span>}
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
            {mayGenerate && all.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                label={x('scene.shoot')}
                disabled={!g1Approved || old}
                onClick={() => setDialog({ kind: 'shoot', scene })}
              />
            )}
          </span>
        </header>
        {old && (
          <Banner
            variant="warning"
            title={x('scene.oldTitle')}
            body={x('scene.oldBody')}
            live={false}
            {...(mayEdit
              ? {
                  action: {
                    label: x('scene.delete'),
                    onClick: () => setDialog({ kind: 'deleteScene', scene }),
                  },
                }
              : {})}
          />
        )}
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
            {mayGenerate && (
              <Button
                size="sm"
                variant="secondary"
                label={x('scene.reshoot')}
                onClick={() => setDialog({ kind: 'shoot', scene })}
              />
            )}
          </div>
        )}
        <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
          {shown.map((shot) => (
            <ShotCard
              key={shot.id}
              shot={shot}
              chip={shotChipOf(shot, {
                position: shot.activeJob ? (positions.get(shot.activeJob.id) ?? null) : null,
                takeCount: takeCounts.get(shot.id) ?? 0,
                sceneGate: sceneGate.get(shot.sceneId) ?? null,
                now,
              })}
              newestTake={newestResult.get(shot.id) ?? null}
              lintCount={shotLint(shot).length}
              active={shot.id === shotId}
              isTest={Boolean(shot.activeJob?.isTest)}
              actions={actionsOf(shot)}
              onOpen={() => setShotId(shot.id)}
              onKeyNav={onKeyNav(shot)}
              cardRef={(node) => {
                if (node) cards.current.set(shot.id, node);
                else cards.current.delete(shot.id);
              }}
            />
          ))}
          {mayEdit && filter === 'all' && (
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

  return (
    <WideOnly>
      <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="board-page">
        {header}
        {/* An opened shot needs the height for its picture. */}
        {!(expanded && openShot) && <Stepper label={x('board.stepper')} steps={steps} />}
        {banners}
        {expanded && openShot ? (
          <ShotPanel
            key={openShot.id}
            draft={draftOf(openShot.id)}
            shot={openShot}
            scene={openScene.data ?? null}
            projectId={projectId}
            episodeId={episodeId}
            g1={g1Gate}
            expanded
            onExpand={setExpanded}
            onClose={() => {
              setExpanded(false);
              setShotId(null);
            }}
          />
        ) : failed ? (
          <ErrorState error={failed.error} onRetry={() => primary.forEach((query) => void query.refetch())} />
        ) : loading ? (
          <LoadingRegion className="grid gap-3">
            <Skeleton shape="title" />
            <div className="flex gap-3">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} shape="poster" className="w-[8.75rem]" />
              ))}
            </div>
          </LoadingRegion>
        ) : (
          <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[16.25rem_minmax(0,1fr)]">
            <aside className="grid content-start gap-3">
              <div role="group" aria-label={x('board.filters')} className="flex flex-wrap gap-1.5 md:grid">
                {BOARD_FILTERS.map((id) => (
                  <Chip
                    key={id}
                    label={x(`board.filter.${id}`)}
                    count={
                      id === 'all'
                        ? shots.length
                        : shots.filter((shot) => matchesFilter(shot, id, takeCounts.get(shot.id) ?? 0)).length
                    }
                    selected={filter === id}
                    onClick={() => setFilter(id)}
                  />
                ))}
              </div>
              {mayEdit && (
                <div className="grid gap-2">
                  {scriptPlan.length > 0 && scenes.length > 0 && (
                    <Button
                      size="sm"
                      variant="primary"
                      iconStart={FileText}
                      label={x('board.fromScript')}
                      onClick={() => setDialog({ kind: 'script' })}
                      testId="board-from-script"
                    />
                  )}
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
                </div>
              )}
            </aside>
            <div className="grid min-w-0 content-start gap-3" aria-label={x('board.scenes')} role="region">
              {scenes.length === 0 ? (
                <EmptyState
                  variant="first-use"
                  level={2}
                  title={x('board.emptyTitle')}
                  body={x(scriptPlan.length > 0 ? 'board.emptyFromScript' : 'board.emptyBody')}
                  {...(mayEdit && g1Approved
                    ? {
                        action:
                          scriptPlan.length > 0
                            ? {
                                label: x('board.fromScript'),
                                onClick: () => setDialog({ kind: 'script' }),
                              }
                            : {
                                label: x('board.emptyAction'),
                                onClick: () => setDialog({ kind: 'addScene' }),
                              },
                      }
                    : {})}
                />
              ) : (
                <>
                  {scenes.map(sceneRow)}
                  {filter !== 'all' && visible.length === 0 && (
                    <p className="text-body-sm text-fg-muted">{x('board.filterEmpty')}</p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        {!expanded && !loading && !failed && (
          <StoryboardStrip scenes={scenes} shots={shots} onOpenShot={(id) => setShotId(id)} />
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
          onExpand={setExpanded}
          onClose={() => setShotId(null)}
        />
      )}

      {dialog?.kind === 'addScene' && (
        <SceneDialog
          episodeId={episodeId}
          nextNumber={(scenes.at(-1)?.sceneNumber ?? 0) + 1}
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
        open={dialog?.kind === 'deleteScene'}
        onClose={() => setDialog(null)}
        onConfirm={() => dialog?.kind === 'deleteScene' && void removeScene(dialog.scene)}
        title={dialog?.kind === 'deleteScene' ? x('scene.deleteTitle', { n: dialog.scene.sceneNumber }) : ''}
        body={x('scene.deleteBody')}
        confirmLabel={x('scene.delete')}
        danger
        loading={deletingScene}
      />
    </WideOnly>
  );
}
