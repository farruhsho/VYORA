/**
 * Quality director reviews, technical QC, premium generation of approved drafts.
 * Schemas for routes/quality.routes.ts. Name prefixes: Quality*, Qc*. Conventions: README.md.
 *
 * Brief 5 pipeline: draft, director review, premium, technical QA, mastering. Only what fails is generated again. An
 * automated reviewer never approves alone where a person is required, and an attractiveness score never blocks (brief 4).
 */
import { z } from 'zod';
import {
  AI_MAX_JOBS_PER_ACTION,
  AI_SPEND_SHAPE,
  AiCriterionKeySchema,
  AiJobSummarySchema,
  AiResultSchema,
  AiStaffRefSchema,
} from './ai';
import {
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  UsdMicrosSchema,
  pageQuery,
  queryBoolean,
  queryList,
  sortBy,
  text,
} from './common';
import {
  QcResultSchema,
  QcSubjectTypeSchema,
  QualityStageSchema,
  QualitySubjectSchema,
  QualityVerdictSchema,
  ReviewerKindSchema,
} from './generated/enums';
import { MediaAssetSummarySchema } from './media';
import { GateStatusSchema, RenderJobSchema } from './studio';

// ---- criteria ----------------------------------------------------------------------------------

/** Scorecard of brief 5. The server can weight or skip them per rubric version, but these keys keep their meaning. */
export const QUALITY_CRITERIA = {
  VISUAL: [
    'visual.skin',
    'visual.facial_expressions',
    'visual.anatomy',
    'visual.eyes',
    'visual.hair',
    'visual.clothing',
    'visual.lighting',
    'visual.shadows',
    'visual.reflections',
    'visual.movement',
    'visual.object_interaction',
    'visual.camera_stability',
    'visual.composition',
    'visual.depth_of_field',
    'visual.color_grading',
    'visual.environment',
  ],
  AUDIO: [
    'audio.dialogue',
    'audio.emotional_performance',
    'audio.voice_consistency',
    'audio.pronunciation',
    'audio.lip_sync',
    'audio.music_balance',
    'audio.sound_effects',
    'audio.noise',
    'audio.transitions',
  ],
} as const;
export const QualityCriterionSchema = z.enum([...QUALITY_CRITERIA.VISUAL, ...QUALITY_CRITERIA.AUDIO]);
export type QualityCriterion = z.infer<typeof QualityCriterionSchema>;

/** People rate 1..5 and the database stores 0..100: a rating is multiplied by 20. */
export const QUALITY_RATING_FACTOR = 20;

export const QualityRubricSchema = z.object({
  version: z.string(),
  criteria: z.array(
    z.object({
      criterion: QualityCriterionSchema,
      group: z.enum(['VISUAL', 'AUDIO']),
      weight: z.number(),
      /** Lowest passing score, 0..100. */
      passMark: z.number(),
      /** Stages in which it is judged. */
      stages: z.array(QualityStageSchema),
      guidance: z.string(),
    }),
  ),
  /** Automatic new takes per shot and stage before a person decides (UR-01). */
  autoRegenerationLimit: z.int(),
});
export type QualityRubric = z.infer<typeof QualityRubricSchema>;

/** AWAITING_CONFIGURATION: no model is enabled for QUALITY_REVIEW, so only people review. */
const REVIEWER_STATE = z.object({
  state: z.enum(['READY', 'AWAITING_CONFIGURATION']),
  modelId: IdSchema.nullable(),
  modelKey: z.string().nullable(),
});

// ---- reviews -----------------------------------------------------------------------------------

export const QualityReviewScoreSchema = z.object({
  criterion: AiCriterionKeySchema,
  /** Null: the reviewer did not measure it. */
  score: z.number().min(0).max(100).nullable(),
  /** Only for people. */
  rating: z.int().min(1).max(5).nullable(),
  passed: z.boolean().nullable(),
  atMs: z.int().nullable(),
  /** Evidence of the model or note of the person. */
  note: z.string().nullable(),
  /** Set when a person accepted the failed criterion. */
  waiver: z.object({ reason: z.string(), by: AiStaffRefSchema, at: IsoDateTimeSchema }).nullable(),
});

export const QualityReviewSchema = z.object({
  id: IdSchema,
  subjectType: QualitySubjectSchema.exclude(['BENCHMARK_RESULT']),
  projectId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  sceneId: IdSchema.nullable(),
  shotId: IdSchema.nullable(),
  /** The exact take that was reviewed. */
  generationResultId: IdSchema.nullable(),
  qcReportId: IdSchema.nullable(),
  stage: QualityStageSchema.nullable(),
  reviewerKind: ReviewerKindSchema,
  reviewerModel: z.object({ id: IdSchema, key: z.string(), version: z.string().nullable() }).nullable(),
  reviewer: AiStaffRefSchema.nullable(),
  rubricVersion: z.string(),
  overallScore: z.number().min(0).max(100),
  verdict: QualityVerdictSchema,
  summary: z.string().nullable(),
  scores: z.array(QualityReviewScoreSchema),
  /** Notes for the next take, ready to edit. Null when nothing failed. */
  suggestedInstruction: z.string().nullable(),
  regenerationJobId: IdSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type QualityReview = z.infer<typeof QualityReviewSchema>;
export const ListQualityReviewsQuerySchema = pageQuery({
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  sceneId: IdSchema.optional(),
  shotId: IdSchema.optional(),
  generationResultId: IdSchema.optional(),
  stage: queryList(QualityStageSchema).optional(),
  verdict: queryList(QualityVerdictSchema).optional(),
  reviewerKind: ReviewerKindSchema.optional(),
  sort: sortBy(['createdAt'], '-createdAt'),
});

/**
 * Decision of a person. APPROVED moves the shot to the next stage, REGENERATE sends only this shot back, FIX_IN_POST moves
 * it on with a task for the editor. The review itself starts no paid job: the new take is a separate action with
 * `reviewId`, after the producer read the estimate.
 */
export const CreateQualityReviewRequestSchema = z
  .strictObject({
    subjectType: QualitySubjectSchema.exclude(['BENCHMARK_RESULT']),
    /** Shot, scene or episode. */
    subjectId: IdSchema,
    stage: QualityStageSchema,
    /** Take that was watched. A newer selected take gives APPROVAL_VOID. Not used for an episode. */
    generationResultId: IdSchema.optional(),
    decision: QualityVerdictSchema.exclude(['NEEDS_HUMAN']),
    scores: z
      .array(
        z.strictObject({
          criterion: QualityCriterionSchema,
          rating: z.int().min(1).max(5),
          passed: z.boolean(),
          atMs: z.int().min(0).max(3_600_000).optional(),
          note: text(1, 1000).optional(),
        }),
      )
      .max(25),
    /** Failed criteria that the person accepts on purpose. */
    waivers: z
      .array(z.strictObject({ criterion: QualityCriterionSchema, reason: text(10, 1000) }))
      .max(25)
      .default([]),
    /** What must change. Goes into the prompt of the next take. */
    summary: text(1, 4000).optional(),
  })
  .refine(
    (r) => r.subjectType === 'EPISODE' || r.generationResultId !== undefined || r.subjectType === 'SCENE',
    {
      path: ['generationResultId'],
      error: 'Name the take that was reviewed',
    },
  )
  .refine((r) => r.decision !== 'REGENERATE' || r.subjectType !== 'EPISODE', {
    path: ['decision'],
    error: 'Send back single shots or scenes, not the whole episode',
  })
  .refine((r) => r.decision === 'APPROVED' || r.summary !== undefined, {
    path: ['summary'],
    error: 'Say what must change',
  })
  .refine((r) => r.decision !== 'REGENERATE' || r.scores.some((s) => !s.passed), {
    path: ['scores'],
    error: 'Mark the criteria that failed',
  })
  .refine((r) => new Set(r.scores.map((s) => s.criterion)).size === r.scores.length, {
    path: ['scores'],
    error: 'A criterion appears twice',
  });
export type CreateQualityReviewRequest = z.infer<typeof CreateQualityReviewRequestSchema>;

export const RunQualityReviewRequestSchema = z.strictObject({
  stage: QualityStageSchema.extract(['DIRECTOR_REVIEW', 'TECHNICAL_QA']),
  /** Default: every shot that waits in this stage. */
  shotIds: z.array(IdSchema).min(1).max(AI_MAX_JOBS_PER_ACTION).optional(),
  modelId: IdSchema.optional(),
  ...AI_SPEND_SHAPE,
});

/** Use a draft in the final film, for example when no premium model is configured. The reason is kept. */
export const AcceptQualityDraftRequestSchema = z.strictObject({
  generationResultId: IdSchema,
  reason: text(10, 1000),
});

export const StartQualityPremiumRequestSchema = z.strictObject({
  shots: z
    .array(
      z.strictObject({
        shotId: IdSchema,
        /** Failed review of an earlier premium take. Its notes are added to the prompt. */
        reviewId: IdSchema.optional(),
        instruction: text(1, 2000).optional(),
      }),
    )
    .min(1)
    .max(AI_MAX_JOBS_PER_ACTION),
  /** Default: the routing rule of the premium stage, based on approved benchmark recommendations (A43). */
  modelId: IdSchema.optional(),
  ...AI_SPEND_SHAPE,
});

// ---- board (S26) -------------------------------------------------------------------------------

export const QualityCardSchema = z.object({
  projectId: IdSchema,
  episodeId: IdSchema,
  episodeNumber: z.int(),
  sceneId: IdSchema,
  sceneNumber: z.int(),
  shotId: IdSchema,
  shotNumber: z.int(),
  stage: QualityStageSchema,
  state: z.enum([
    'NOT_STARTED',
    'QUEUED',
    'RUNNING',
    'READY',
    'IN_REVIEW',
    /** The limit of automatic takes is used up, or the model was not sure. */
    'NEEDS_HUMAN',
    'SENT_BACK',
    'FAILED',
    'PASSED',
    'AWAITING_CONFIGURATION',
  ]),
  /** Upstream change that returned the card to DRAFT. */
  staleReason: z.string().nullable(),
  take: z
    .object({ takeNo: z.int(), stage: QualityStageSchema.nullable(), result: AiResultSchema })
    .nullable(),
  latestReview: z
    .object({
      id: IdSchema,
      reviewerKind: ReviewerKindSchema,
      verdict: QualityVerdictSchema,
      overallScore: z.number(),
      blockingCriterion: z.string().nullable(),
      atMs: z.int().nullable(),
    })
    .nullable(),
  autoRegenerations: z.int(),
  costMicrosUsd: UsdMicrosSchema,
  activeJob: AiJobSummarySchema.nullable(),
});
export type QualityCard = z.infer<typeof QualityCardSchema>;

export const QualityMasterSchema = z.object({
  /** Id of the video asset. */
  id: IdSchema,
  episodeId: IdSchema,
  timelineVersion: z.int().nullable(),
  isCurrent: z.boolean(),
  asset: MediaAssetSummarySchema.nullable(),
  render: RenderJobSchema.nullable(),
  /** G5 runs on this file, because it is what viewers get (UR-12). */
  qc: z.object({ reportId: IdSchema, result: QcResultSchema, isStale: z.boolean() }).nullable(),
  createdAt: IsoDateTimeSchema,
});
export type QualityMaster = z.infer<typeof QualityMasterSchema>;

export const QualityBoardSchema = z.object({
  episodeId: IdSchema,
  episodeNumber: z.int(),
  rubricVersion: z.string(),
  automatedReviewer: REVIEWER_STATE,
  columns: z.array(
    z.object({
      stage: QualityStageSchema,
      state: z.enum(['ACTIVE', 'PAUSED_BUDGET', 'AWAITING_CONFIGURATION']),
      spentMicrosUsd: UsdMicrosSchema,
      /** For the shots that still have to pass the stage. Null when a price is unknown. */
      estimateMicrosUsd: UsdMicrosSchema.nullable(),
      cards: z.array(QualityCardSchema),
    }),
  ),
  mastering: z.object({
    /** Shots that still block the master. */
    openShotIds: z.array(IdSchema),
    current: QualityMasterSchema.nullable(),
  }),
});
export type QualityBoard = z.infer<typeof QualityBoardSchema>;

/** Review list over all projects of the caller. */
export const ListQualityQueueQuerySchema = pageQuery({
  projectId: IdSchema.optional(),
  stage: queryList(QualityStageSchema).optional(),
  /** Default: only cards that wait for a person. */
  needsHuman: queryBoolean().default(true),
});

export const ListQualityMastersQuerySchema = pageQuery({});
export const CreateQualityMasterRequestSchema = z.strictObject({
  timelineVersion: z.int().min(1),
});

// ---- technical QC (S21, gate G5) ---------------------------------------------------------------

export const QcCheckSchema = z.object({
  /** For example `duration`, `black_segment`, `av_offset`, `true_peak`. */
  check: z.string(),
  result: QcResultSchema,
  isBlocking: z.boolean(),
  /** Measured value and limit, with the unit. Null = could not be measured, which is never a pass. */
  value: z.string().nullable(),
  threshold: z.string().nullable(),
  detail: z.string().nullable(),
  /** Places in the video. */
  ranges: z.array(z.object({ startMs: z.int(), endMs: z.int() })),
  /** Where it can be fixed. */
  fixIn: z.enum(['SCENE', 'AUDIO', 'SUBTITLES', 'TIMELINE', 'MASTER']).nullable(),
  sceneId: IdSchema.nullable(),
});
export const QcReportSchema = z.object({
  id: IdSchema,
  subjectType: QcSubjectTypeSchema,
  episodeId: IdSchema.nullable(),
  videoAssetId: IdSchema.nullable(),
  audioTrackId: IdSchema.nullable(),
  subtitleTrackId: IdSchema.nullable(),
  sceneId: IdSchema.nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  result: QcResultSchema,
  blockingFailures: z.int(),
  warnings: z.int(),
  checks: z.array(QcCheckSchema),
  thresholdsVersion: z.string(),
  /** The file, the script or a track changed since. The report no longer counts for G5. */
  isStale: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type QcReport = z.infer<typeof QcReportSchema>;
export const ListQcReportsQuerySchema = pageQuery({
  subjectType: queryList(QcSubjectTypeSchema).optional(),
  languageCode: LanguageCodeSchema.optional(),
  videoAssetId: IdSchema.optional(),
  result: queryList(QcResultSchema).optional(),
  sort: sortBy(['createdAt'], '-createdAt'),
});
/** Runs on our own workers and costs nothing at a provider. */
export const StartQcRequestSchema = z.strictObject({
  /** Default: the current master. */
  videoAssetId: IdSchema.optional(),
  /** Only the tracks of one language. */
  languageCode: LanguageCodeSchema.optional(),
});

export const QcChecklistItemKeySchema = z.enum([
  'storyContinuity',
  'characterConsistency',
  /** At most three flashes per second. */
  'flashSafety',
  'subtitleReadability',
]);
export const QcChecklistSchema = z.object({
  episodeId: IdSchema,
  /** Master the ticks belong to. A new master clears them. */
  videoAssetId: IdSchema.nullable(),
  gate: GateStatusSchema,
  items: z.array(
    z.object({
      key: QcChecklistItemKeySchema,
      confirmed: z.boolean(),
      note: z.string().nullable(),
      by: AiStaffRefSchema.nullable(),
      at: IsoDateTimeSchema.nullable(),
    }),
  ),
});
export type QcChecklist = z.infer<typeof QcChecklistSchema>;
export const SetQcChecklistRequestSchema = z.strictObject({
  videoAssetId: IdSchema,
  items: z
    .array(
      z.strictObject({
        key: QcChecklistItemKeySchema,
        confirmed: z.boolean(),
        note: text(1, 1000).nullable().optional(),
      }),
    )
    .min(1)
    .max(4),
});
