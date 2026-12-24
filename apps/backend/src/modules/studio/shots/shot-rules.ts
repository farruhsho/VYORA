import {
  GenerationSettingsSchema,
  type AiJobItem,
  type GenerationSettings,
  type ProductionGate,
} from '@platform/contracts';
import { RECIPE, activePresets, findPreset } from '@platform/contracts/dist/video-studio';
import type { GenerationJob, ShotStatus } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';

/**
 * Pure rules of the shots slice (W4-4), kept apart from Nest and Prisma so they are unit-tested on their own.
 */

/** Settings of a new shot: the measured recipe (spec 1.6 and 4.1 «Авто-шоты»). */
export const DEFAULT_SHOT_SETTINGS = {
  aspectRatio: '9:16',
  resolution: `${RECIPE.sizes[0].width}x${RECIPE.sizes[0].height}`,
  durationSec: RECIPE.frameOptions[0].durationSec,
  fps: RECIPE.fps,
} as const satisfies GenerationSettings;

/** The size of a key image (FLUX.2 klein). A shot whose settings ask for it makes a key, not a video take. */
const KEY_RESOLUTION = `${RECIPE.sizes[2].width}x${RECIPE.sizes[2].height}`;

/** Jobs that have not reached an end state. */
export const UNFINISHED: readonly GenerationJob['status'][] = [
  'PENDING_APPROVAL',
  'BLOCKED_BUDGET',
  'QUEUED',
  'SUBMITTING',
  'RUNNING',
  'UNKNOWN_NEEDS_RECONCILE',
];
export const isUnfinished = (status: GenerationJob['status']): boolean => UNFINISHED.includes(status);

/** Stored shot settings: keys the contract does not know are dropped, and so is a stored value it refuses. */
export function settingsOf(stored: unknown): GenerationSettings {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(GenerationSettingsSchema.shape)) {
    const value = (stored as Record<string, unknown>)[key];
    if (value !== undefined && field.safeParse(value).success) out[key] = value;
  }
  return out as GenerationSettings;
}

/**
 * The settings of a shot once a prompt is saved. `onePrompt` tells what the stored prompt was made of, so it does not outlive
 * that prompt: a form that showed the old text would sell another one.
 */
export function settingsAfterPrompt(
  shot: { prompt: string | null; settings: unknown },
  saved: { prompt: string; settings?: GenerationSettings | undefined },
): GenerationSettings {
  if (saved.settings) return settingsOf(saved.settings);
  const { onePrompt, ...others } = settingsOf(shot.settings);
  return onePrompt && saved.prompt === shot.prompt ? { ...others, onePrompt } : others;
}

/** VIDEO_GENERATION by default; IMAGE_GENERATION when the settings ask for the key size. */
export function taskTypeOf(settings: GenerationSettings): 'VIDEO_GENERATION' | 'IMAGE_GENERATION' {
  return settings.resolution === KEY_RESOLUTION ? 'IMAGE_GENERATION' : 'VIDEO_GENERATION';
}

/**
 * `Shot.cameraMovement` from the camera preset that the prompt holds (its ru label, spec 3.1(5)). Undefined when the
 * prompt has no camera preset or the user edited its text: the stored value is then kept.
 */
export function cameraMovementOf(prompt: string): string | undefined {
  const id = activePresets(prompt).camera;
  if (!id || id === 'custom') return undefined;
  return findPreset(id)?.cameraMovementRu ?? findPreset(id)?.labelRu;
}

/** The prompt of one action: the shot prompt, plus the instruction of this take only. */
export function promptWith(prompt: string, instruction: string | undefined): string {
  return instruction ? `${prompt.trim()} ${instruction.trim()}` : prompt;
}

type Reference = NonNullable<AiJobItem['input']['references']>[number];

export interface ShotFacts {
  id: string;
  prompt: string | null;
  negativePrompt: string | null;
  settings: unknown;
  selectedModelId: string | null;
  /** FIRST_FRAME and LAST_FRAME references of the shot, in order. */
  frames: readonly { assetId: string; kind: string }[];
  /** Other pictures of the shot (faces, costumes, places), for a model that takes them. The local ones do not. */
  pictures?: readonly { assetId: string; kind: Reference['kind'] }[];
}

export interface ItemTarget {
  projectId: string;
  episodeId: string;
  sceneId: string;
}

/**
 * The gateway item of one shot: its prompt, settings and frame references, `takes` jobs (spec 9.7). A video model chosen
 * on the shot is used for video takes only; a key image goes to the routing of IMAGE_GENERATION unless asked otherwise.
 */
export function shotItem(
  target: ItemTarget,
  shot: ShotFacts,
  opts: { takes: number; instruction?: string | undefined; modelId?: string | undefined },
): AiJobItem {
  if (!shot.prompt) throw new AppError('INVALID_STATE', { currentState: 'NO_PROMPT' });
  const settings = settingsOf(shot.settings);
  const taskType = taskTypeOf(settings);
  const modelId =
    opts.modelId ?? (taskType === 'VIDEO_GENERATION' ? (shot.selectedModelId ?? undefined) : undefined);
  const references = shot.frames
    .filter(({ kind }) => kind === 'FIRST_FRAME' || kind === 'LAST_FRAME')
    .map(({ assetId, kind }): Reference => ({ assetId, kind: kind as 'FIRST_FRAME' | 'LAST_FRAME' }))
    .concat(taskType === 'VIDEO_GENERATION' ? (shot.pictures ?? []) : []);
  return {
    taskType,
    target: { ...target, shotId: shot.id },
    input: {
      prompt: promptWith(shot.prompt, opts.instruction),
      ...(shot.negativePrompt ? { negativePrompt: shot.negativePrompt } : {}),
      ...(references.length > 0 ? { references } : {}),
      ...(opts.instruction ? { instruction: opts.instruction } : {}),
      settings: { ...settings, count: opts.takes },
    },
    ...(modelId ? { modelId } : {}),
    qualityStage: 'DRAFT',
  };
}

/**
 * INVALID_STATE NO_PROMPT that names the shot, so the UI can point to it. Thrown before any estimate or job: a take is
 * never asked for without a prompt.
 */
export function requirePrompt(shot: { id: string; shotNumber: number; prompt: string | null }): void {
  if (shot.prompt?.trim()) return;
  const details = { currentState: 'NO_PROMPT', shotId: shot.id, shotNumber: shot.shotNumber };
  throw new AppError('INVALID_STATE', details);
}

/** Shot statuses that already have the takes of the current scene version: «Снять сцену» leaves them out. */
const SHOT_DONE: readonly ShotStatus[] = ['GENERATED', 'SELECTED'];

/**
 * The shots «Снять сцену» covers when no list is given (spec 4.1): a shot that is not made for the current scene version
 * (DRAFT, READY, FAILED, and STALE: its old takes belong to the previous version), has a prompt and no running job.
 * `skippedNoPrompt` is the first shot left out only for its missing prompt, so the error can name it.
 */
export function shotsToShoot<
  S extends { id: string; shotNumber: number; prompt: string | null; status: ShotStatus },
>(shots: readonly S[], running: ReadonlySet<string>): { chosen: S[]; skippedNoPrompt: S | null } {
  const open = shots.filter(({ id, status }) => !running.has(id) && !SHOT_DONE.includes(status));
  const chosen = open.filter(({ prompt }) => Boolean(prompt?.trim()));
  return { chosen, skippedNoPrompt: open.find(({ prompt }) => !prompt?.trim()) ?? null };
}

/** Takes per shot when the scene is shot at once: the shot's own count, or the recipe default (2). */
export const sceneTakesOf = (settings: unknown): number => settingsOf(settings).count ?? RECIPE.defaultTakes;

export interface StatusFacts {
  current: ShotStatus;
  hasPrompt: boolean;
  selectedResultId: string | null;
  /** Jobs of the shot that have not ended. */
  unfinishedJobs: number;
  /** Video takes the shot has. */
  videoTakes: number;
  /** End status of the job that just finished. */
  finished: GenerationJob['status'];
}

/**
 * Shot status after one of its jobs ended (`ai.job.finished`). Only a shot that this module set to GENERATING moves: a
 * key image made through `ai.createJobs` on a draft shot leaves it as it is.
 */
export function statusAfterJob(facts: StatusFacts): ShotStatus {
  if (facts.current !== 'GENERATING') return facts.current;
  if (facts.unfinishedJobs > 0) return 'GENERATING';
  if (facts.selectedResultId !== null) return 'SELECTED';
  if (facts.videoTakes > 0) return 'GENERATED';
  if (facts.finished === 'FAILED_NEEDS_REVIEW' || facts.finished === 'REJECTED_SAFETY') return 'FAILED';
  return facts.hasPrompt ? 'READY' : 'DRAFT';
}

/** Status of a shot whose prompt was saved: a draft becomes READY; any made or running state stays. */
export const statusAfterPrompt = (current: ShotStatus): ShotStatus =>
  current === 'DRAFT' || current === 'FAILED' ? 'READY' : current;

/** GATE_NOT_PASSED with the gate and, for G2, the character that has no locked identity. */
export function gateNotPassed(gate: ProductionGate, character?: { id: string; name: string }): AppError {
  const details = character ? { gate, character: character.name, characterId: character.id } : { gate };
  return new AppError('GATE_NOT_PASSED', details);
}
