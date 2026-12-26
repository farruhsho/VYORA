import type {
  AiJobItem,
  ShootFault,
  ShootRunState,
  ShootSceneOrder,
  StartShootRequest,
} from '@platform/contracts';
import { withoutCastLines } from '@platform/contracts/dist/cast-lines';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import type { ProductionStageRun, ReferenceKind } from '@prisma/client';
import { isAppError } from '../../../common/errors/app-error';
import { shotItem, type ItemTarget } from '../shots/shot-rules';

/**
 * What a run of an episode is, apart from Nest and Prisma: its plan, the item it sends for one scene, and what an error
 * means for it. The plan stands in `production_stage_runs.checkpoint`, so a restarted server goes on where it stopped.
 */

export const STAGE = 'VIDEO_GENERATION' as const;
/** One run per episode at a time: a unique index allows one RUNNING row per stage and subject. */
export const subjectOf = (episodeId: string): string => `episode:${episodeId}:shoot`;
export const isShoot = (run: Pick<ProductionStageRun, 'stage' | 'subjectKey'>): boolean =>
  run.stage === STAGE && run.subjectKey.endsWith(':shoot');

export interface PlannedScene {
  shotId: string;
  continues: boolean;
  /** The scene before it plays in another place. */
  isElsewhere: boolean;
  pictures: { assetId: string; kind: ReferenceKind }[];
  castLines: string | null;
  /** The price the person said yes to. The take may cost less, never more. */
  agreedMicrosUsd: number;
  /** Its last frame of the scene before, and the take it was cut from: a repeated job does not cut it again. */
  frame: { assetId: string; resultId: string } | null;
  /** Set in the transaction that orders the take, so no scene is ever bought twice. */
  jobId: string | null;
}

export interface ShootPlan {
  v: 1;
  modelId: string;
  resolution: StartShootRequest['resolution'];
  sound: boolean;
  /** The scene whose turn it is. */
  at: number;
  isStopAsked: boolean;
  /** Of the finished takes. */
  spentMicrosUsd: number;
  /** The scene at which it ended before its last one. */
  faultShotId: string | null;
  scenes: PlannedScene[];
}

export type PlacedOrder = ShootSceneOrder & Pick<PlannedScene, 'isElsewhere'>;

export const planOf = (run: Pick<ProductionStageRun, 'checkpoint'>): ShootPlan =>
  run.checkpoint as unknown as ShootPlan;

export function newPlan(
  request: Pick<StartShootRequest, 'modelId' | 'resolution' | 'sound'>,
  scenes: readonly PlacedOrder[],
  prices: readonly bigint[],
): ShootPlan {
  return {
    v: 1,
    modelId: request.modelId,
    resolution: request.resolution,
    sound: request.sound,
    at: 0,
    isStopAsked: false,
    spentMicrosUsd: 0,
    faultShotId: null,
    scenes: scenes.map(({ shotId, continues, isElsewhere, pictures, castLines }, index) => ({
      shotId,
      continues,
      isElsewhere,
      pictures: pictures.map(({ assetId, kind }) => ({ assetId, kind })),
      castLines: castLines ?? null,
      agreedMicrosUsd: Number(prices[index]!),
      frame: null,
      jobId: null,
    })),
  };
}

/** Said to the model when it gets the last frame of the scene before. */
export const CONTINUES =
  'The given image is the first frame of this video. Go on from it without a cut: the same people, faces, hairstyles, ' +
  'clothes, objects, place and light. If the framing below is another one, the camera moves there smoothly.';
/** The same over the border of a place: «the same place» would contradict the text of the scene. */
export const CONTINUES_ELSEWHERE =
  'The given image is the first frame of this video: the end of the scene before. Leave it at once with a fast camera ' +
  'move and arrive in the setting described below, in its own light. The people who are in both keep their faces, ' +
  'hairstyles and clothes.';

/** The words as they stand on the shot now: a prompt that was changed during the run is honoured. */
export function promptOf(
  prompt: string,
  { continues, isElsewhere, castLines }: Pick<PlannedScene, 'continues' | 'isElsewhere' | 'castLines'>,
): string {
  const words = withoutCastLines(prompt).trim();
  const goesOn = isElsewhere ? CONTINUES_ELSEWHERE : CONTINUES;
  const before = continues ? goesOn : castLines?.trim();
  return before ? `${before}\n\n${words}` : words;
}

/** Whole seconds, as HappyWan takes them. */
export function secondsOf(durationMs: number): number {
  const { min, max } = HAPPYWAN.durationSec;
  return Math.min(Math.max(Math.round(durationMs / 1000), min), max);
}

/**
 * The one take of a scene. `frameId` is null in the estimate of the whole list: the frames do not exist yet, and neither
 * seller has another price for a take with one.
 */
export function sceneItem(
  target: ItemTarget,
  shot: { id: string; prompt: string | null; durationMs: number },
  scene: Pick<PlannedScene, 'continues' | 'isElsewhere' | 'pictures' | 'castLines'>,
  { modelId, resolution, sound }: Pick<ShootPlan, 'modelId' | 'resolution' | 'sound'>,
  frameId: string | null,
): AiJobItem {
  return shotItem(
    target,
    {
      id: shot.id,
      prompt: promptOf(shot.prompt ?? '', scene),
      negativePrompt: null,
      settings: {
        aspectRatio: HAPPYWAN.defaultAspectRatio,
        resolution,
        durationSec: secondsOf(shot.durationMs),
        nativeAudio: sound,
      },
      selectedModelId: null,
      frames: frameId === null ? [] : [{ assetId: frameId, kind: 'FIRST_FRAME' }],
      pictures: scene.continues ? [] : scene.pictures,
    },
    { takes: 1, modelId },
  );
}

export function stateOf(run: Pick<ProductionStageRun, 'state' | 'checkpoint'>): ShootRunState {
  if (run.state === 'RUNNING') return planOf(run).isStopAsked ? 'STOPPING' : 'RUNNING';
  if (run.state === 'SUCCEEDED') return 'FINISHED';
  return run.state === 'FAILED' ? 'FAILED' : 'STOPPED';
}

/** Ends the run before its last scene. Trying again would not help, or would spend something nobody agreed to. */
export class ShootStopped extends Error {
  constructor(
    readonly fault: ShootFault,
    /** For the person: the words of a job or of the gateway. */
    readonly words: string | null = null,
  ) {
    super(words ?? fault);
    this.name = 'ShootStopped';
  }
}

const FAULTS: Readonly<Record<string, ShootFault>> = {
  BUDGET_NOT_SET: 'LIMIT_REACHED',
  BUDGET_EXCEEDED: 'LIMIT_REACHED',
  GENERATION_LIMIT_REACHED: 'LIMIT_REACHED',
  MODEL_NOT_ELIGIBLE: 'MODEL_UNAVAILABLE',
  // Whoever switches generation off ends the run. Switched on again, it must not go on buying by itself.
  FEATURE_DISABLED: 'MODEL_UNAVAILABLE',
  INTEGRATION_AWAITING_CONFIGURATION: 'MODEL_UNAVAILABLE',
  PROMPT_BLOCKED: 'PROMPT_REFUSED',
  GATE_NOT_PASSED: 'SCRIPT_CHANGED',
  NOT_FOUND: 'SCRIPT_CHANGED',
  FORBIDDEN: 'NOT_ALLOWED',
};
export const faultOfCode = (code: string): ShootFault => FAULTS[code] ?? 'INTERNAL';

/** What a refusal means for the run. Null: nobody refused anything, so the same step may work a moment later. */
export function stopOf(error: unknown): ShootStopped | null {
  if (error instanceof ShootStopped) return error;
  return isAppError(error) && error.code in FAULTS ? new ShootStopped(faultOfCode(error.code)) : null;
}
