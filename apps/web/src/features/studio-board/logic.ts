/**
 * Pure rules of the episode board (spec 4): what a shot card says, the filters, the scene length check, the stepper
 * counts, the auto-shot plan and the usable window of «Смотреть подряд». No React and no network here.
 */
import type { AiJobSummary, GateStatus, SceneSummary, Shot } from '@platform/contracts';
import {
  RECIPE,
  lintPrompt,
  type LintFinding,
  type StudioFraming,
} from '@platform/contracts/dist/video-studio';
import { clock } from '@/features/video-studio/logic';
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

/** A red outline: the shot has no chosen take, so the episode has a gap there. */
export const hasGap = (shot: Shot): boolean => shot.selectedTake === null;

export const hasKey = (shot: Shot): boolean => shot.references.some((ref) => ref.kind === 'FIRST_FRAME');

const FRAMINGS: readonly StudioFraming[] = ['CLOSE_UP', 'TALKING', 'MEDIUM', 'WIDE'];
export const framingOf = (shot: Pick<Shot, 'framing'>): StudioFraming | null =>
  shot.framing && (FRAMINGS as readonly string[]).includes(shot.framing)
    ? (shot.framing as StudioFraming)
    : null;

/** Lint warnings of the saved prompt, for the ⚠ badge of the card. */
export function shotLint(shot: Shot): LintFinding[] {
  if (!shot.prompt) return [];
  return lintPrompt({
    prompt: shot.prompt,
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
  const warning =
    shots.length === 0 ? null : totalMs < SCENE_MIN_MS ? 'short' : totalMs > SCENE_MAX_MS ? 'long' : null;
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
export const AUTO_SHOT_MS = 2500;

export function autoShotsPlan(scenes: readonly SceneSummary[]): { sceneId: string; sceneNumber: number }[] {
  return scenes
    .filter((scene) => scene.shotCount === 0)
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

// ---- the sandbox ----------------------------------------------------------------------------------------

/** The reserved title of a person's sandbox project (README of studio/story, `sandboxTitle`). */
export const sandboxTitle = (userId: string): string => `sandbox-${userId.toLowerCase()}`;
export const isSandboxTitle = (title: string): boolean => /^sandbox-/i.test(title.trim());

// ---- script text ---------------------------------------------------------------------------------------

/** Heading of a scene: «INT. ROOF — NIGHT», «ИНТ. КРЫША — НОЧЬ», «NAT/EXT …». */
const HEADING =
  /^(INT\.?\/EXT|EXT\.?\/INT|INT|EXT|ИНТ\.?\/НАТ|НАТ\.?\/ИНТ|ИНТ|НАТ)\.?\s+(.+?)(?:\s+[—–-]\s+(.+))?$/i;
/** «LENA: text» — a speaker written in capitals. */
const DIALOGUE = /^([A-ZА-ЯЁ][A-ZА-ЯЁ0-9 .'-]{0,59}):\s+(.+)$/u;

type Setting = 'INT' | 'EXT' | 'INT_EXT';
interface TextScene {
  id: string;
  heading: { setting: Setting; locationId: null; locationName: string; timeOfDay: string };
  blocks: (
    | { id: string; type: 'ACTION'; text: string }
    | { id: string; type: 'DIALOGUE'; characterId: null; speaker: string; text: string }
  )[];
}

const settingOf = (word: string): Setting => {
  const upper = word.toUpperCase();
  if (upper.includes('/')) return 'INT_EXT';
  return upper.startsWith('EXT') || upper.startsWith('НАТ') ? 'EXT' : 'INT';
};

const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);

/**
 * The script textarea as a screenplay: a heading line starts a scene, «NAME: text» is dialogue, every other paragraph is
 * action. Text before the first heading goes into a first scene named by `untitled`.
 */
export function screenplayFromText(text: string, untitled: (n: number) => string) {
  const scenes: TextScene[] = [];
  let action: string[] = [];
  let blockNo = 0;
  const current = (): TextScene => {
    if (scenes.length === 0) {
      scenes.push({
        id: 's1',
        heading: { setting: 'INT', locationId: null, locationName: clip(untitled(1), 120), timeOfDay: '-' },
        blocks: [],
      });
    }
    return scenes[scenes.length - 1]!;
  };
  const flush = () => {
    const body = action.join(' ').trim();
    action = [];
    if (!body) return;
    for (let at = 0; at < body.length; at += 4000) {
      blockNo += 1;
      current().blocks.push({ id: `b${blockNo}`, type: 'ACTION', text: body.slice(at, at + 4000) });
    }
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      scenes.push({
        id: `s${scenes.length + 1}`,
        heading: {
          setting: settingOf(heading[1]!),
          locationId: null,
          locationName: clip(heading[2]!.trim(), 120),
          timeOfDay: clip((heading[3] ?? '-').trim() || '-', 32),
        },
        blocks: [],
      });
      continue;
    }
    const dialogue = DIALOGUE.exec(line);
    if (dialogue) {
      flush();
      blockNo += 1;
      current().blocks.push({
        id: `b${blockNo}`,
        type: 'DIALOGUE',
        characterId: null,
        speaker: dialogue[1]!.trim(),
        text: clip(dialogue[2]!.trim(), 4000),
      });
      continue;
    }
    action.push(line);
  }
  flush();
  return { scenes };
}

const SETTING_TEXT: Record<Setting, { en: string; ru: string }> = {
  INT: { en: 'INT.', ru: 'ИНТ.' },
  EXT: { en: 'EXT.', ru: 'НАТ.' },
  INT_EXT: { en: 'INT./EXT.', ru: 'ИНТ./НАТ.' },
};

/** A stored screenplay as the textarea shows it. Blocks the textarea cannot express are kept as their text. */
export function textFromScreenplay(
  content: {
    scenes: readonly {
      heading: { setting: Setting; locationName: string; timeOfDay: string };
      blocks: readonly { type: string; text?: string; speaker?: string }[];
    }[];
  },
  localeCode: string,
): string {
  const lang = localeCode === 'ru' ? 'ru' : 'en';
  return content.scenes
    .map((scene) => {
      const time =
        scene.heading.timeOfDay && scene.heading.timeOfDay !== '-' ? ` — ${scene.heading.timeOfDay}` : '';
      const heading = `${SETTING_TEXT[scene.heading.setting][lang]} ${scene.heading.locationName}${time}`;
      // A blank line between blocks, so two action blocks stay two blocks when the text is read back.
      const blocks = scene.blocks
        .map((block) =>
          block.type === 'DIALOGUE' ? `${block.speaker ?? ''}: ${block.text ?? ''}` : (block.text ?? ''),
        )
        .filter(Boolean);
      return [heading, blocks.join('\n\n')].filter(Boolean).join('\n');
    })
    .join('\n\n');
}
