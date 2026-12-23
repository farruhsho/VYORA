import type { FilmNote, RenderFilm } from '@platform/contracts';
import { contentHash } from '../../../kernel/util/canonical-json';
import type { StoredFile } from '../../media/media-assets.service';
import type { ScriptBoard } from './script-board';

/**
 * What a film is made of: which takes, in which order and size, what is cut from their edges and how loud each one is.
 * Pure calculation, so equal takes always give the same film and every rule can be tested without a video.
 */

/** Raise it when the graphs of ffmpeg change: equal takes give another film then. */
export const PIPELINE = 1;
export const FPS = 24;
export const SAMPLE_RATE = 48_000;
/** 24 frames and 48 kHz divide without a rest, so sound and picture are cut at exactly the same place. */
export const SAMPLES_PER_FRAME = SAMPLE_RATE / FPS;
export const MAX_SHOTS = 60;
export const MAX_FILM_MS = 10 * 60_000;

/** The sizes HappyWan films in, from large to small. `from` is the shorter side of a take that still belongs here. */
export const FILM_SIZES = [
  { width: 1080, height: 1920, from: 1040, maxRateMbit: 25 },
  { width: 720, height: 1280, from: 700, maxRateMbit: 12 },
  { width: 480, height: 854, from: 0, maxRateMbit: 6 },
] as const;
type FilmSize = (typeof FILM_SIZES)[number];
/** A take below this is not good enough for a FINAL film. */
const MIN_FINAL_SIDE = 700;
/** A shape that differs this little is enlarged and cropped. Any other gets black bars. */
const SHAPE_TOLERANCE = 0.05;

// ---- the plan: what is asked for ----------------------------------------------------------------

export interface PlanTake {
  resultId: string;
  createdAt: Date;
  /** The job ended well, safety did not block it and its file passed the checks. */
  isUsable: boolean;
  assetId: string | null;
  sha256: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  rightsType: string | null;
  /** Made by ComfyUI on this computer: no sound of its own, and restless first and last frames. */
  isLocalModel: boolean;
}
export interface PlanShot {
  id: string;
  shotNumber: number;
  selectedResultId: string | null;
  /** Video takes, in any order. */
  takes: readonly PlanTake[];
}
export interface PlanScene {
  id: string;
  sceneNumber: number;
  createdAt: Date;
  isOfReplacedScript: boolean;
  shots: readonly PlanShot[];
}
/** Everything that a film of an episode can be made of, and what the approved script asks for. */
export interface PlanBoard {
  scenes: readonly PlanScene[];
  script: ScriptBoard;
}

/** «2.3»: how people call a shot. */
export interface ShotNumber {
  sceneNumber: number;
  shotNumber: number;
}
export interface ShotRef extends ShotNumber {
  shotId: string;
}
/** What nobody can film yet, because it is not on the board: a scene without a shot, or one shot of the script. */
export type MissingPart = RenderFilm['missing'][number];
export interface FilmTake extends ShotRef {
  sceneId: string;
  resultId: string;
  assetId: string;
  sha256: string;
  /** RECIPE: the takes of the local model lose 8 frames at each end. MEASURED: only empty frames go. */
  trim: 'MEASURED' | 'RECIPE';
  /** COVER fills the picture, PAD puts black bars around another shape. */
  fit: 'COVER' | 'PAD';
}
export interface SkippedShot extends ShotRef {
  reason: 'NO_TAKE' | 'NOT_USABLE';
}

/** `render_jobs.params` of a film. Frozen when it is asked for, so choosing another take later changes nothing in it. */
export interface FilmParams {
  /** The episode. */
  targetId: string;
  quality: 'PREVIEW' | 'FINAL';
  pipeline: number;
  fps: number;
  width: number;
  height: number;
  targetLufs: number;
  takes: FilmTake[];
  skipped: SkippedShot[];
  missing: MissingPart[];
  /** The files of a film that is just being stored. A killed process leaves them there, and nothing else names them. */
  stored?: Pick<StoredFile, 'id' | 'ref' | 'facts'>;
  /** Written with the result. */
  report?: FilmReport;
}

/** Null for a row that is not a film, or whose plan nobody can read. */
export function filmParamsOf(params: unknown): FilmParams | null {
  const film = params as Partial<FilmParams> | null;
  return film?.pipeline && film.takes && film.skipped && film.missing ? (film as FilmParams) : null;
}

export interface FilmPlan {
  size: FilmSize;
  takes: FilmTake[];
  skipped: SkippedShot[];
  missing: MissingPart[];
  /** Every scene of the script is on the board, and every shot has a take. */
  isComplete: boolean;
  /** Shots for which FINAL says no, each once: not on the board, without a take, not chosen, too small or of another shape. */
  notFinal: ShotNumber[];
  /** Shots whose take has other rights than the rest. One film has one rights record. */
  otherRights: ShotRef[];
  /** Length before anything is cut from the edges. */
  durationMs: number;
}

/** Null when there is not one take to show. */
export function planFilm({ scenes: all, script }: PlanBoard): FilmPlan | null {
  const scenes = all.filter((scene) => !scene.isOfReplacedScript);
  const chosen: { ref: ShotRef & { sceneId: string }; take: ReadyTake; isChosen: boolean }[] = [];
  const skipped: SkippedShot[] = [];
  for (const { scene, shot } of inOrderOfTheScript(scenes)) {
    const ref = { shotId: shot.id, sceneNumber: scene.sceneNumber, shotNumber: shot.shotNumber };
    const found = takeOf(shot);
    if (typeof found === 'string') skipped.push({ ...ref, reason: found });
    else {
      const isChosen = found.resultId === shot.selectedResultId;
      chosen.push({ ref: { ...ref, sceneId: scene.id }, take: found, isChosen });
    }
  }
  if (chosen.length === 0) return null;

  const size = sizeOf(chosen.map(({ take }) => take));
  const takes = chosen.map(({ ref, take }): FilmTake => ({
    ...ref,
    resultId: take.resultId,
    assetId: take.assetId,
    sha256: take.sha256,
    trim: take.isLocalModel ? 'RECIPE' : 'MEASURED',
    fit: hasShapeOf(take, size) ? 'COVER' : 'PAD',
  }));
  const { missing, hasEveryScene } = missingOf(scenes, script);
  const isNotFinal = ({ take, isChosen }: (typeof chosen)[number], index: number) =>
    !isChosen || takes[index]!.fit === 'PAD' || Math.min(take.width, take.height) < MIN_FINAL_SIDE;
  return {
    size,
    takes,
    skipped,
    missing,
    isComplete: hasEveryScene && missing.length === 0 && skipped.length === 0,
    notFinal: [...skipped, ...missing.filter(isShot), ...chosen.filter(isNotFinal).map(({ ref }) => ref)]
      .map(({ sceneNumber, shotNumber }) => ({ sceneNumber, shotNumber }))
      .sort(byNumber),
    otherRights: chosen.filter(({ take }) => take.rightsType !== 'ORIGINAL_AI').map(({ ref }) => ref),
    durationMs: chosen.reduce((sum, { take }) => sum + (take.durationMs ?? 0), 0),
  };
}

/** Equal takes in the same order and size are the same film, whoever asks for it and with which quality. */
export const filmHash = (
  film: Pick<FilmParams, 'pipeline' | 'fps' | 'width' | 'height' | 'targetLufs' | 'takes'>,
): string =>
  contentHash({
    pipeline: film.pipeline,
    fps: film.fps,
    width: film.width,
    height: film.height,
    targetLufs: film.targetLufs,
    takes: film.takes.map(({ shotId, sha256, trim, fit }) => ({ shotId, sha256, trim, fit })),
  });

/** «2.3», or «2» for a whole scene. */
export const nameOf = ({ sceneNumber, shotNumber }: MissingPart): string =>
  shotNumber === null ? String(sceneNumber) : `${sceneNumber}.${shotNumber}`;
export const isShot = (part: MissingPart): part is ShotNumber => part.shotNumber !== null;
const byNumber = (a: MissingPart, b: MissingPart): number =>
  a.sceneNumber - b.sceneNumber || (a.shotNumber ?? 0) - (b.shotNumber ?? 0);

type ReadyTake = PlanTake & { assetId: string; sha256: string; width: number; height: number };

function missingOf(
  scenes: readonly PlanScene[],
  script: ScriptBoard,
): { missing: MissingPart[]; hasEveryScene: boolean } {
  const onBoard = new Map(scenes.map(({ sceneNumber, shots }) => [sceneNumber, shots]));
  const empty = scenes.filter(
    ({ sceneNumber, shots }) => shots.length === 0 && !script.nothingToFilm.includes(sceneNumber),
  );
  const absent = script.scenes.filter(({ sceneNumber }) => !onBoard.has(sceneNumber));
  const shots = script.scenes.flatMap(({ sceneNumber, shots: count }) => {
    const there = onBoard.get(sceneNumber) ?? [];
    // Without any shot the scene itself is what is missing.
    if (there.length === 0) return [];
    return Array.from({ length: count }, (_, index) => ({ sceneNumber, shotNumber: index + 1 })).filter(
      ({ shotNumber }) => !there.some((shot) => shot.shotNumber === shotNumber),
    );
  });
  const whole = [...empty, ...(script.isBinding ? absent : [])];
  const missing: MissingPart[] = [
    ...whole.map(({ sceneNumber }) => ({ sceneNumber, shotNumber: null })),
    ...(script.isBinding ? shots : []),
  ];
  return { missing: missing.sort(byNumber), hasEveryScene: absent.length === 0 };
}

/** The order of `ShotsService.list`. */
function inOrderOfTheScript(scenes: readonly PlanScene[]): { scene: PlanScene; shot: PlanShot }[] {
  return [...scenes]
    .sort(
      (a, b) =>
        a.sceneNumber - b.sceneNumber ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        (a.id < b.id ? -1 : 1),
    )
    .flatMap((scene) =>
      [...scene.shots]
        .sort((a, b) => a.shotNumber - b.shotNumber)
        .map((shot) => ({
          scene,
          shot,
        })),
    );
}

/** The chosen take, otherwise the newest finished one. A chosen take that cannot be used is not replaced in silence. */
function takeOf(shot: PlanShot): ReadyTake | 'NO_TAKE' | 'NOT_USABLE' {
  if (shot.selectedResultId !== null) {
    const chosen = shot.takes.find(({ resultId }) => resultId === shot.selectedResultId);
    return chosen && isReady(chosen) ? chosen : 'NOT_USABLE';
  }
  const [newest] = shot.takes
    .filter(isReady)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.resultId < b.resultId ? 1 : -1));
  return newest ?? 'NO_TAKE';
}

const isReady = (take: PlanTake): take is ReadyTake =>
  take.isUsable && take.assetId !== null && take.sha256 !== null && !!take.width && !!take.height;

/** The size most takes have. When two are equally frequent, the larger one: nothing sharp becomes smaller. */
function sizeOf(takes: readonly ReadyTake[]): FilmSize {
  const count = (size: FilmSize) => takes.filter((take) => sizeOfTake(take) === size).length;
  return FILM_SIZES.reduce((best, size) => (count(size) > count(best) ? size : best));
}
const sizeOfTake = ({ width, height }: ReadyTake): FilmSize =>
  FILM_SIZES.find(({ from }) => Math.min(width, height) >= from)!;

const hasShapeOf = (take: ReadyTake, size: FilmSize): boolean =>
  Math.abs(take.width / take.height / (size.width / size.height) - 1) <= SHAPE_TOLERANCE;

// ---- the calculation: what was measured in the takes --------------------------------------------

/** Frames of a take, from the first to the one behind the last. */
export interface FrameRange {
  from: number;
  to: number;
}
export interface TakeMeasure {
  frames: number;
  /** Average brightness of each frame, 16 black to 235 white. */
  light: number[];
  /** Level of each frame in dBFS, `-Infinity` for digital silence. Null: the take has no sound track. */
  sound: number[] | null;
  black: FrameRange[];
  /** Stretches of identical frames, with the first frame of each. */
  still: FrameRange[];
  /** Null: no sound track, or nothing in it that could be measured. */
  lufs: number | null;
  peakDb: number | null;
}
/** What one take gives to the film. */
export interface FilmPart {
  /** First kept frame, and the frame behind the last kept one. */
  first: number;
  end: number;
  gainDb: number;
  hasSound: boolean;
}
export interface FilmReport {
  frames: number;
  /** False: nothing can be heard in the whole film. */
  hasSound: boolean;
  parts: ({ shotId: string; lufs: number | null } & Omit<FilmPart, 'hasSound'>)[];
  notes: FilmNote[];
}

const RECIPE_FRAMES = 8;
/** Half a second. */
const MAX_EMPTY_FRAMES = 12;
/** A second of every take stays, whatever is measured. */
const MIN_KEPT_FRAMES = 24;
const QUIET_DBFS = -50;
/** Beside something loud a frame counts as silent earlier, but a whisper at −34 dBFS before a scream is still a word. */
const QUIET_BESIDE_LOUD_DBFS = -42;
const QUIET_BELOW_LOUDEST_DB = 15;
/** A take below this has no speech and no music. Making it louder would only show its noise. */
const QUIET_TAKE_LUFS = -45;
const MAX_GAIN_DB = 4;
const MAX_PEAK_DB = -1;
/** Compared at a cut: this many frames on both sides. */
const LIGHT_FRAMES = 6;
const LIGHT_JUMP = 30;

export interface FilmCalculation {
  frames: number;
  parts: FilmPart[];
  notes: FilmNote[];
}

/** Trims, gains and notes. The gain of a take depends on all others, so all of them are measured before. */
export function calculate(
  takes: readonly Pick<FilmTake, 'shotId' | 'sceneId' | 'trim' | 'fit'>[],
  measures: readonly TakeMeasure[],
): FilmCalculation {
  const gains = gainsOf(measures);
  const parts = takes.map(({ trim }, index): FilmPart => {
    const measure = measures[index]!;
    return { ...trimOf(trim, measure), gainDb: gains[index]!, hasSound: measure.sound !== null };
  });
  const notes = takes.flatMap((take, index): FilmNote[] => {
    const measure = measures[index]!;
    const { first, end } = parts[index]!;
    const before = index > 0 && takes[index - 1]!.sceneId === take.sceneId ? index - 1 : null;
    const codes: (FilmNote['code'] | false)[] = [
      measure.sound === null && 'NO_SOUND',
      measure.sound !== null && isQuiet(measure) && 'QUIET',
      (first > 0 || end < measure.frames) && 'TRIMMED',
      take.fit === 'PAD' && 'PADDED',
      isBlack(measure) && 'BLACK',
      before !== null &&
        lightJump(measures[before]!, parts[before]!, measure, parts[index]!) > LIGHT_JUMP &&
        'LIGHT_JUMP',
    ];
    return codes.filter((code) => code !== false).map((code) => ({ code, shotId: take.shotId }));
  });
  return { frames: parts.reduce((sum, { first, end }) => sum + end - first, 0), parts, notes };
}

/** Shots of a finished film whose take is black from start to end. */
export function blackShots(film: Pick<FilmParams, 'takes'>, report: FilmReport | undefined): FilmTake[] {
  const black = (report?.notes ?? []).filter(({ code }) => code === 'BLACK').map(({ shotId }) => shotId);
  return film.takes.filter(({ shotId }) => black.includes(shotId));
}

export const isBlack = ({ frames, black }: TakeMeasure): boolean =>
  black.some(({ from, to }) => from <= 0 && to >= frames);

const isQuiet = ({ lufs }: TakeMeasure): boolean => lufs === null || lufs < QUIET_TAKE_LUFS;

/** What stays of a take. */
export function trimOf(trim: FilmTake['trim'], measure: TakeMeasure): { first: number; end: number } {
  const { frames } = measure;
  // A take that is black from start to end is a mistake for the person to see, not an edge to cut.
  if (isBlack(measure)) return { first: 0, end: frames };
  const mayGo = Math.max(0, frames - MIN_KEPT_FRAMES);
  if (trim === 'RECIPE') {
    const cut = Math.min(RECIPE_FRAMES, Math.floor(mayGo / 2));
    return { first: cut, end: frames - cut };
  }
  const empty = emptyFrames(measure);
  const limit = Math.min(MAX_EMPTY_FRAMES, mayGo);
  let first = 0;
  while (first < limit && empty(first, first + 1)) first += 1;
  let end = frames;
  while (frames - end < Math.min(MAX_EMPTY_FRAMES, mayGo - first) && empty(end - 1, end - 2)) end -= 1;
  return { first, end };
}

/**
 * True when nothing happens in a frame: it is black, or the neighbour towards the middle shows the same, and nothing is
 * heard. So one frame of a still stretch stays, and a word is never cut.
 */
function emptyFrames({ sound, black, still }: TakeMeasure): (frame: number, neighbour: number) => boolean {
  const loudest = sound === null ? null : Math.max(...sound);
  const isSilent = (frame: number) => {
    if (sound === null || loudest === null) return true;
    // Sound that ends before the picture has no level for the rest of it.
    const level = sound[frame] ?? -Infinity;
    return level <= Math.max(QUIET_DBFS, Math.min(QUIET_BESIDE_LOUD_DBFS, loudest - QUIET_BELOW_LOUDEST_DB));
  };
  const contains = ({ from, to }: FrameRange, frame: number) => frame >= from && frame < to;
  return (frame, neighbour) =>
    isSilent(frame) &&
    (black.some((range) => contains(range, frame)) ||
      still.some((range) => contains(range, frame) && contains(range, neighbour)));
}

/**
 * Half the way to the middle of all takes, so a whisper stays quieter than a shout. The whole film gets its loudness
 * afterwards.
 */
export function gainsOf(measures: readonly TakeMeasure[]): number[] {
  const heard = measures
    .filter((measure) => !isQuiet(measure))
    .map(({ lufs }) => lufs!)
    .sort((a, b) => a - b);
  const middle = heard.length / 2;
  const median = heard.length === 0 ? null : (heard[Math.ceil(middle) - 1]! + heard[Math.floor(middle)]!) / 2;
  return measures.map((measure) => {
    if (median === null || isQuiet(measure)) return 0;
    const wanted = Math.min(MAX_GAIN_DB, Math.max(-MAX_GAIN_DB, (median - measure.lufs!) / 2));
    const room = Math.max(0, MAX_PEAK_DB - (measure.peakDb ?? 0));
    return Math.round(Math.min(wanted, room) * 100) / 100;
  });
}

function lightJump(
  before: TakeMeasure,
  beforePart: FilmPart,
  after: TakeMeasure,
  afterPart: FilmPart,
): number {
  const last = before.light.slice(Math.max(beforePart.first, beforePart.end - LIGHT_FRAMES), beforePart.end);
  const first = after.light.slice(afterPart.first, Math.min(afterPart.end, afterPart.first + LIGHT_FRAMES));
  return Math.abs(average(last) - average(first));
}
const average = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
