'use client';

/**
 * «Снять по очереди» at /studio/p/[projectId]/episodes/[episodeId]/shoot (D-048): all scenes of an episode on one page, each
 * with its prompt, its state and its video. One press and one price for the list; then the server shoots scene after scene
 * and hands the last frame on. The page may be closed meanwhile.
 */
import type { ShootBoard } from '@platform/contracts';
import { HAPPYWAN, type HappyWanResolution } from '@platform/contracts/dist/video-studio';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clapperboard, Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type MouseEvent } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { actorsQuery, useActors } from '@/features/studio-actors/useActors';
import { lockOf } from '@/features/studio-board/ScriptApproval';
import { scriptQuery, useScript } from '@/features/studio-board/hooks';
import { useScreensI18n } from '@/features/studio-board/messages';
import { ChoiceChips } from '@/features/video-studio/ChoiceChips';
import { FixLink } from '@/features/video-studio/FixLink';
import { useAccessUrl } from '@/features/video-studio/TakeCard';
import { modelOf } from '@/features/video-studio/autoModel';
import { FIX_LIMITS, cloudBlockers } from '@/features/video-studio/cloud';
import { useModelViews } from '@/features/video-studio/hooks';
import { lastModelOf, lastQualityOf, rememberQuality } from '@/features/video-studio/remembered';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { usePriceQuestion } from './AskPrice';
import { SceneCard, sceneAnchor } from './SceneCard';
import { beginningsOf, hasNewPlaces, isShooting, priceOf, requestOf, rowsOf, type ListRow } from './list';
import { useShootI18n } from './messages';
import { useChoices, useShootActions, useShootBoard } from './useShoot';

const NONE: ShootBoard['scenes'] = [];
/** For a link that leaves the page: asks first while a prompt is typed and not saved. */
type Leave = (href: string) => (event: MouseEvent<HTMLElement>) => void;

export function ShootPage({ projectId, episodeId }: { projectId: string; episodeId: string }) {
  const { h } = useShootI18n();
  const board = useShootBoard(episodeId);
  const boardHref = `/studio/p/${projectId}/episodes/${episodeId}`;
  const router = useRouter();
  /** The scenes whose prompt is typed and not saved. */
  const [typed, setTyped] = useState<ReadonlySet<string>>(new Set());
  const unsaved = useMemo(
    () => new Set((board.data?.scenes ?? NONE).flatMap(({ shotId }) => (typed.has(shotId) ? [shotId] : []))),
    [board.data, typed],
  );
  const onUnsaved = (shotId: string, isUnsaved: boolean) =>
    setTyped((now) => {
      const next = new Set(now);
      if (isUnsaved) next.add(shotId);
      else next.delete(shotId);
      return next;
    });
  const [target, setTarget] = useState(boardHref);
  const { close, question } = useCloseQuestion(unsaved.size > 0, () => router.push(target));
  const leave: Leave = (href) => (event) => {
    // A new tab leaves this page as it is.
    if (unsaved.size === 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    setTarget(href);
    close();
  };
  return (
    <div className="grid content-start" data-testid="shoot-page">
      <div className="mb-2">
        <Button
          size="sm"
          variant="link"
          iconStart={ArrowLeft}
          label={h('back')}
          href={boardHref}
          onClick={leave(boardHref)}
        />
      </div>
      <PageHeader title={h('title')} body={h('help')} />
      {board.isPending ? (
        <LoadingRegion className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-56 rounded-card" />
          ))}
        </LoadingRegion>
      ) : !board.data ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} />
      ) : board.data.scenes.length === 0 ? (
        <EmptyState
          title={h('empty.title')}
          body={h('empty.body')}
          action={{ label: h('back'), href: boardHref }}
        />
      ) : (
        <Shooting
          key={episodeId}
          board={board.data}
          projectId={projectId}
          boardHref={boardHref}
          unsaved={unsaved}
          onUnsaved={onUnsaved}
          leave={leave}
        />
      )}
      {question}
    </div>
  );
}

function Shooting({
  board,
  projectId,
  boardHref,
  unsaved,
  onUnsaved,
  leave,
}: {
  board: ShootBoard;
  projectId: string;
  boardHref: string;
  unsaved: ReadonlySet<string>;
  onUnsaved: (shotId: string, isUnsaved: boolean) => void;
  leave: Leave;
}) {
  const { h, t } = useShootI18n();
  const client = useQueryClient();
  const { can, me } = useSession();
  const { episodeId, scenes = NONE, run } = board;
  const mayGenerate = can('studio.generate');
  const isRunning = isShooting(board);
  const cast = useActors(projectId);
  const { actors } = cast;
  const script = useScript(episodeId);
  /** Newer words than the approved ones: nobody pays for the old ones. */
  const isLocked = lockOf(script.data) !== null;
  // Whose photos there are decides how a scene begins, so nothing is said about it before they are known.
  const isKnown = cast.data !== undefined && script.data !== undefined;
  const { choices, pick, carry, carryOver, clearPicks } = useChoices(episodeId);
  // After a fault the person goes on with the rest of the list, also with scenes that have an older video.
  const left = run?.state === 'FAILED' ? run.left : undefined;
  const rows = useMemo(() => rowsOf(scenes, actors, choices, left), [scenes, actors, choices, left]);
  const [playing, setPlaying] = useState<ListRow | null>(null);
  const question = usePriceQuestion();
  const actions = useShootActions(episodeId, run, question.ask);
  const mayChoose = mayGenerate && !isRunning && actions.busy === null && isKnown && !isLocked;
  /** Other scenes or another beginning: what the server said about the old list is over. */
  const changing =
    <A extends unknown[]>(change: (...args: A) => void) =>
    (...args: A) => {
      actions.forget();
      change(...args);
    };
  const current = scenes.find(({ state }) => state === 'SHOOTING' || state === 'PREPARING');

  const { views, loading: areModelsLoading } = useModelViews('VIDEO_GENERATION', projectId);
  const model = useMemo(
    () =>
      modelOf(
        views.filter(({ cloud }) => cloud),
        null,
        lastModelOf(me?.id, 'VIDEO'),
      ),
    [views, me?.id],
  );
  const [chosenQuality, setChosenQuality] = useState<HappyWanResolution | null>(null);
  const resolution = chosenQuality ?? lastQualityOf(me?.id, projectId) ?? HAPPYWAN.defaultResolution;

  const start = async () => {
    if (!model) return;
    /** The photos and the script as they are at this moment. The page may have read them minutes ago. */
    const prepare = async () => {
      const [people, words] = await Promise.all([
        client.fetchQuery({ ...actorsQuery(projectId), staleTime: 0 }),
        client.fetchQuery({ ...scriptQuery(episodeId), staleTime: 0 }),
      ]);
      const now = rowsOf(scenes, people, choices, left);
      if (lockOf(words) !== null || beginningsOf(now) !== beginningsOf(rows)) return null;
      const body = requestOf(now, { modelId: model.modelId, resolution });
      question.prepare(body);
      return body;
    };
    if (await actions.start(prepare)) {
      rememberQuality(me?.id, projectId, resolution);
      clearPicks();
    }
  };

  return (
    <div className="grid gap-4">
      <section
        className="grid gap-3 rounded-card border border-line-subtle bg-surface-1 p-4"
        aria-label={h('title')}
      >
        <Progress board={board} rows={rows} currentId={current?.shotId ?? null} />
        {run?.fault && !isRunning && <Fault board={board} rows={rows} />}
        {isRunning ? (
          mayGenerate && (
            <div>
              <Button
                variant="secondary"
                iconStart={Square}
                label={h(run?.state === 'STOPPING' ? 'stop.asked' : 'stop')}
                // Asked for, and nothing is being made any more: a second press moves a run that hangs.
                disabled={run?.state === 'STOPPING' && current !== undefined}
                loading={actions.busy === 'stop'}
                onClick={() => void actions.stop()}
                testId="shoot-stop"
              />
            </div>
          )
        ) : isLocked ? (
          <ScriptChanged script={script.data} boardHref={boardHref} leave={leave} />
        ) : !isKnown && (cast.error || script.error) ? (
          <div className="flex flex-wrap items-center gap-3" role="alert" data-testid="shoot-not-loaded">
            <p className="text-body-sm">{h('start.notLoaded')}</p>
            <Button
              label={t('common.retry')}
              onClick={() => {
                if (!cast.data) void cast.refetch();
                if (!script.data) void script.refetch();
              }}
            />
          </div>
        ) : (
          <Start
            rows={rows}
            model={model}
            isLoading={areModelsLoading || !isKnown}
            unsaved={unsaved}
            resolution={resolution}
            onResolution={changing(setChosenQuality)}
            actions={actions}
            mayGenerate={mayGenerate}
            carriesOver={choices.carriesOver}
            onCarryOver={changing(carryOver)}
            onStart={() => void start()}
            filmHref={boardHref}
            leave={leave}
          />
        )}
        {actions.failure && <Banner variant="danger" body={actions.failure} />}
      </section>
      <ol className="grid gap-4 lg:grid-cols-2" data-testid="shoot-list">
        {rows.map((row) => (
          <SceneCard
            key={row.scene.shotId}
            row={row}
            mayEdit={can('studio.project.edit')}
            mayChoose={mayChoose}
            showsPlan={mayGenerate && isKnown && !isLocked}
            isCurrent={row.scene.shotId === current?.shotId}
            onPlay={() => setPlaying(row)}
            onPick={(isPicked) => changing(pick)(row.scene.shotId, isPicked)}
            onCarry={(continues) => changing(carry)(row.scene.shotId, continues)}
            onUnsaved={(isUnsaved) => onUnsaved(row.scene.shotId, isUnsaved)}
          />
        ))}
      </ol>
      {question.dialog}
      {playing?.scene.take && <Player row={playing} onClose={() => setPlaying(null)} />}
    </div>
  );
}

function Progress({
  board: { scenes, run },
  rows,
  currentId,
}: {
  board: ShootBoard;
  rows: readonly ListRow[];
  currentId: string | null;
}) {
  const { h, format } = useShootI18n();
  const done = scenes.filter(({ take }) => take !== null).length;
  const total = scenes.length;
  const current = rows.find(({ scene }) => scene.shotId === currentId);
  const values = { done, total, n: current?.number ?? 0 };
  let words = h('progress', values);
  if (run?.state === 'STOPPING' && current) words = h('progress.stopping', values);
  else if (current) words = h(current.scene.state === 'PREPARING' ? 'progress.next' : 'progress.now', values);
  else if (run?.state === 'STOPPED') words = h('progress.stopped', values);
  else if (run?.state === 'FINISHED') words = h('progress.finished', values);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="type-title-md" role="status" data-testid="shoot-progress">
          {current ? (
            <a href={`#${sceneAnchor(current.scene.shotId)}`} className="hover:underline">
              {words}
            </a>
          ) : (
            words
          )}
        </p>
        {run && (
          <p className="text-body-sm text-fg-muted tabular-nums">
            {h('progress.spent', {
              spent: format.usd(run.spentMicrosUsd),
              agreed: format.usd(run.agreedMicrosUsd),
            })}
          </p>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={h('title')}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div className="h-full bg-accent" style={{ inlineSize: `${(done / Math.max(1, total)) * 100}%` }} />
      </div>
    </div>
  );
}

function Fault({ board: { run }, rows }: { board: ShootBoard; rows: readonly ListRow[] }) {
  const { h, s } = useShootI18n();
  if (!run?.fault) return null;
  const { code, shotId, message } = run.fault;
  const row = rows.find(({ scene }) => scene.shotId === shotId);
  return (
    <Banner
      variant="warning"
      title={row && h('fault.title', { n: row.number })}
      body={
        <div className="grid gap-1" data-testid="shoot-fault">
          <p>{h(`fault.${code}`)}</p>
          {/* The words of the seller say what happened to the money. */}
          {message && code !== 'LIMIT_REACHED' && <p dir="auto">{message}</p>}
          {code === 'LIMIT_REACHED' && (
            <a href={FIX_LIMITS.href} className="text-link hover:underline">
              {s(FIX_LIMITS.key)}
            </a>
          )}
        </div>
      }
    />
  );
}

/** The one thing to do while the approved script is not the newest: no price and nothing to tick. */
function ScriptChanged({
  script,
  boardHref,
  leave,
}: {
  script: Parameters<typeof lockOf>[0];
  boardHref: string;
  leave: Leave;
}) {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const lock = lockOf(script);
  if (!lock) return null;
  let way = { label: x('board.next.board'), href: boardHref };
  if (lock.way === 'check') way = { label: x('script.toCheck'), href: boardHref };
  else if (can('studio.project.edit')) way = { label: x('approval.open'), href: `${boardHref}?script=1` };
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="shoot-script-changed">
      <p className="type-title-sm">{x(lock.title)}</p>
      <Button variant="primary" label={way.label} href={way.href} onClick={leave(way.href)} />
    </div>
  );
}

const sceneLink = ({ scene }: ListRow, words: string) => (
  <a href={`#${sceneAnchor(scene.shotId)}`} className="text-link hover:underline">
    {words}
  </a>
);

function Start({
  rows,
  model,
  isLoading,
  unsaved,
  resolution,
  onResolution,
  actions,
  mayGenerate,
  carriesOver,
  onCarryOver,
  onStart,
  filmHref,
  leave,
}: {
  rows: readonly ListRow[];
  model: ReturnType<typeof modelOf>;
  isLoading: boolean;
  unsaved: ReadonlySet<string>;
  resolution: HappyWanResolution;
  onResolution: (resolution: HappyWanResolution) => void;
  actions: ReturnType<typeof useShootActions>;
  mayGenerate: boolean;
  carriesOver: boolean;
  onCarryOver: (carriesOver: boolean) => void;
  onStart: () => void;
  filmHref: string;
  leave: Leave;
}) {
  const { h, s, format } = useShootI18n();
  if (!mayGenerate) return null;
  const n = rows.filter(({ isPicked }) => isPicked).length;
  const isAllDone = rows.every(({ scene }) => scene.take !== null);
  const toFilm = isAllDone && (
    <Button
      variant={n === 0 ? 'primary' : 'secondary'}
      label={h('toFilm')}
      href={filmHref}
      onClick={leave(filmHref)}
    />
  );
  const noPrompt = rows.find(({ scene }) => scene.take === null && scene.state === 'NO_PROMPT');
  const notSaved = rows.find(({ scene, isPicked }) => isPicked && unsaved.has(scene.shotId));
  if (n === 0)
    return (
      <div className="flex flex-wrap items-center gap-3">
        {toFilm || (
          <p className="text-body-sm text-fg-muted">
            {noPrompt ? sceneLink(noPrompt, h('start.noPrompt', { n: noPrompt.number })) : h('start.none')}
          </p>
        )}
      </div>
    );
  const price = priceOf(rows, model?.pricing, resolution);
  const [blocker] = cloudBlockers({
    seller: model?.seller ?? '',
    reasons: model?.reasons ?? [],
    unlockedCast: [],
    promptEmpty: false,
    problems: [],
    server: actions.blocked?.blockers ?? [],
    budgets: actions.blocked?.budgets ?? [],
    usd: format.usdCents,
  });
  const noModel = !isLoading && !model;
  return (
    <div className="grid gap-4">
      <ChoiceChips
        legend={h('quality')}
        value={resolution}
        onChange={(value) => onResolution(value as HappyWanResolution)}
        options={HAPPYWAN.resolutions.map((value) => ({
          value,
          label: s(`cloud.resolution.${value}`),
          testId: `shoot-quality-${value}`,
        }))}
      />
      {(hasNewPlaces(rows) || carriesOver) && (
        <Switch
          checked={carriesOver}
          onChange={onCarryOver}
          label={h('carry.all')}
          description={carriesOver ? undefined : h('carry.allHelp')}
          testId="shoot-carry-all"
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          iconStart={Clapperboard}
          label={h('start', { n })}
          trailing={price === null || isLoading ? undefined : h('start.price', { price: format.usd(price) })}
          loading={actions.busy === 'start'}
          disabled={isLoading || !model || !model.available || notSaved !== undefined}
          onClick={onStart}
          testId="shoot-start"
        />
        {toFilm}
      </div>
      {notSaved && (
        <p className="text-body-sm" role="status" data-testid="shoot-unsaved">
          {sceneLink(notSaved, h('prompt.unsaved', { n: notSaved.number }))}
        </p>
      )}
      {(blocker || noModel) && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm"
          role="status"
          data-testid="shoot-blocked"
        >
          <p>{blocker ? s(blocker.key, blocker.values) : s('generate.blocked.noModel')}</p>
          {blocker?.fix && <FixLink fix={blocker.fix} button />}
        </div>
      )}
    </div>
  );
}

function Player({ row, onClose }: { row: ListRow; onClose: () => void }) {
  const { h, t } = useShootI18n();
  const { data, error } = useAccessUrl(row.scene.take?.asset.id);
  return (
    <Dialog open onClose={onClose} title={h('scene', { n: row.number })} testId="shoot-player">
      {error ? (
        <Banner variant="danger" body={describeError(t, error).message} />
      ) : (
        <div className="mx-auto aspect-[9/16] w-[min(100%,calc((100dvh_-_12rem)*9/16))]">
          {data && (
            <video
              src={data.url}
              className="size-full rounded-frame bg-black object-contain"
              autoPlay
              controls
              playsInline
            />
          )}
        </div>
      )}
    </Dialog>
  );
}
