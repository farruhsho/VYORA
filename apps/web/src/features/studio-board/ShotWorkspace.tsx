'use client';

/**
 * The Higgsfield layout (spec 3, 5): Composer | Stage | Takes, three panes side by side. The expanded shot panel of the
 * board and the generator at /studio/generate use this same component, so the composer is learned once.
 */
import type { AiJob, CharacterContinuity, Shot } from '@platform/contracts';
import { useMemo, useState } from 'react';
import { Composer, type ComposerApply } from '@/features/video-studio/Composer';
import type { ComposerValues, FrameRef } from '@/features/video-studio/logic';
import { Stage } from '@/features/video-studio/Stage';
import {
  TakesGrid,
  useJobDetails,
  useTakeJobs,
  type Take,
  type TakesSource,
} from '@/features/video-studio/TakesGrid';
import { useModelViews } from '@/features/video-studio/hooks';
import { defaultModel } from '@/features/video-studio/logic';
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
  details.forEach((query, index) => {
    if (query.data) detailById.set(doneIds[index]!, query.data);
  });
  const chronological = [...jobs].sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  const numberOf = new Map(chronological.map((job, index) => [job.id, index + 1]));
  return jobs.map((job) => ({
    job,
    result: detailById.get(job.id)?.results[0] ?? null,
    takeNo: numberOf.get(job.id) ?? 0,
  }));
}

export function sourceOf(context: WorkspaceContext, shotLabel: string): TakesSource {
  return context.kind === 'shot'
    ? { kind: 'shot', shotId: context.shot.id, label: shotLabel }
    : { kind: 'sandbox', projectId: context.projectId };
}

export function ShotWorkspace({ context }: { context: WorkspaceContext }) {
  const { x } = useScreensI18n();
  const shotLabel = context.kind === 'shot' ? `${context.shot.sceneNumber}.${context.shot.shotNumber}` : '';
  const source = sourceOf(context, shotLabel);
  const takes = useTakes(source);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [apply, setApply] = useState<ComposerApply | undefined>(undefined);
  const [etaPerTake, setEtaPerTake] = useState<number | null>(null);
  const { views } = useModelViews('VIDEO_GENERATION', context.projectId);
  const currentModelKey = defaultModel(views)?.key ?? null;

  const finished = takes.filter((take) => take.result !== null);
  const take = finished.find((entry) => entry.job.id === chosenId) ?? finished[0] ?? null;
  const imageTakes: FrameRef[] = finished
    .filter((entry) => entry.result?.asset?.kind === 'IMAGE')
    .map((entry) => ({
      assetId: entry.result!.asset!.id,
      thumbnailUrl: entry.result!.asset!.thumbnailUrl,
      name: entry.result!.asset!.originalFilename,
    }));

  const reuse = (values: Partial<ComposerValues>) =>
    setApply((now) => ({ nonce: (now?.nonce ?? 0) + 1, values }));

  return (
    <div
      className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)_minmax(16rem,22rem)] md:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]"
      data-testid="studio-workspace"
    >
      <section aria-label={x('workspace.composer')} className="min-h-0 overflow-y-auto">
        <Composer
          key={context.kind === 'shot' ? context.shot.id : context.projectId}
          context={context}
          {...(apply ? { apply } : {})}
          imageTakes={imageTakes}
          onSubmitted={(result) => {
            if (result.etaSec && result.jobs.length > 0) setEtaPerTake(result.etaSec / result.jobs.length);
          }}
        />
      </section>
      <section aria-label={x('workspace.stage')} className="min-h-0 overflow-y-auto">
        <Stage
          context={context.kind === 'shot' ? { kind: 'shot', shot: context.shot } : { kind: 'sandbox' }}
          take={take}
          takes={finished}
          currentModelKey={currentModelKey}
          onReuse={reuse}
        />
      </section>
      <section
        aria-label={x('workspace.takes')}
        className="min-h-0 overflow-y-auto md:col-span-2 lg:col-span-1"
      >
        <TakesGrid
          source={source}
          activeResultId={take?.result?.id ?? null}
          etaPerTakeSec={etaPerTake}
          onOpen={(opened) => setChosenId(opened.job.id)}
        />
      </section>
    </div>
  );
}
