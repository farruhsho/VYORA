/**
 * An episode shot scene after scene (D-048). The person says yes once to a list of scenes and its price; the server then
 * buys one take after the other. The last frame of a finished take is the first frame of the next one, unless the scene
 * begins anew with the photos of the actors. A «scene» of this screen is one shot of the board: 5 seconds, one prompt.
 */
import { z } from 'zod';
import { AI_MAX_JOBS_PER_ACTION, AI_SPEND_SHAPE, AiReferenceInputSchema } from './ai';
import { IdSchema, IsoDateTimeSchema, UsdMicrosSchema, text } from './common';
import { MediaAssetSummarySchema } from './media';
import { HAPPYWAN } from './video-studio';

/** How one scene of the list begins. */
export const ShootSceneOrderSchema = z
  .strictObject({
    shotId: IdSchema,
    /** With the last frame of the scene before it. A first frame and pictures do not go together. */
    continues: z.boolean(),
    /** Photos of the actors of a scene that begins anew. */
    pictures: z.array(AiReferenceInputSchema).max(HAPPYWAN.maxReferenceImages).default([]),
    /** Who is on which of these pictures (`cast-lines.ts`). */
    castLines: text(1, 4000).optional(),
  })
  .refine(({ continues, pictures }) => !(continues && pictures.length > 0), {
    path: ['pictures'],
    message: 'A scene that continues the one before it has no pictures',
  });
export type ShootSceneOrder = z.infer<typeof ShootSceneOrderSchema>;

export const StartShootRequestSchema = z.strictObject({
  modelId: IdSchema,
  resolution: z.enum(HAPPYWAN.resolutions),
  sound: z.boolean(),
  /** Each once. The server shoots them in the order of the script. */
  scenes: z.array(ShootSceneOrderSchema).min(1).max(AI_MAX_JOBS_PER_ACTION),
  ...AI_SPEND_SHAPE,
});
export type StartShootRequest = z.infer<typeof StartShootRequestSchema>;

export const ShootRunStateSchema = z.enum([
  'RUNNING',
  /** Somebody pressed «Стоп». The take that is being made is paid, so it still comes. */
  'STOPPING',
  'STOPPED',
  'FAILED',
  'FINISHED',
]);
export type ShootRunState = z.infer<typeof ShootRunStateSchema>;

/** Why a run ended before its last scene. */
export const ShootFaultSchema = z.enum([
  'TAKE_FAILED',
  'TAKE_CANCELLED',
  /** A take costs more than the person agreed to. */
  'PRICE_CHANGED',
  'LIMIT_REACHED',
  'MODEL_UNAVAILABLE',
  /** The safety check refused the words. */
  'PROMPT_REFUSED',
  'NO_PROMPT',
  /** The scene is not on the board any more, or its script is not the approved one. */
  'SCRIPT_CHANGED',
  /** Somebody else is shooting this scene. */
  'SCENE_BUSY',
  /** The scene before has no take whose last frame could be used. */
  'NO_FRAME',
  /** The person who started it may not buy takes any more. */
  'NOT_ALLOWED',
  'INTERNAL',
]);
export type ShootFault = z.infer<typeof ShootFaultSchema>;

export const ShootRunSchema = z.object({
  id: IdSchema,
  state: ShootRunStateSchema,
  fault: z
    .object({ code: ShootFaultSchema, shotId: IdSchema.nullable(), message: z.string().nullable() })
    .nullable(),
  shotIds: z.array(IdSchema),
  done: z.int().nonnegative(),
  /** The scenes of a run that ended early which it did not reach and nobody has shot since. */
  left: z.array(IdSchema),
  /** What the person said yes to, and what was spent of it so far. */
  agreedMicrosUsd: UsdMicrosSchema,
  spentMicrosUsd: UsdMicrosSchema,
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
});
export type ShootRun = z.infer<typeof ShootRunSchema>;

export const ShootSceneStateSchema = z.enum([
  'NO_PROMPT',
  /** Nothing was shot yet. */
  'READY',
  /** Its turn in the run comes later. */
  'WAITING',
  /** Its turn is now: the last frame is taken and the take is ordered. */
  'PREPARING',
  'SHOOTING',
  'DONE',
  'FAILED',
]);
export type ShootSceneState = z.infer<typeof ShootSceneStateSchema>;

export const ShootSceneSchema = z.object({
  shotId: IdSchema,
  sceneId: IdSchema,
  sceneNumber: z.int(),
  shotNumber: z.int(),
  heading: z.string().nullable(),
  description: z.string().nullable(),
  /** Its place in the episode. */
  startsAtMs: z.int().nonnegative(),
  durationMs: z.int(),
  prompt: z.string().nullable(),
  state: ShootSceneStateSchema,
  /** The take that the film shows: the chosen one, otherwise the newest. */
  take: z.object({ resultId: IdSchema, asset: MediaAssetSummarySchema }).nullable(),
  /** The last frame of the scene before that the newest take began with. Null when it began in another way. */
  firstFrame: MediaAssetSummarySchema.nullable(),
  /** Since when the take is being made. */
  shootingSince: IsoDateTimeSchema.nullable(),
  /** Why the newest take failed, in the words of its job. */
  error: z.string().nullable(),
});
export type ShootScene = z.infer<typeof ShootSceneSchema>;

export const ShootBoardSchema = z.object({
  episodeId: IdSchema,
  /** The shots of the approved script in their order. Empty while no script is approved. */
  scenes: z.array(ShootSceneSchema),
  /** The newest run, also when it is over. */
  run: ShootRunSchema.nullable(),
});
export type ShootBoard = z.infer<typeof ShootBoardSchema>;
