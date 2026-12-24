'use client';

/**
 * «Нарисовать 4 лица» and the full height after it (docs/design/VIDEO_STUDIO_SPEC.md, 9.11). The free model of this machine
 * draws, never a paid one: the model is named in the order, the server knows no other model for it, and an order with a price
 * is not started.
 *
 * The pictures are ordinary jobs of the series with the actor as their target. So they are there again when somebody comes
 * back, and they stand under «Из кадров» like every other frame.
 */
import type { AiBlocker, AiJobItem, AiJobSummary } from '@platform/contracts';
import { FACES_PER_ROUND } from '@platform/contracts/dist/casting-faces';
import { ApiError } from '@platform/contracts/dist/client';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, keys } from '@/features/video-studio/api';
import { useModelViews } from '@/features/video-studio/hooks';
import {
  defaultModel,
  isBeingMade,
  isUnfinished,
  POLL_MS,
  type FrameRef,
} from '@/features/video-studio/logic';
import { AnswerLost, runTwoStep, type RunAnswer } from '@/features/video-studio/spend';
import { useJobDetails } from '@/features/video-studio/TakesGrid';
import { useSession } from '@/lib/session/provider';
import { actorKeys } from './api';

export type DrawnKind = 'face' | 'body';

/** The pictures of one press, in the order in which they are drawn. */
export interface Round {
  kind: DrawnKind;
  queuedAt: string;
  jobs: AiJobSummary[];
}

/** Failed and running jobs stand between the finished ones. */
const JOBS_READ = 40;

const whileUnfinished = (items: readonly AiJobSummary[] | undefined) =>
  items?.some(({ status }) => isUnfinished(status)) ? POLL_MS : false;

/** The frames of the whole series: for «Из кадров» and for the cards. */
export const framesQuery = (projectId: string) =>
  queryOptions({
    queryKey: actorKeys.takes(projectId),
    queryFn: ({ signal }) =>
      api.ai.listJobs(
        { query: { projectId, taskType: ['IMAGE_GENERATION', 'CHARACTER_SHEET'], limit: JOBS_READ } },
        { signal },
      ),
    refetchInterval: (query) => whileUnfinished(query.state.data?.items),
  });

/**
 * One press makes its jobs at one moment. Faces come in fours and nothing else of an actor does. The newest round first.
 * `isCut`: the list goes on, so its last round may have lost some of its jobs, and nobody can tell what it is.
 */
export function roundsOf(jobs: readonly AiJobSummary[], isCut = false): Round[] {
  const rounds = new Map<string, AiJobSummary[]>();
  for (const job of jobs) {
    const press = `${job.queuedAt} ${job.characterId}`;
    rounds.set(press, [...(rounds.get(press) ?? []), job]);
  }
  return [...rounds.values()]
    .slice(0, isCut ? -1 : undefined)
    .map((own): Round => ({
      kind: own.length === FACES_PER_ROUND ? 'face' : 'body',
      queuedAt: own[0]!.queuedAt,
      jobs: own.sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => Date.parse(b.queuedAt) - Date.parse(a.queuedAt));
}

export const isDrawing = (round: Round): boolean => round.jobs.some(({ status }) => isBeingMade(status));

/** The moment of its last picture. */
const endOf = ({ jobs }: Round): number =>
  Math.max(...jobs.map(({ finishedAt, queuedAt }) => Date.parse(finishedAt ?? queuedAt)));

/** What stands there to choose from. */
export interface Choice {
  /** The newest press. */
  round: Round | null;
  /** Finished pictures of the presses before it: «Ещё 4» takes nothing away, also when it gives nothing. */
  earlier: readonly AiJobSummary[];
}
/** Two presses back. Older ones stand under «Из кадров». */
const EARLIER_SHOWN = 8;

/**
 * The pictures that wait for a choice. `rounds` are of one kind, the newest first. A round that was over before the last photo
 * was saved (`decidedAt`) is decided; one that was still being drawn at that moment is not: nobody had seen it. The dialog and
 * the card of the page both ask here, so the card never promises faces that the dialog does not show.
 */
export function choiceOf(rounds: readonly Round[], decidedAt: number): Choice {
  const [round = null, ...older] = rounds.filter((one) => isDrawing(one) || endOf(one) > decidedAt);
  const earlier = older.flatMap(({ jobs }) => jobs.filter(({ status }) => status === 'SUCCEEDED'));
  return { round, earlier: earlier.slice(0, EARLIER_SHOWN) };
}

const readyOf = ({ round, earlier }: Choice): readonly AiJobSummary[] => [
  ...(round?.jobs.filter(({ status }) => status === 'SUCCEEDED') ?? []),
  ...earlier,
];
/** There is something to look at: a picture, or a place where one is being drawn. */
export const hasPictures = (choice: Choice): boolean =>
  readyOf(choice).length > 0 || (choice.round !== null && isDrawing(choice.round));

export type Trouble = 'busy' | 'memory' | 'off' | 'refused' | 'other';

function troubleOf({ status, errorClass, errorMessage }: AiJobSummary): Trouble {
  const message = errorMessage ?? '';
  if (status === 'REJECTED_SAFETY') return 'refused';
  if (/GPU занята|GPU lock/i.test(message)) return 'busy';
  if (/видеопамят|out of memory/i.test(message)) return 'memory';
  if (/не запущен|not running|refused/i.test(message) || errorClass === 'TRANSIENT') return 'off';
  return 'other';
}

/** Why nothing is drawn right now. Null while a picture is being made or simply waits for its turn. */
export function waitOf({ jobs }: Round): Trouble | null {
  if (jobs.some(({ status }) => status === 'RUNNING' || status === 'SUBMITTING')) return null;
  const waiting = jobs.find(({ status, errorClass }) => isBeingMade(status) && errorClass !== null);
  return waiting ? troubleOf(waiting) : null;
}

/** Why a finished round has no picture. Null when it has one, or when the person stopped it. */
export function failureOfRound({ jobs }: Round): Trouble | null {
  if (jobs.some(({ status }) => status === 'SUCCEEDED')) return null;
  const failed = jobs.find(({ status }) => status !== 'CANCELLED');
  return failed ? troubleOf(failed) : null;
}

/**
 * The key of a press follows from the newest picture that the actor has. A second press, another tab and another try after a
 * lost answer thus carry one key, and the server starts the four pictures of a key once. It wants the form of a v4 id.
 */
export const startKeyOf = (id: string): string => `${id.slice(0, 14)}4${id.slice(15)}`;

/** The order was not started. `blocker` is the reason of the server; without one the pictures would have had a price. */
export class NotDrawn extends Error {
  override readonly name = 'NotDrawn';
  constructor(readonly blocker: AiBlocker | null) {
    super(blocker?.code ?? 'NOT_FREE');
  }
}
/** Nobody knows whether this press or an earlier one has started the pictures: the list says it. */
const isUnclear = (error: unknown): boolean =>
  error instanceof AnswerLost || (error instanceof ApiError && error.is('IDEMPOTENCY_CONFLICT'));

export type DrawState = 'none' | 'loading' | 'ready' | 'off' | 'missing' | 'silent';
/** One picture as it is ordered. */
export type PictureOrder = AiJobItem['input'];

/**
 * `decidedAt`: when the last photo of each kind was saved. `savedJobs`: the jobs that made the photos of the actor, to know which
 * face a full height shows.
 */
export function useDrawing(
  projectId: string,
  actorId: string | null,
  decidedAt: Readonly<Record<DrawnKind, number>>,
  savedJobs: readonly string[],
) {
  const client = useQueryClient();
  const { can } = useSession();
  const mayDraw = can('studio.generate');
  const models = useModelViews('IMAGE_GENERATION', projectId);
  const model = defaultModel(models.views);
  const state: DrawState = !mayDraw
    ? 'none'
    : models.loading
      ? 'loading'
      : model?.available
        ? 'ready'
        : models.error
          ? 'silent'
          : model?.runtimeDown
            ? 'off'
            : 'missing';

  const read = (id: string) => ({
    queryKey: actorKeys.drawn(id),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.ai.listJobs(
        { query: { projectId, characterId: id, taskType: ['IMAGE_GENERATION'], limit: JOBS_READ } },
        { signal },
      ),
  });
  const list = useQuery({
    ...read(actorId ?? ''),
    enabled: mayDraw && actorId !== null,
    // Somebody comes back to see what is ready.
    staleTime: 0,
    refetchInterval: (query) => whileUnfinished(query.state.data?.items),
  });
  const isCut = Boolean(list.data?.nextCursor);
  const rounds = roundsOf(list.data?.items ?? [], isCut);
  const newestId = rounds[0]?.jobs.at(-1)?.id;
  const choices = (kind: DrawnKind): Choice =>
    choiceOf(
      rounds.filter((round) => round.kind === kind),
      decidedAt[kind],
    );
  const [face, body] = [choices('face'), choices('body')];

  const done = [
    ...new Set([
      ...[face, body].flatMap((choice) => readyOf(choice).map(({ id }) => id)),
      ...(mayDraw ? savedJobs : []),
    ]),
  ];
  const details = new Map(useJobDetails(done).map((query, index) => [done[index]!, query]));
  /** Undefined while the answer is on its way, null when there is no picture to show. */
  const pictureOf = (jobId: string): FrameRef | null | undefined => {
    const query = details.get(jobId);
    if (query?.isPending) return undefined;
    const asset = query?.data?.results.find((result) => result.asset?.kind === 'IMAGE')?.asset;
    return asset
      ? { assetId: asset.id, thumbnailUrl: asset.thumbnailUrl, name: asset.originalFilename }
      : null;
  };
  /** The face that a finished picture of the full height was drawn from. A frame of a scene has other pictures too. */
  const drawnFrom = (jobId: string): string | null => {
    const references = (details.get(jobId)?.data?.input as PictureOrder | undefined)?.references ?? [];
    const [only] = references;
    return references.length === 1 && only!.kind === 'FACE_FRONT' ? only!.assetId : null;
  };
  /** The same for a photo of the actor. Null: an uploaded one, or not read yet. */
  const faceOf = (assetId: string): string | null => {
    const jobId = done.find((id) =>
      details.get(id)?.data?.results.some((result) => result.asset?.id === assetId),
    );
    return jobId === undefined ? null : drawnFrom(jobId);
  };

  /** Starts one round. Throws `NotDrawn`, or the error of the server. */
  const order = async (id: string, pictures: readonly PictureOrder[]): Promise<void> => {
    if (!model?.available) throw new NotDrawn(null);
    const { modelId } = model;
    const items = pictures.map((input): AiJobItem => ({
      taskType: 'IMAGE_GENERATION',
      target: { projectId, characterId: id },
      input,
      modelId,
    }));
    const startKey = startKeyOf(newestId ?? id);
    try {
      const answer = await runTwoStep(
        async ({ estimateToken, idempotencyKey }) =>
          (await api.ai.createJobs({
            body: { items, costCapMicrosUsd: 1, ...(estimateToken ? { estimateToken } : {}) },
            idempotencyKey: estimateToken ? startKey : idempotencyKey,
          })) as RunAnswer,
        // Only pictures without a price are drawn here.
        { pending: { current: null }, confirm: () => Promise.resolve(false) },
      );
      if (answer.kind !== 'started')
        throw new NotDrawn(answer.kind === 'blocked' ? (answer.estimate.blockers[0] ?? null) : null);
      // The empty places stand there at once, not after the next reading.
      client.setQueryData<Awaited<ReturnType<typeof api.ai.listJobs>>>(actorKeys.drawn(id), (now) => ({
        ...(now ?? { nextCursor: null }),
        items: [
          ...answer.jobs,
          ...(now?.items ?? []).filter((job) => !answer.jobs.some((own) => own.id === job.id)),
        ],
      }));
    } catch (error) {
      if (!isUnclear(error)) throw error;
      const { items: found } = await client.fetchQuery({ ...read(id), staleTime: 0 });
      if (!roundsOf(found).some(isDrawing)) throw error;
    }
    void client.invalidateQueries({ queryKey: actorKeys.drawn(id) });
    void client.invalidateQueries({ queryKey: actorKeys.takes(projectId) });
  };

  /** The last picture first: otherwise the next one starts as soon as the running one stops. */
  const cancel = async (round: Round): Promise<void> => {
    try {
      for (const { id, status, cancelRequestedAt } of [...round.jobs].reverse())
        if (isBeingMade(status) && !cancelRequestedAt)
          await api.ai.cancelJob({ params: { jobId: id }, body: {} }).catch((error: unknown) => {
            // It is finished already.
            if (!(error instanceof ApiError && error.is('INVALID_STATE'))) throw error;
          });
    } finally {
      await list.refetch();
    }
  };

  return {
    state,
    recheck: models.refetch,
    face,
    body,
    /** The order of the passports. With a full list nobody knows the number of rounds, so the newest id gives one. */
    nextRound: isCut
      ? parseInt(newestId!.slice(-6), 16)
      : rounds.filter(({ kind }) => kind === 'face').length,
    /** Known, or nothing was ever drawn. Before that a press could order a second round. */
    isKnown: actorId === null || !mayDraw || list.isFetched,
    pictureOf,
    drawnFrom,
    faceOf,
    order,
    cancel,
    /** A signed link lives for an hour. */
    readAgain: (jobId: string) => void client.invalidateQueries({ queryKey: keys.job(jobId) }),
  };
}
export type Drawing = ReturnType<typeof useDrawing>;

/** For the cards of the page: whose faces are being drawn, and whose are ready to choose from. */
export function useDrawnFaces(projectId: string, enabled: boolean): ReadonlyMap<string, 'drawing' | 'ready'> {
  const { can } = useSession();
  const { data } = useQuery({ ...framesQuery(projectId), enabled: enabled && can('studio.generate') });
  const faces = new Map<string, Round[]>();
  for (const round of roundsOf(data?.items ?? [], Boolean(data?.nextCursor))) {
    const actorId = round.jobs[0]!.characterId;
    if (round.kind === 'face' && actorId) faces.set(actorId, [...(faces.get(actorId) ?? []), round]);
  }
  const found = new Map<string, 'drawing' | 'ready'>();
  for (const [actorId, rounds] of faces) {
    // Only actors without a photo have a card that asks for one, so nothing was decided yet.
    const choice = choiceOf(rounds, 0);
    if (hasPictures(choice))
      found.set(actorId, choice.round && isDrawing(choice.round) ? 'drawing' : 'ready');
  }
  return found;
}
