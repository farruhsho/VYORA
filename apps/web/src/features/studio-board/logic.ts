/**
 * Pure rules of the episode board (spec 4): what a shot card says, the filters, the scene length check, the stepper
 * counts, the auto-shot plan and the usable window of «Смотреть подряд». No React and no network here.
 */
import type {
  AiJobSummary,
  GateStatus,
  ProjectSummary,
  SceneSummary,
  Script,
  Shot,
  StudioEpisode,
} from '@platform/contracts';
import { boardOfScript, type ScriptScenePlan, type ScriptShot } from '@platform/contracts/dist/script-text';
import {
  RECIPE,
  lintPrompt,
  type LintFinding,
  type StudioFraming,
} from '@platform/contracts/dist/video-studio';
import { withoutActorLines } from '@/features/studio-actors/prompt';
import { cloudValuesOf } from '@/features/video-studio/cloud';
import { clock, isUnfinished } from '@/features/video-studio/logic';
import type { ScreensKey } from './messages';

// ---- shot card status ------------------------------------------------------------------------------

export type ChipTone = 'neutral' | 'info' | 'running' | 'success' | 'warning' | 'danger';

export interface ShotChip {
  key: ScreensKey;
  values?: Record<string, string | number>;
  tone: ChipTone;
}

export interface ShotChipFacts {
  /** Position of the shot's waiting job in the GPU queue. */
  position?: number | null;
  /** Finished video takes of the shot. */
  takeCount?: number;
  /** The scene's G4 chip: an approved scene shows «Одобрен ✓» on every shot with a chosen take. */
  sceneGate?: GateStatus['state'] | null;
  /** Seconds one take takes, for «Съёмка 1:12 из ~1:40». */
  etaSec?: number | null;
  now?: number;
}

const elapsedOf = (startedAt: string | null, now: number): number | null =>
  startedAt ? Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000)) : null;

/**
 * The status chip of a shot card: Черновик / Готов к съёмке / В очереди №n / Съёмка 1:12 из ~1:40 / Дублей: n /
 * Выбран дубль n / Одобрен ✓ / Устарел / Ошибка / Статус неизвестен / Платная модель · нет разрешения.
 * A running job wins over the stored status, because the shot status only moves when the job ends.
 */
export function shotChipOf(shot: Shot, facts: ShotChipFacts = {}): ShotChip {
  const now = facts.now ?? Date.now();
  const job = shot.activeJob;
  if (job) {
    switch (job.status) {
      case 'QUEUED':
        return facts.position
          ? { key: 'shot.status.queuedAt', values: { n: facts.position }, tone: 'info' }
          : { key: 'shot.status.queued', tone: 'info' };
      case 'SUBMITTING':
      case 'RUNNING': {
        const elapsed = elapsedOf(job.startedAt, now);
        if (elapsed === null) return { key: 'shot.status.shooting', tone: 'running' };
        return facts.etaSec
          ? {
              key: 'shot.status.shootingEta',
              values: { elapsed: clock(elapsed), eta: clock(facts.etaSec) },
              tone: 'running',
            }
          : { key: 'shot.status.shootingElapsed', values: { elapsed: clock(elapsed) }, tone: 'running' };
      }
      case 'UNKNOWN_NEEDS_RECONCILE':
        return { key: 'shot.status.unknown', tone: 'warning' };
      case 'PENDING_APPROVAL':
      case 'BLOCKED_BUDGET':
        return { key: 'shot.status.paid', tone: 'warning' };
      case 'FAILED_NEEDS_REVIEW':
      case 'REJECTED_SAFETY':
        return { key: 'shot.status.error', tone: 'danger' };
      default:
        break;
    }
  }
  if (shot.status === 'STALE') return { key: 'shot.status.stale', tone: 'warning' };
  if (shot.status === 'FAILED') return { key: 'shot.status.error', tone: 'danger' };
  if (shot.selectedTake) {
    return facts.sceneGate === 'APPROVED'
      ? { key: 'shot.status.approved', tone: 'success' }
      : { key: 'shot.status.selected', values: { n: shot.selectedTake.takeNo }, tone: 'success' };
  }
  if (shot.status === 'GENERATING') return { key: 'shot.status.shooting', tone: 'running' };
  if (shot.status === 'GENERATED' || (facts.takeCount ?? 0) > 0) {
    return { key: 'shot.status.takes', values: { n: facts.takeCount ?? 0 }, tone: 'neutral' };
  }
  if (shot.status === 'READY') return { key: 'shot.status.ready', tone: 'neutral' };
  return { key: 'shot.status.draft', tone: 'neutral' };
}

/**
 * A red outline: takes are there and nobody has chosen one. A shot without any take is no mistake, it is simply next, so it
 * stays quiet.
 */
export const needsChoice = (shot: Shot, takeCount = 0): boolean =>
  shot.selectedTake === null && (takeCount > 0 || shot.status === 'GENERATED');

/** The shot that a person goes on with: the first without a chosen take. One that is being shot now only needs time. */
export const nextShotOf = (shots: readonly Shot[]): Shot | null =>
  shots.find(
    (shot) =>
      shot.selectedTake === null &&
      shot.status !== 'GENERATING' &&
      !(shot.activeJob && isUnfinished(shot.activeJob.status)),
  ) ?? null;

/** The same for the whole film, scene by scene. A scene of an old script cannot be shot, so it never comes next. */
export function nextFilmShot(
  scenes: readonly Pick<SceneSummary, 'id' | 'staleReasons'>[],
  shots: readonly Shot[],
): Shot | null {
  const old = new Set(scenes.filter(isOfOldScript).map(({ id }) => id));
  return nextShotOf(
    shots
      .filter(({ sceneId }) => !old.has(sceneId))
      .sort((a, b) => a.sceneNumber - b.sceneNumber || a.shotNumber - b.shotNumber),
  );
}

/** What happens in the shot, in one line. The script puts its own number in front («03 · Рука»): the card has one already. */
export const shotWords = (shot: Pick<Shot, 'description'>): string =>
  (shot.description?.split('\n', 1)[0] ?? '').replace(/^\d+\s·\s/, '').trim();

/** «Шот 1.1 · Рука из чёрной воды»: a number alone tells nobody which shot it is. */
export const shotTitle = (label: string, shot: Pick<Shot, 'description'>): string =>
  [label, shotWords(shot)].filter(Boolean).join(' · ');

export const hasKey = (shot: Shot): boolean => shot.references.some((ref) => ref.kind === 'FIRST_FRAME');

const FRAMINGS: readonly StudioFraming[] = ['CLOSE_UP', 'TALKING', 'MEDIUM', 'WIDE'];
export const framingOf = (shot: Pick<Shot, 'framing'>): StudioFraming | null =>
  shot.framing && (FRAMINGS as readonly string[]).includes(shot.framing)
    ? (shot.framing as StudioFraming)
    : null;

/**
 * Lint warnings of the saved prompt, for the ⚠ badge of the card. The rules were measured on the local model only, so a shot
 * of HappyWan has none: its form would not show them either.
 */
export function shotLint(shot: Shot): LintFinding[] {
  if (!shot.prompt || cloudValuesOf(shot.settings) !== null) return [];
  return lintPrompt({
    prompt: withoutActorLines(shot.prompt),
    negativePrompt: shot.negativePrompt,
    mode: 'VIDEO',
    framing: framingOf(shot),
    hasFirstFrame: hasKey(shot),
    cfg: RECIPE.cfg,
  });
}

// ---- filters -----------------------------------------------------------------------------------------

export type BoardFilter = 'all' | 'noKey' | 'noTake' | 'errors' | 'stale';
export const BOARD_FILTERS: readonly BoardFilter[] = ['all', 'noKey', 'noTake', 'errors', 'stale'];

export function matchesFilter(shot: Shot, filter: BoardFilter, takeCount = 0): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'noKey':
      return !hasKey(shot);
    case 'noTake':
      return shot.selectedTake === null && takeCount === 0 && shot.status !== 'GENERATED';
    case 'errors':
      return (
        shot.status === 'FAILED' ||
        shot.activeJob?.status === 'FAILED_NEEDS_REVIEW' ||
        shot.activeJob?.status === 'UNKNOWN_NEEDS_RECONCILE' ||
        shot.activeJob?.status === 'REJECTED_SAFETY'
      );
    case 'stale':
      return shot.status === 'STALE';
  }
}

// ---- scene length ------------------------------------------------------------------------------------

/** The scene rule: 2 shots of about 2.5 s make 5 s; below 4 or above 6 s is flagged. */
export const SCENE_TARGET_MS = 5000;
export const SCENE_MIN_MS = 4000;
export const SCENE_MAX_MS = 6000;

export function sceneLength(
  scene: Pick<SceneSummary, 'durationTargetMs'>,
  shots: readonly Pick<Shot, 'durationMs'>[],
): { totalMs: number; targetMs: number; warning: 'short' | 'long' | null } {
  const totalMs = shots.reduce((sum, shot) => sum + shot.durationMs, 0);
  const targetMs = scene.durationTargetMs ?? SCENE_TARGET_MS;
  // A scene of one place with several shots has a length of its own; without one, a scene is 4 to 6 seconds.
  const [min, max] = scene.durationTargetMs ? [targetMs * 0.8, targetMs * 1.2] : [SCENE_MIN_MS, SCENE_MAX_MS];
  const warning = shots.length === 0 ? null : totalMs < min ? 'short' : totalMs > max ? 'long' : null;
  return { totalMs, targetMs, warning };
}

// ---- stepper -----------------------------------------------------------------------------------------

export interface EpisodeCounts {
  scenes: number;
  shots: number;
  keys: number;
  takes: number;
  selected: number;
}

export function episodeCounts(
  scenes: readonly SceneSummary[],
  shots: readonly Shot[],
  takeCounts: ReadonlyMap<string, number>,
): EpisodeCounts {
  return {
    scenes: scenes.length,
    shots: shots.length,
    keys: shots.filter(hasKey).length,
    takes: shots.filter(
      (shot) =>
        shot.selectedTake !== null || shot.status === 'GENERATED' || (takeCounts.get(shot.id) ?? 0) > 0,
    ).length,
    selected: shots.filter((shot) => shot.selectedTake !== null).length,
  };
}

// ---- jobs of the episode -----------------------------------------------------------------------------

/** Finished video takes per shot, from the episode's job list. */
export function takeCountsOf(jobs: readonly AiJobSummary[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    if (!job.shotId || job.status !== 'SUCCEEDED' || job.taskType !== 'VIDEO_GENERATION') continue;
    counts.set(job.shotId, (counts.get(job.shotId) ?? 0) + 1);
  }
  return counts;
}

/** Newest finished video job per shot: its take is the card thumbnail when no take is chosen. */
export function newestTakeJobs(jobs: readonly AiJobSummary[]): Map<string, AiJobSummary> {
  const newest = new Map<string, AiJobSummary>();
  for (const job of jobs) {
    if (!job.shotId || job.status !== 'SUCCEEDED' || job.taskType !== 'VIDEO_GENERATION') continue;
    const current = newest.get(job.shotId);
    if (!current || Date.parse(job.queuedAt) > Date.parse(current.queuedAt)) newest.set(job.shotId, job);
  }
  return newest;
}

/**
 * The owner of a foreign GPU lock, when a waiting job reports one. The ComfyUI adapter answers PROVIDER_CAPACITY with
 * «GPU занята: {owner}», and the job keeps that message while it waits.
 */
export function gpuLockOwner(jobs: readonly AiJobSummary[]): string | null {
  for (const job of jobs) {
    if (job.status !== 'QUEUED' && job.status !== 'SUBMITTING' && job.status !== 'RUNNING') continue;
    const match = /GPU (?:занята|busy):\s*(.+)$/i.exec(job.errorMessage ?? '');
    if (match) return match[1]!.replace(/\s*\(.*\)\s*$/, '').trim();
  }
  return null;
}

// ---- actions ------------------------------------------------------------------------------------------

/** «Авто-шоты (2 на сцену)»: 2 shots of 2.5 s for each scene without shots. The server adds the 9:16 recipe. */
export const AUTO_SHOTS_PER_SCENE = 2;

export function autoShotsPlan(scenes: readonly SceneSummary[]): { sceneId: string; sceneNumber: number }[] {
  return scenes
    .filter((scene) => scene.shotCount === 0 && !isOfOldScript(scene))
    .map((scene) => ({ sceneId: scene.id, sceneNumber: scene.sceneNumber }));
}

/** Shots «Снять сцену» would shoot: those without a usable take (the server decides the same way). */
export function shotsToShoot(shots: readonly Shot[]): Shot[] {
  return shots.filter(
    (shot) =>
      shot.selectedTake === null &&
      shot.status !== 'GENERATED' &&
      shot.status !== 'GENERATING' &&
      shot.activeJob === null,
  );
}

// ---- «Смотреть подряд» ---------------------------------------------------------------------------------

/** First and last 8 frames are trimmed (the Stage shades them «обрезать»). */
export const TRIM_FRAMES = 8;

/**
 * The part of a take that plays in the storyboard: the trimmed window, at most the shot's planned length, centred in
 * what is left. Seconds, for `video.currentTime`.
 */
export function usableWindow(
  takeDurationMs: number | null,
  shotDurationMs: number,
  fps: number = RECIPE.fps,
): { start: number; end: number } {
  const trim = TRIM_FRAMES / fps;
  const total = (takeDurationMs ?? shotDurationMs) / 1000;
  const usable = Math.max(0, total - 2 * trim);
  const length = Math.min(usable, shotDurationMs / 1000);
  const start = trim + (usable - length) / 2;
  return { start: Math.round(start * 1000) / 1000, end: Math.round((start + length) * 1000) / 1000 };
}

/** "5,0" in Russian, "5.0" in English. */
export const seconds = (ms: number, localeCode: string): string =>
  new Intl.NumberFormat(localeCode, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000);

/** «~3 мин» / «~45 с» / «время неизвестно». */
export function etaKey(etaSec: number | null | undefined): {
  key: 'common.etaSec' | 'common.etaMin' | 'common.etaUnknown';
  values?: { n: number };
} {
  if (etaSec === null || etaSec === undefined || !Number.isFinite(etaSec))
    return { key: 'common.etaUnknown' };
  if (etaSec < 90) return { key: 'common.etaSec', values: { n: Math.max(1, Math.round(etaSec)) } };
  return { key: 'common.etaMin', values: { n: Math.round(etaSec / 60) } };
}

// ---- the series -----------------------------------------------------------------------------------------

/** The episode in work: the first that is not published, as the server says it. */
export function currentEpisode(
  project: Pick<ProjectSummary, 'currentEpisodeNumber'>,
  episodes: readonly StudioEpisode[],
): StudioEpisode | null {
  const sorted = [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  return (
    sorted.find(({ episodeNumber }) => episodeNumber === project.currentEpisodeNumber) ??
    sorted.at(-1) ??
    null
  );
}

// ---- the sandbox ----------------------------------------------------------------------------------------

/** The reserved title of a person's sandbox project (README of studio/story, `sandboxTitle`). */
export const sandboxTitle = (userId: string): string => `sandbox-${userId.toLowerCase()}`;
export const isSandboxTitle = (title: string): boolean => /^sandbox-/i.test(title.trim());

// ---- scenes and shots from the script --------------------------------------------------------------------

export interface ScriptBoardStep {
  scene: ScriptScenePlan;
  /** The scene of this script version that is on the board already. */
  existingId: string | null;
  /**
   * Shots of the script that the scene lacks, or has without their prompt because the last run broke off there. `isBlank`:
   * the shot was added by hand and says nothing yet, so it takes the length and the words of the script.
   */
  shots: { shotNumber: number; shot: ScriptShot; existingId: string | null; isBlank: boolean }[];
}

/** The approved version, or null while the newest version is not the approved one: only its text is known here. */
export const approvedScript = (script: Script | undefined): NonNullable<Script['current']> | null =>
  script?.current && script.current.version === script.approvedVersion ? script.current : null;

/** The scene was made from another version of the script than the approved one, so it cannot be shot any more. */
export const isOfOldScript = (scene: Pick<SceneSummary, 'staleReasons'>): boolean =>
  scene.staleReasons.some((reason) => reason.startsWith('SCRIPT_VERSION_SUPERSEDED'));

/**
 * The scenes and shots of the film. Scenes of an older script version are history: they count only while there is nothing
 * newer.
 */
export function filmOf<S extends Pick<SceneSummary, 'id' | 'staleReasons'>, T extends Pick<Shot, 'sceneId'>>(
  scenes: readonly S[],
  shots: readonly T[],
): { scenes: S[]; shots: T[] } {
  const old = new Set(scenes.filter(isOfOldScript).map(({ id }) => id));
  const isAll = old.size === scenes.length;
  return {
    scenes: scenes.filter(({ id }) => isAll || !old.has(id)),
    shots: shots.filter(({ sceneId }) => isAll || !old.has(sceneId)),
  };
}

/**
 * What the board still lacks of the approved script. Nothing that a person wrote is changed: a scene with the same number
 * keeps its words, and only its missing shots are added, so the same button continues after a broken connection. A script
 * without written shots gets them by rule (`withShotsByRule`), unless a person already made scenes of another kind for it.
 */
export function scriptBoardPlan(
  version: { id: string; content: Parameters<typeof boardOfScript>[0] },
  scenes: readonly Pick<SceneSummary, 'id' | 'sceneNumber' | 'scriptVersionId' | 'heading'>[],
  shots: readonly Pick<Shot, 'id' | 'sceneId' | 'shotNumber' | 'prompt' | 'description'>[],
): ScriptBoardStep[] {
  const { scenes: planned, byRule } = boardOfScript(version.content);
  if (planned.every(({ shots: own }) => own.length === 0)) return [];
  const onBoard = scenes.filter(({ scriptVersionId }) => scriptVersionId === version.id);
  if (
    byRule &&
    onBoard.some(
      ({ sceneNumber, heading }) =>
        planned.find((scene) => scene.sceneNumber === sceneNumber)?.heading !== heading,
    )
  )
    return [];
  return planned.flatMap((scene) => {
    const existing = onBoard.find(({ sceneNumber }) => sceneNumber === scene.sceneNumber);
    const missing = scene.shots.flatMap((shot, index) => {
      const shotNumber = index + 1;
      const own = shots.find((one) => one.sceneId === existing?.id && one.shotNumber === shotNumber);
      const isBlank = own !== undefined && !own.prompt && !own.description;
      return own && !isBlank && (own.prompt || !shot.prompt)
        ? []
        : [{ shotNumber, shot, existingId: own?.id ?? null, isBlank }];
    });
    return existing && missing.length === 0
      ? []
      : [{ scene, existingId: existing?.id ?? null, shots: missing }];
  });
}

/** A new scene goes behind the scenes of the script that are still to be made, so it never takes a number of theirs. */
export const nextSceneNumber = (
  scenes: readonly Pick<SceneSummary, 'sceneNumber'>[],
  plan: readonly ScriptBoardStep[],
): number =>
  Math.max(0, ...scenes.map((one) => one.sceneNumber), ...plan.map(({ scene }) => scene.sceneNumber)) + 1;

/** The same for a shot. Null when the script has nothing left for this scene: then the server gives the next number. */
export function nextShotNumber(
  sceneId: string,
  shots: readonly Pick<Shot, 'sceneId' | 'shotNumber'>[],
  plan: readonly ScriptBoardStep[],
): number | null {
  const step = plan.find(({ existingId }) => existingId === sceneId);
  if (!step) return null;
  const own = shots.filter((shot) => shot.sceneId === sceneId).map(({ shotNumber }) => shotNumber);
  return Math.max(...own, ...step.shots.map(({ shotNumber }) => shotNumber)) + 1;
}
