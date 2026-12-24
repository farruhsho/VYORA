/**
 * Pure rules of the card «Фильм» (docs/design/ONE_PROMPT.md 4): what it says and offers, from the film of the server, the
 * shots of the board and the last refusal. No React and no network here.
 */
import type { FilmNote, MediaEpisode, RenderFilm, RenderJob, Shot } from '@platform/contracts';
import { ApiError } from '@platform/contracts/dist/client';
import { modelOf } from '@/features/video-studio/autoModel';
import {
  cloudSecondsOf,
  cloudValuesOf,
  listPriceOf,
  type HappyWanResolution,
} from '@/features/video-studio/cloud';
import type { ModelView } from '@/features/video-studio/logic';
import { isScreensKey, type ScreensKey } from './messages';

/** A message of the `studioScreens` namespace with its values. */
export interface Words {
  key: ScreensKey;
  values?: Record<string, string | number>;
}

/** «2.3 и 4.1» in the language of the person. */
export type ListWords = (parts: readonly string[]) => string;

// ---- the state -----------------------------------------------------------------------------------------

/** `gone`: it was finished, and its file was removed since. */
export type FilmPhase =
  'none' | 'queued' | 'running' | 'stopping' | 'ready' | 'gone' | 'cancelled' | 'failed';

export const fileOf = (job: RenderJob | null): string | null => job?.outputs[0]?.assetId ?? null;

export function phaseOf(job: RenderJob | null): FilmPhase {
  if (!job) return 'none';
  switch (job.status) {
    case 'QUEUED':
      return job.cancelRequestedAt ? 'stopping' : 'queued';
    case 'RUNNING':
      return job.cancelRequestedAt ? 'stopping' : 'running';
    case 'SUCCEEDED':
      return fileOf(job) ? 'ready' : 'gone';
    case 'CANCELLED':
      return 'cancelled';
    case 'FAILED':
      return 'failed';
  }
}

/** The film waits or runs, so its state is asked for again and again. */
export const isUnderWay = (job: RenderJob | null | undefined): boolean =>
  job?.status === 'QUEUED' || job?.status === 'RUNNING';

/** `join` and `again` ask for a film of the takes of now, `retry` for the same one once more. */
export type FilmAction = 'join' | 'again' | 'retry' | 'watch';

/** The one main button of the card. Null while the film is on its way. */
export function actionOf(job: RenderJob | null, refusal: FilmRefusal | null = null): FilmAction | null {
  const isOutdated = job?.film?.isOutdated === true;
  switch (phaseOf(job)) {
    case 'none':
    case 'cancelled':
      return 'join';
    case 'gone':
      return 'again';
    case 'ready':
      return isOutdated ? 'again' : 'watch';
    case 'failed':
      // The same takes are no help when others are chosen, or when the server cannot read their plan any more.
      return isOutdated || !job?.film || refusal !== null ? 'again' : 'retry';
    case 'queued':
    case 'running':
      // Asking for the other takes stops the film that is on its way.
      return isOutdated ? 'again' : null;
    case 'stopping':
      return null;
  }
}

export function actionWords(action: FilmAction, isAllTaken: boolean): ScreensKey {
  if (action === 'join') return isAllTaken ? 'film.join' : 'film.joinSome';
  return `film.${action}`;
}

// ---- what went wrong -------------------------------------------------------------------------------------

const SHOT_IN_TEXT = /Shot (\d+\.\d+)/;
const FREE_IN_TEXT = /Free (\d+) GB/;

/** Why the film failed. The number is only in the English message of the server. */
export function errorWords(job: Pick<RenderJob, 'errorCode' | 'errorMessage'>): Words {
  const text = job.errorMessage ?? '';
  const shot = SHOT_IN_TEXT.exec(text)?.[1];
  const free = FREE_IN_TEXT.exec(text)?.[1];
  switch (job.errorCode) {
    case 'DISK_FULL':
      return free ? { key: 'film.error.DISK_FULL', values: { n: free } } : { key: 'film.error.diskFull' };
    case 'MEMORY_LOW':
      return { key: 'film.error.MEMORY_LOW' };
    case 'TAKE_NOT_READABLE':
    case 'TAKE_BLACK':
      if (shot) return { key: `film.error.${job.errorCode}`, values: { n: shot } };
      break;
  }
  return { key: 'film.error.other' };
}

/** `details.currentState` of a refused request: `CODE` or `CODE:argument`. */
export interface FilmRefusal {
  code: string;
  argument: string | null;
}

export function refusalOf(error: unknown): FilmRefusal | null {
  if (!(error instanceof ApiError) || error.code !== 'INVALID_STATE') return null;
  const state = (error.details as { currentState?: unknown } | null | undefined)?.currentState;
  if (typeof state !== 'string') return null;
  const colon = state.indexOf(':');
  return colon === -1
    ? { code: state, argument: null }
    : { code: state.slice(0, colon), argument: state.slice(colon + 1) };
}

const STATUSES: readonly string[] = [
  'QUEUED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
] satisfies RenderJob['status'][];

/** The film went on in the meantime, for example it ended just before «Отменить»: its new state is the answer. */
export const isStatus = ({ code }: FilmRefusal): boolean => STATUSES.includes(code);

const partsOf = ({ argument }: FilmRefusal): string[] => argument?.split(',').filter(Boolean) ?? [];

export function refusalWords(refusal: FilmRefusal, list: ListWords): Words {
  const key = `film.refused.${refusal.code}`;
  if (!isScreensKey(key)) return { key: 'film.refused.other' };
  const parts = partsOf(refusal);
  return { key, values: { value: refusal.argument ?? '', list: list(parts), n: parts.length } };
}

const numberOf = (shot: Pick<Shot, 'sceneNumber' | 'shotNumber'>): string =>
  `${shot.sceneNumber}.${shot.shotNumber}`;

/** The shot that has to be opened before the film can go on. */
export function faultyShot(
  job: RenderJob | null,
  refusal: FilmRefusal | null,
  shots: readonly Shot[],
): Shot | null {
  const inText = job?.status === 'FAILED' ? SHOT_IN_TEXT.exec(job.errorMessage ?? '')?.[1] : undefined;
  const numbers = refusal ? partsOf(refusal) : inText ? [inText] : [];
  return shots.find((shot) => numbers.includes(numberOf(shot))) ?? null;
}

// ---- what the film lacks ----------------------------------------------------------------------------------

export interface FilmGaps {
  /** Numbers of scenes without a shot. */
  scenes: string[];
  /** «2.3»: shots that are not on the board, or have no take. */
  shots: string[];
  /** The first of them that stands on the board. */
  first: Shot | null;
  /** Something that the film lacks was shot since: a new film would show it. */
  hasNew: boolean;
}

/** What the film was made without, as far as it is still missing today. */
export function gapsOf(
  film: Pick<RenderFilm, 'missing' | 'skippedShotIds'>,
  shots: readonly Shot[],
  isTaken: (shot: Shot) => boolean,
  /** `removedFromBoard` of the script: nobody misses what a person took away. */
  removed: readonly string[],
): FilmGaps {
  const lost = film.missing.filter(
    ({ sceneNumber, shotNumber }) =>
      !removed.includes(`${sceneNumber}`) && !removed.includes(`${sceneNumber}.${shotNumber}`),
  );
  const isPart = (shot: Shot) =>
    film.skippedShotIds.includes(shot.id) ||
    lost.some(
      ({ sceneNumber, shotNumber }) =>
        shot.sceneNumber === sceneNumber && (shotNumber === null || shot.shotNumber === shotNumber),
    );
  const there = shots.filter(isPart);
  const untaken = there.filter((shot) => !isTaken(shot));
  const absent = lost.flatMap(({ sceneNumber, shotNumber }) =>
    shotNumber === null || there.some((shot) => numberOf(shot) === `${sceneNumber}.${shotNumber}`)
      ? []
      : [{ sceneNumber, shotNumber }],
  );
  const parts = [...untaken, ...absent].sort(
    (a, b) => a.sceneNumber - b.sceneNumber || a.shotNumber - b.shotNumber,
  );
  return {
    scenes: lost
      .filter(
        ({ sceneNumber, shotNumber }) =>
          shotNumber === null && !there.some((shot) => shot.sceneNumber === sceneNumber),
      )
      .map(({ sceneNumber }) => `${sceneNumber}`),
    shots: parts.map(numberOf),
    first: untaken[0] ?? null,
    hasNew: untaken.length < there.length,
  };
}

/** Why the takes of the film are not those of now. The server says only that they differ. */
export function outdatedWords(
  film: Pick<RenderFilm, 'takes'>,
  shots: readonly Shot[],
  { hasNew }: FilmGaps,
): ScreensKey {
  if (hasNew) return 'film.newShots';
  const isOther = film.takes.some(({ shotId, resultId }) => {
    const chosen = shots.find(({ id }) => id === shotId)?.selectedTake;
    return chosen != null && chosen.result.id !== resultId;
  });
  return isOther ? 'film.outdated' : 'film.changed';
}

/** Viewers get at least 720 pixels across (BR-1010). The server checks it too. */
const MIN_WIDTH = 720;

/** The quality with that width: the cheapest one for viewers. */
export const VIEWER_QUALITY: HappyWanResolution = '720p';

export const isSmallFilm = (film: Pick<RenderFilm, 'width'>): boolean => film.width < MIN_WIDTH;

const widthOf = (shot: Shot): number | null => shot.selectedTake?.result.asset?.width ?? null;
const isSmallShot = (shot: Shot): boolean => (widthOf(shot) ?? MIN_WIDTH) < MIN_WIDTH;

/** The shots whose chosen take is too small for viewers. */
export const smallShotsOf = (shots: readonly Shot[]): Shot[] => shots.filter(isSmallShot);

/** «Шот 1.1 снят в 480p», when the rest of the film is larger. */
export function smallWords(small: readonly Shot[], list: ListWords): Words | null {
  if (small.length === 0) return null;
  const p = Math.min(...small.map((shot) => widthOf(shot)!));
  return { key: 'film.smallShots', values: { list: list(small.map(numberOf)), n: small.length, p } };
}

/** A small film is shot again shot by shot: the shot after `now`, once that one has a take for viewers. */
export function nextSmallShot(
  job: RenderJob | null | undefined,
  shots: readonly Shot[],
  now: Shot | null | undefined,
): Shot | null {
  if (!now || !job?.film || !isSmallFilm(job.film) || isSmallShot(now)) return null;
  return smallShotsOf(shots).find(({ id }) => id !== now.id) ?? null;
}

/**
 * What one take for viewers of each of these shots costs by the price list, with the model that its form opens with. Null
 * when a price is not known, and when a free model would make a take: then there is no quality to choose either.
 */
export function viewerPriceOf(
  views: readonly ModelView[],
  shots: readonly Shot[],
  lastUsedId: string | null,
  now = Date.now(),
): number | null {
  let sum = 0;
  for (const shot of shots) {
    const model = modelOf(views, shot.selectedModelId, lastUsedId, now);
    const seconds = cloudValuesOf(shot.settings)?.seconds ?? cloudSecondsOf(shot.durationMs);
    const price = model?.cloud
      ? listPriceOf(model.pricing, { resolution: VIEWER_QUALITY, seconds, takes: 1 }, now)
      : null;
    if (price === null) return null;
    sum += price;
  }
  return sum;
}

/** Why a finished film cannot be the video of its episode. Null when it can, or when it lacks a part, which is said already. */
export function whyNotEpisodeVideo(film: RenderFilm): Words | null {
  if (film.canBeEpisodeVideo || film.missing.length > 0 || film.skippedShotIds.length > 0) return null;
  return isSmallFilm(film)
    ? { key: 'film.small', values: { p: film.width, need: MIN_WIDTH } }
    : { key: 'film.silent' };
}

/** The hints of the server, each with its shots. */
export function notesOf(
  film: Pick<RenderFilm, 'notes'>,
  shots: readonly Shot[],
): { code: FilmNote['code']; shots: string[] }[] {
  const notes = new Map<FilmNote['code'], string[]>();
  for (const { code, shotId } of film.notes) {
    const shot = shots.find(({ id }) => id === shotId);
    if (shot) notes.set(code, [...(notes.get(code) ?? []), numberOf(shot)]);
  }
  return [...notes].map(([code, own]) => ({ code, shots: own }));
}

// ---- the video of the episode ------------------------------------------------------------------------------

/** Shots of the film whose take nobody has chosen: the server took the newest one. */
export const unchosenOf = (
  film: Pick<RenderFilm, 'takes'>,
  shots: readonly Shot[],
): { shot: Shot; number: string; resultId: string }[] =>
  film.takes.flatMap(({ shotId, resultId }) => {
    const shot = shots.find(({ id }) => id === shotId);
    return shot && shot.selectedTake?.result.id !== resultId
      ? [{ shot, number: numberOf(shot), resultId }]
      : [];
  });

type EpisodeVideo = MediaEpisode['videoAssets'][number];
const isInUse = ({ status }: EpisodeVideo): boolean => status !== 'FAILED' && status !== 'SUPERSEDED';

/** The episode has a video, or one is being prepared: another one would take its place. */
export const hasVideo = (media: Pick<MediaEpisode, 'videoAssets'>): boolean =>
  media.videoAssets.some(isInUse);

export const isVideoOf = (media: Pick<MediaEpisode, 'videoAssets'>, assetId: string): boolean =>
  media.videoAssets.some((video) => video.sourceAssetId === assetId && isInUse(video));

// ---- the time -------------------------------------------------------------------------------------------------

/** Seconds of work for one second of film, measured on this kind of computer: 1080p takes twice as long as 720p. */
const WORK = { usual: 1.125, large: 2.25 } as const;
const LARGE_WIDTH = 1040;

/** «около 2 минут» for the shots that go into the film. The largest take counts, so it is rather ready earlier than later. */
export function minutesOf(shots: readonly Pick<Shot, 'durationMs' | 'selectedTake'>[]): number {
  const isLarge = shots.some((shot) => (shot.selectedTake?.result.asset?.width ?? 0) >= LARGE_WIDTH);
  const seconds = shots.reduce((sum, { durationMs }) => sum + durationMs, 0) / 1000;
  return Math.max(1, Math.ceil((seconds * WORK[isLarge ? 'large' : 'usual']) / 60));
}
