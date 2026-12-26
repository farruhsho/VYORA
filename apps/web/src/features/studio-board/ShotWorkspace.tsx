'use client';

/**
 * The Higgsfield layout (spec 3, 5): Composer | Stage | Takes, three panes side by side. The expanded shot panel of the
 * board and the generator at /studio/generate use this same component, so the composer is learned once.
 */
import type { AiJob, CharacterContinuity, Shot } from '@platform/contracts';
import { clsx } from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Composer, type ComposerApply } from '@/features/video-studio/Composer';
import type { DraftStore } from '@/features/video-studio/draft';
import { isBeingMade, type ComposerValues, type FrameRef } from '@/features/video-studio/logic';
import { Stage, type StageNext } from '@/features/video-studio/Stage';
import {
  TakesGrid,
  useJobDetails,
  useLimitsAfterTakes,
  useTakeJobs,
  type Take,
  type TakesSource,
} from '@/features/video-studio/TakesGrid';
import { autoModel } from '@/features/video-studio/autoModel';
import { useModelViews } from '@/features/video-studio/hooks';
import { lastModelOf } from '@/features/video-studio/remembered';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { useSession } from '@/lib/session/provider';
import { useBackCloses } from '@/lib/utils/useBackCloses';
import { PHONE, useMediaQuery } from '@/lib/utils/useMediaQuery';
import { useScreensI18n } from './messages';

export type WorkspaceContext =
  | { kind: 'sandbox'; projectId: string }
  | {
      kind: 'shot';
      projectId: string;
      episodeId?: string;
      shot: Shot;
      cast?: readonly CharacterContinuity[];
    };

/** The takes of a shot or of the sandbox, numbered like the takes grid numbers them (oldest is take 1). */
export function useTakes(source: TakesSource): Take[] {
  const jobsQuery = useTakeJobs(source);
  const jobs = useMemo(() => jobsQuery.data?.items ?? [], [jobsQuery.data]);
  const doneIds = jobs.filter((job) => job.status === 'SUCCEEDED').map((job) => job.id);
  const details = useJobDetails(doneIds);
  const detailById = new Map<string, AiJob>();
  const reading = new Set<string>();
  details.forEach((query, index) => {
    if (query.data) detailById.set(doneIds[index]!, query.data);
    else if (query.isPending) reading.add(doneIds[index]!);
  });
  const chronological = [...jobs].sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  const numberOf = new Map(chronological.map((job, index) => [job.id, index + 1]));
  return jobs.map((job) => ({
    job,
    result: detailById.get(job.id)?.results[0] ?? null,
    takeNo: numberOf.get(job.id) ?? 0,
    isReading: reading.has(job.id),
  }));
}

export function sourceOf(context: WorkspaceContext, shotLabel: string): TakesSource {
  return context.kind === 'shot'
    ? { kind: 'shot', shotId: context.shot.id, label: shotLabel }
    : { kind: 'sandbox', projectId: context.projectId };
}

/** Until its video is there. A take that waits for a decision or for the answer of a seller has more to say in the list. */
const isComing = ({ job, isReading }: Take): boolean => isReading === true || isBeingMade(job.status);

export type WorkspacePane = 'composer' | 'stage' | 'takes';

/**
 * The page scrolls, not the panes: the button that starts a take stays at the bottom of the screen, and the viewer beside
 * the long form. `page`: the workspace is the page itself, not an opened shot of the board; on a phone its three panes are
 * tabs instead of one long column.
 */
export function ShotWorkspace({
  context,
  page = false,
  draft,
  onBusy,
  start = 'composer',
  next = null,
  locked = false,
  onScript,
}: {
  context: WorkspaceContext;
  page?: boolean;
  /** Keeps the form while the composer is gone. */
  draft?: DraftStore;
  onBusy?: (busy: boolean) => void;
  /** The pane that a phone shows first. */
  start?: WorkspacePane;
  /** Where the work goes on once a take of the shot is chosen. */
  next?: StageNext | null;
  /** Nothing can be shot now. The screen around it says why. */
  locked?: boolean;
  /** «Снять сериал по сценарию», with the text of the form. */
  onScript?: (text: string) => void;
}) {
  const { x } = useScreensI18n();
  const { me } = useSession();
  const isPhone = useMediaQuery(PHONE);
  const [pane, setPane] = useState<WorkspacePane>(start);
  const shotLabel = context.kind === 'shot' ? `${context.shot.sceneNumber}.${context.shot.shotNumber}` : '';
  const source = sourceOf(context, shotLabel);
  const takes = useTakes(source);
  useLimitsAfterTakes(source);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [apply, setApply] = useState<ComposerApply | undefined>(undefined);
  const [etaPerTake, setEtaPerTake] = useState<number | null>(null);
  const { views } = useModelViews('VIDEO_GENERATION', context.projectId);
  const currentModelKey = autoModel(views, lastModelOf(me?.id, 'VIDEO'))?.key ?? null;

  const finished = takes.filter((take) => take.result !== null);
  const take = finished.find((entry) => entry.job.id === chosenId) ?? finished[0] ?? null;
  /** The newest take is being made: it is what he waits for, and no older one stands in its place. */
  const newest = takes[0];
  const isOnItsWay = newest !== undefined && isComing(newest);
  const running = chosenId === null && isOnItsWay ? newest : null;
  const imageTakes: FrameRef[] = finished
    .filter((entry) => entry.result?.asset?.kind === 'IMAGE')
    .map((entry) => ({
      assetId: entry.result!.asset!.id,
      thumbnailUrl: entry.result!.asset!.thumbnailUrl,
      name: entry.result!.asset!.originalFilename,
    }));

  // He closed the page while his clip was being made: it opens on that clip.
  const [isLookedAt, setLookedAt] = useState(false);
  if (!isLookedAt && takes.length > 0) {
    setLookedAt(true);
    if (page && newest && isBeingMade(newest.job.status)) setPane('stage');
  }
  useBackCloses(page && isPhone && pane !== start, () => setPane(start));

  /** On a phone the pane that the person needs next comes to the front, from its top. */
  const show = (next: WorkspacePane) => {
    if (!page || next === pane) return;
    setPane(next);
    if (isPhone) window.scrollTo({ top: 0 });
  };
  const reuse = (values: Partial<ComposerValues>) => {
    setApply((now) => ({ nonce: (now?.nonce ?? 0) + 1, values }));
    show('composer');
  };
  // A clip that did not work out has its reason and its buttons in the list.
  const waitedFor = useRef<string | null>(null);
  const failed = newest && !isOnItsWay && newest.job.status !== 'SUCCEEDED' ? newest.job.id : null;
  useEffect(() => {
    if (failed !== null && failed === waitedFor.current) show('takes');
    waitedFor.current = running?.job.id ?? null;
  });
  const paneClass = (own: WorkspacePane, wide: string) =>
    clsx('min-w-0', wide, page && pane !== own && 'max-md:hidden');
  // Below the line with the environment, and never higher than the screen.
  const beside = 'lg:sticky lg:top-9 lg:max-h-[calc(100dvh-4.25rem)] lg:self-start lg:overflow-y-auto';

  return (
    <div
      className={clsx(
        'grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]',
        // On a laptop the width belongs to the viewer: at 1366 px the video gets about 370 px, and the two sides what is left.
        'lg:grid-cols-[20rem_minmax(18rem,1fr)_minmax(9rem,18rem)] xl:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)_minmax(16rem,22rem)]',
        // On a tablet the takes stand under the viewer, not below the whole form.
        'md:grid-rows-[auto_1fr] lg:grid-rows-none',
      )}
      data-testid="studio-workspace"
    >
      {page && (
        <div className="md:hidden" data-testid="studio-panes">
          <Tabs
            variant="segmented"
            label={x('workspace.parts')}
            value={pane}
            onChange={(id) => setPane(id as WorkspacePane)}
            items={[
              { id: 'composer', label: x('workspace.composer') },
              { id: 'stage', label: x('workspace.stage') },
              { id: 'takes', label: x('workspace.takesCount', { n: takes.length }) },
            ]}
          />
        </div>
      )}
      <section
        aria-label={x('workspace.composer')}
        className={paneClass('composer', clsx('md:row-span-2 lg:row-span-1', page && 'max-md:-mx-4'))}
      >
        <Composer
          key={context.kind === 'shot' ? context.shot.id : context.projectId}
          context={context}
          locked={locked}
          {...(apply ? { apply } : {})}
          {...(draft ? { draft } : {})}
          {...(onBusy ? { onBusy } : {})}
          {...(onScript ? { onScript } : {})}
          imageTakes={imageTakes}
          onSubmitted={(result) => {
            if (result.etaSec && result.jobs.length > 0) setEtaPerTake(result.etaSec / result.jobs.length);
            setChosenId(null);
            show('stage');
          }}
        />
      </section>
      <section aria-label={x('workspace.stage')} className={paneClass('stage', beside)}>
        <Stage
          context={context.kind === 'shot' ? { kind: 'shot', shot: context.shot } : { kind: 'sandbox' }}
          take={take}
          running={running}
          takes={finished}
          currentModelKey={currentModelKey}
          onReuse={reuse}
          next={next}
          locked={locked}
        />
      </section>
      <section aria-label={x('workspace.takes')} className={paneClass('takes', beside)}>
        {/* A picture alone does not say that it opens. */}
        {page && take && !running && (
          <div className="mb-3 md:hidden">
            <Button
              variant={locked ? 'secondary' : 'primary'}
              fullWidth
              label={x('workspace.watch')}
              onClick={() => show('stage')}
              testId="studio-watch"
            />
          </div>
        )}
        <TakesGrid
          source={source}
          activeResultId={running ? null : (take?.result?.id ?? null)}
          etaPerTakeSec={etaPerTake}
          locked={locked}
          isNewestShown={chosenId === null && (!page || !isPhone || pane === 'stage')}
          onOpen={(opened) => {
            setChosenId(opened.job.id);
            // The result comes a moment after the status.
            if (opened.result || opened.job.status === 'SUCCEEDED') show('stage');
          }}
          onReuse={reuse}
        />
      </section>
    </div>
  );
}
