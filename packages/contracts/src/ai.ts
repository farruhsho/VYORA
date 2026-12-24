/**
 * AI gateway: estimates, jobs, providers, models, routing, budgets, prompts, benchmarks.
 * Schemas for routes/ai.routes.ts. Name prefixes: Ai*. Conventions: README.md.
 *
 * Spending rule (BR-1201..1204): nothing paid starts before the caller has seen its price. Every route that can spend
 * money takes `AI_SPEND_SHAPE` and answers with `aiRunOf(...)`:
 *   1. without `estimateToken` it prices the action and starts nothing;
 *   2. the same body plus the returned token starts exactly that action, or waits for an approver above the limits.
 * The token is bound to the body and the caller and expires. Use a new Idempotency-Key for step 2, because its body differs.
 *
 * Every amount is in micro-USD. These routes are for staff only; a viewer never sees a provider cost.
 */
import { z } from 'zod';
import {
  DATE_RANGE_SHAPE,
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  OVERRIDE_REASON_SHAPE,
  UrlSchema,
  UsdMicrosSchema,
  pageQuery,
  queryBoolean,
  queryList,
  sortBy,
  text,
} from './common';
import {
  AiAuthSchemeSchema,
  AiCostClassSchema,
  AiErrorClassSchema,
  AiModalitySchema,
  AiModelLifecycleSchema,
  AiProviderStatusSchema,
  AiTaskTypeSchema,
  BudgetScopeSchema,
  CircuitStateSchema,
  ConfigScopeSchema,
  CostLineSourceSchema,
  CredentialStatusSchema,
  DeadLetterStatusSchema,
  GenerationAttemptStatusSchema,
  GenerationJobStatusSchema,
  GenerationResultKindSchema,
  PriceUnitSchema,
  PromptTemplateStatusSchema,
  QualityStageSchema,
  ReferenceKindSchema,
  RoutingModeSchema,
  RunStatusSchema,
  SafetyStatusSchema,
} from './generated/enums';
import { MediaAssetSummarySchema } from './media';
import { ONE_PROMPT } from './one-prompt-limits';
import { ClipPlanSchema } from './one-prompt-schema';

// ---- shared ------------------------------------------------------------------------------------

/** A colleague shown in studio and admin screens. Never carries an email address. */
export const AiStaffRefSchema = z.object({ id: IdSchema, displayName: z.string() });
export type AiStaffRef = z.infer<typeof AiStaffRefSchema>;

/** Free-form JSON object, for provider parameters and template variables. */
export const AiJsonObjectSchema = z.record(z.string().min(1).max(64), z.json());

/** Positive spending limit chosen by a person. The upper bound only catches typing errors (1,000,000 USD). */
export const AiSpendLimitSchema = z.int().min(1).max(1_000_000_000_000);

/** BR-1232: one user action starts at most 50 jobs. */
export const AI_MAX_JOBS_PER_ACTION = 50;

// ---- model capabilities and generation settings ------------------------------------------------

const maxCount = z.int().min(0).max(1000).nullable();
const flag = z.boolean().nullable();

/**
 * `ai_models.capabilities`. A missing key does not apply to the model, null means nobody has verified it. Routing treats
 * null as "no" (BR-1241). Values come from the provider's documentation in `sourceUrls`, never from memory.
 */
export const ModelCapabilitiesSchema = z
  .strictObject({
    // video and image
    durationSec: z.strictObject({ min: z.number().min(0).nullable(), max: z.number().min(0).nullable() }),
    resolutions: z.array(text(1, 32)).max(20).nullable(),
    maxResolution: text(1, 32).nullable(),
    aspectRatios: z
      .array(z.string().regex(/^\d{1,2}:\d{1,2}$/))
      .max(20)
      .nullable(),
    supports9x16: flag,
    maxFps: z.int().min(1).max(240).nullable(),
    nativeAudio: flag,
    references: z.strictObject({
      imagesMax: maxCount,
      videosMax: maxCount,
      audioMax: maxCount,
      firstFrame: flag,
      lastFrame: flag,
    }),
    negativePrompt: flag,
    seed: flag,
    edit: flag,
    extend: flag,
    cameraControl: flag,
    transparentBackground: flag,
    vectorSvg: flag,
    // voice
    maxInputChars: z.int().min(1).nullable(),
    sampleRateHz: z.array(z.int().min(8000).max(192_000)).max(10).nullable(),
    voiceCloning: flag,
    voiceDesign: flag,
    multiSpeaker: flag,
    emotionControl: flag,
    timestamps: flag,
    visemes: flag,
    // music
    minSec: z.number().min(0).nullable(),
    maxSec: z.number().min(0).nullable(),
    vocals: flag,
    instrumental: flag,
    audioReference: flag,
    videoReference: flag,
    stems: flag,
    inpaint: flag,
    // text
    maxInputTokens: z.int().min(1).nullable(),
    maxOutputTokens: z.int().min(1).nullable(),
    structuredOutput: flag,
    vision: flag,
    // integration
    api: z.strictObject({ job: flag, webhook: flag }),
    selfHosted: flag,
    license: text(1, 120).nullable(),
    contentRestrictions: text(1, 1000).nullable(),
    note: text(1, 1000).nullable(),
  })
  .partial();
export type ModelCapabilities = z.infer<typeof ModelCapabilitiesSchema>;

/**
 * Parameters of a generation: `ai_configurations.settings` (defaults), `shots.settings` and job inputs. A value the chosen
 * model cannot do makes it ineligible; the gateway never changes a parameter silently.
 */
export const GenerationSettingsSchema = z
  .strictObject({
    resolution: text(1, 32),
    /** Publishable video is always 9:16 (BR-1010). Other ratios are for marketing images. */
    aspectRatio: z.enum(['9:16', '16:9', '1:1', '4:5', '3:4', '2:3']),
    durationSec: z.number().min(0.5).max(600),
    fps: z.int().min(12).max(60),
    seed: z.int().min(0),
    nativeAudio: z.boolean(),
    quality: z.enum(['DRAFT', 'STANDARD', 'HIGH']),
    /** Variants per job. */
    count: z.int().min(1).max(8),
    // text
    effort: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    maxOutputTokens: z.int().min(1).max(200_000),
    // voice
    speed: z.number().min(0.5).max(2),
    stability: z.number().min(0).max(1),
    // audio files
    sampleRateHz: z.int().min(8000).max(192_000),
    instrumental: z.boolean(),
    /**
     * One prompt that became several shots of one clip. `text` is what he wrote, `prompt` of the job is what is sent; `plan` is
     * null when the text goes out undivided. Read a stored plan back with `checkPlan` of one-prompt.ts.
     */
    onePrompt: z.strictObject({
      text: text(1, ONE_PROMPT.maxTextChars),
      how: z.enum(['shots', 'story', 'single']),
      plan: ClipPlanSchema.nullable(),
    }),
  })
  .partial();
export type GenerationSettings = z.infer<typeof GenerationSettingsSchema>;

// ---- what a job is for -------------------------------------------------------------------------

export const AiJobTargetSchema = z.strictObject({
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  sceneId: IdSchema.optional(),
  shotId: IdSchema.optional(),
  characterId: IdSchema.optional(),
  campaignId: IdSchema.optional(),
});
export type AiJobTarget = z.infer<typeof AiJobTargetSchema>;

export const AiReferenceInputSchema = z.strictObject({ assetId: IdSchema, kind: ReferenceKindSchema });

/**
 * Input of a free-standing job. The gateway checks it against the task type: for example TTS needs `text`, `languageCode`
 * and `voiceProfileId`. Studio actions with their own route (scenes, scripts, dubbing) build this from stored data.
 */
export const AiJobInputSchema = z.strictObject({
  prompt: text(1, 20_000).optional(),
  negativePrompt: text(1, 4000).optional(),
  /** Text to speak, translate or classify. */
  text: text(1, 40_000).optional(),
  /** What to change, for a rewrite or a new version of an existing output. */
  instruction: text(1, 4000).optional(),
  languageCode: LanguageCodeSchema.optional(),
  targetLanguageCode: LanguageCodeSchema.optional(),
  voiceProfileId: IdSchema.optional(),
  /** File to work on: upscale, lip sync, transcription, audio clean-up. */
  sourceAssetIds: z.array(IdSchema).max(20).optional(),
  references: z.array(AiReferenceInputSchema).max(30).optional(),
  promptTemplateVersionId: IdSchema.optional(),
  variables: AiJsonObjectSchema.optional(),
  settings: GenerationSettingsSchema.optional(),
});
export type AiJobInput = z.infer<typeof AiJobInputSchema>;

export const AiJobItemSchema = z.strictObject({
  taskType: AiTaskTypeSchema,
  target: AiJobTargetSchema,
  input: AiJobInputSchema,
  /** Omit to let routing choose (BR-1240). A chosen model must still pass every hard filter. */
  modelId: IdSchema.optional(),
  routingMode: RoutingModeSchema.exclude(['PINNED']).optional(),
  qualityStage: QualityStageSchema.extract(['DRAFT', 'PREMIUM']).optional(),
});
export type AiJobItem = z.infer<typeof AiJobItemSchema>;

const AiJobItemsSchema = z.array(AiJobItemSchema).min(1).max(AI_MAX_JOBS_PER_ACTION);

// ---- estimate ----------------------------------------------------------------------------------

/** Spread into the body of every route that can spend money. */
export const AI_SPEND_SHAPE = {
  /** Omit to get the estimate and start nothing. */
  estimateToken: z.string().min(16).max(512).optional(),
  /**
   * The most the whole action may cost, tax included. Above it the estimate has a blocker (MODEL_NOT_ELIGIBLE with the
   * reason `cost-cap`) and nothing starts. Required to start a job whose price is unknown (BR-1202).
   */
  costCapMicrosUsd: AiSpendLimitSchema.optional(),
  /** Shown to the approver when the action needs one. */
  approvalNote: text(1, 1000).optional(),
} as const;

/** VAT or a similar tax the seller adds to the listed price. The estimate, the reservation and the limits include it. */
export const AiPriceTaxSchema = z.object({
  percent: z.number().min(0).max(100),
  /** For the screen, for example "НДС 12 % для клиентов из Кыргызстана". */
  note: z.string(),
  sourceUrl: z.string().nullable(),
});

/** How the price of a paid cloud model was counted (D-045). Absent on models that cost nothing. */
export const AiEstimatePricingSchema = z.object({
  /** Who sells the model: the same model can have two sellers with different prices. */
  seller: z.string(),
  /** Price region of the account of the seller. "global" when the seller has one price list. */
  region: z.string(),
  resolution: z.string(),
  /** Output seconds of one take. */
  seconds: z.number(),
  /** Listed price of one output second at this moment, before tax. */
  perSecondMicrosUsd: UsdMicrosSchema,
  /** All takes, before tax. */
  netMicrosUsd: UsdMicrosSchema,
  taxMicrosUsd: UsdMicrosSchema,
  tax: AiPriceTaxSchema.nullable(),
  /** The price ends by itself at this moment; a confirmation signed before it is refused after it. */
  validUntil: IsoDateTimeSchema.nullable(),
  /** What else the owner should know, for example that the credit of the seller is prepaid. */
  note: z.string().nullable(),
});
export type AiEstimatePricing = z.infer<typeof AiEstimatePricingSchema>;

/** Prices of a paid cloud model today, for the row of its seller in the model list. */
export const AiSellerPricingSchema = z.object({
  seller: z.string(),
  /** Region of the connected account. Null while the seller is not connected: then `rates` holds every region. */
  region: z.string().nullable(),
  rates: z.array(
    z.object({
      region: z.string(),
      resolution: z.string(),
      /** One output second now, before tax. */
      netPerSecondMicrosUsd: UsdMicrosSchema,
      /** The same with tax, rounded up to a whole micro-dollar for display. */
      perSecondMicrosUsd: UsdMicrosSchema,
      /** End of this price. Null: no end is announced. */
      validUntil: IsoDateTimeSchema.nullable(),
      /** The price that follows by itself, with tax. Null when nothing is announced. */
      nextPerSecondMicrosUsd: UsdMicrosSchema.nullable(),
    }),
  ),
  tax: AiPriceTaxSchema.nullable(),
  note: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  /** When a person last compared the price with the page of the seller. */
  checkedAt: IsoDateTimeSchema.nullable(),
});
export type AiSellerPricing = z.infer<typeof AiSellerPricingSchema>;

export const AiEstimateItemSchema = z.object({
  taskType: AiTaskTypeSchema,
  /** What it is for, for example "Shot 4.2". */
  label: z.string(),
  sceneId: IdSchema.nullable(),
  shotId: IdSchema.nullable(),
  characterId: IdSchema.nullable(),
  languageCode: LanguageCodeSchema.nullable(),
  /** Null when no model is eligible. */
  modelId: IdSchema.nullable(),
  modelKey: z.string().nullable(),
  priceVersion: z.int().nullable(),
  units: z.array(z.object({ unit: PriceUnitSchema, quantity: z.number(), amountMicrosUsd: UsdMicrosSchema })),
  /** Null when the price is not verified. */
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  /** Only on a paid cloud model: seller, region, tax and the end of the price. */
  pricing: AiEstimatePricingSchema.nullable().optional(),
});

export const AiBudgetImpactSchema = z.object({
  scope: BudgetScopeSchema,
  label: z.string(),
  limitMicrosUsd: UsdMicrosSchema,
  remainingMicrosUsd: UsdMicrosSchema,
  /** Remaining after this reservation. Negative when the budget is too small. */
  remainingAfterMicrosUsd: UsdMicrosSchema.nullable(),
});

/** Reasons why the action cannot start at all. The codes equal the error codes the start call would give. */
export const AiBlockerSchema = z.object({
  code: z.enum([
    'BUDGET_NOT_SET',
    'BUDGET_EXCEEDED',
    'GENERATION_LIMIT_REACHED',
    'MODEL_NOT_ELIGIBLE',
    'PROMPT_BLOCKED',
    'CONSENT_RECORD_REQUIRED',
    'GATE_NOT_PASSED',
    'INTEGRATION_AWAITING_CONFIGURATION',
  ]),
  message: z.string(),
  /** Position in `items`. Null when it concerns the whole action. */
  itemIndex: z.int().nullable(),
  /** PROMPT_BLOCKED: the rule and the words it found, as they stand in the text. */
  found: z.object({ rule: z.string(), word: z.string() }).optional(),
});
export type AiBlocker = z.infer<typeof AiBlockerSchema>;

export const AiEstimateSchema = z.object({
  /** Null when the action is blocked. */
  estimateToken: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
  items: z.array(AiEstimateItemSchema),
  /** Null when one of the prices is unknown. */
  totalMicrosUsd: UsdMicrosSchema.nullable(),
  /**
   * What the budgets hold until the result is there: total x `ai.reservation_factor` (BR-1203). A paid cloud model is
   * billed by the seconds of the finished video, which may be a fraction longer than asked, so every take holds the price
   * of one more second, tax included. What is not spent is given back.
   */
  reserveMicrosUsd: UsdMicrosSchema.nullable(),
  budgets: z.array(AiBudgetImpactSchema),
  /** Seconds until all takes are ready, from measured timings and the queue ahead. Null when unknown. */
  etaSec: z.int().nonnegative().nullable().optional(),
  approval: z.object({
    required: z.boolean(),
    reasons: z.array(z.enum(['OVER_JOB_THRESHOLD', 'OVER_EPISODE_BUDGET', 'PRICE_UNKNOWN', 'TOO_MANY_JOBS'])),
    thresholdMicrosUsd: UsdMicrosSchema,
  }),
  blockers: z.array(AiBlockerSchema),
  /** Things the caller should know but may ignore, such as a small originality risk. */
  warnings: z.array(z.string()),
});
export type AiEstimate = z.infer<typeof AiEstimateSchema>;

export const AiEstimateRequestSchema = z.strictObject({ items: AiJobItemsSchema });

// ---- models as seen by a producer --------------------------------------------------------------

/** Hard filters of BR-1241 and BR-1337. */
export const AiExclusionReasonSchema = z.enum([
  'MODEL_DISABLED',
  'MODEL_DEPRECATED',
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_DISABLED',
  'CIRCUIT_OPEN',
  'TASK_NOT_SUPPORTED',
  'ASPECT_NOT_SUPPORTED',
  'DURATION_NOT_SUPPORTED',
  'RESOLUTION_NOT_SUPPORTED',
  'REFERENCES_NOT_SUPPORTED',
  'AUDIO_NOT_SUPPORTED',
  'LANGUAGE_NOT_SUPPORTED',
  'REGION_NOT_ALLOWED',
  'NO_COMMERCIAL_USE',
  'TERMS_OUTDATED',
  'BUDGET_NOT_RESERVABLE',
]);

export const ListAiModelOptionsQuerySchema = z.object({
  taskType: AiTaskTypeSchema,
  projectId: IdSchema.optional(),
  /** With a shot, its duration, references and audio decide which models are eligible. */
  shotId: IdSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  qualityStage: QualityStageSchema.extract(['DRAFT', 'PREMIUM']).optional(),
});

export const AiModelOptionSchema = z.object({
  modelId: IdSchema,
  key: z.string(),
  providerName: z.string(),
  modelFamily: z.string(),
  version: z.string(),
  eligible: z.boolean(),
  exclusionReasons: z.array(AiExclusionReasonSchema),
  /** True for the one model routing would take now. */
  isRecommended: z.boolean(),
  routingScore: z.number().nullable(),
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  qualityRatingAvg: z.number().nullable(),
  qualityRatingCount: z.int(),
  p50LatencyMs: z.int().nullable(),
  errorRate24h: z.number().nullable(),
  circuit: CircuitStateSchema,
  capabilities: ModelCapabilitiesSchema,
  /** Seller and prices of today. Only on a paid cloud model the owner allowed (D-045). */
  pricing: AiSellerPricingSchema.nullable().optional(),
});
export type AiModelOption = z.infer<typeof AiModelOptionSchema>;
export const AiModelOptionsSchema = z.object({
  routingMode: RoutingModeSchema,
  items: z.array(AiModelOptionSchema),
});
export type AiModelOptions = z.infer<typeof AiModelOptionsSchema>;

// ---- jobs --------------------------------------------------------------------------------------

export const AiJobSummarySchema = z.object({
  id: IdSchema,
  taskType: AiTaskTypeSchema,
  status: GenerationJobStatusSchema,
  /** 0 = most urgent, 9 = least. */
  priority: z.int().min(0).max(9),
  label: z.string(),
  projectId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  sceneId: IdSchema.nullable(),
  shotId: IdSchema.nullable(),
  characterId: IdSchema.nullable(),
  campaignId: IdSchema.nullable(),
  localizationJobId: IdSchema.nullable(),
  selectedModelId: IdSchema.nullable(),
  modelKey: z.string().nullable(),
  qualityStage: QualityStageSchema.nullable(),
  attemptCount: z.int(),
  maxAttempts: z.int(),
  /** Only when the provider reports it. */
  progressPct: z.int().min(0).max(100).nullable(),
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  reservedMicrosUsd: UsdMicrosSchema,
  actualCostMicrosUsd: UsdMicrosSchema,
  safetyStatus: SafetyStatusSchema,
  errorClass: AiErrorClassSchema.nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  requestedBy: AiStaffRefSchema.nullable(),
  isTest: z.boolean(),
  queuedAt: IsoDateTimeSchema,
  startedAt: IsoDateTimeSchema.nullable(),
  nextAttemptAt: IsoDateTimeSchema.nullable(),
  finishedAt: IsoDateTimeSchema.nullable(),
  cancelRequestedAt: IsoDateTimeSchema.nullable(),
});
export type AiJobSummary = z.infer<typeof AiJobSummarySchema>;

/** Answer of a route that can spend money: the price, or the started jobs together with the action's own `result`. */
export const aiRunOf = <T extends z.ZodType>(result: T) =>
  z.discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('ESTIMATE'), estimate: AiEstimateSchema }),
    z.object({ outcome: z.literal('STARTED'), jobs: z.array(AiJobSummarySchema), result }),
    /** The jobs exist in state PENDING_APPROVAL. Nothing is reserved or sent to a provider yet (BR-1204). */
    z.object({ outcome: z.literal('PENDING_APPROVAL'), jobs: z.array(AiJobSummarySchema), result }),
  ]);
/** Run of an action that has no result beyond its jobs. */
export const AiRunSchema = aiRunOf(z.null());
export type AiRun = z.infer<typeof AiRunSchema>;

export const CreateAiJobsRequestSchema = z.strictObject({ items: AiJobItemsSchema, ...AI_SPEND_SHAPE });
export type CreateAiJobsRequest = z.infer<typeof CreateAiJobsRequestSchema>;

export const ListAiJobsQuerySchema = pageQuery({
  status: queryList(GenerationJobStatusSchema).optional(),
  taskType: queryList(AiTaskTypeSchema).optional(),
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  sceneId: IdSchema.optional(),
  shotId: IdSchema.optional(),
  characterId: IdSchema.optional(),
  campaignId: IdSchema.optional(),
  modelId: IdSchema.optional(),
  providerId: IdSchema.optional(),
  requestedById: IdSchema.optional(),
  isTest: queryBoolean().optional(),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['queuedAt', 'finishedAt', 'priority', 'actualCostMicrosUsd'], '-queuedAt'),
});

export const AiAttemptSchema = z.object({
  id: IdSchema,
  attemptNo: z.int().min(1),
  modelId: IdSchema,
  modelKey: z.string(),
  providerKey: z.string(),
  isFallback: z.boolean(),
  isManualRetry: z.boolean(),
  status: GenerationAttemptStatusSchema,
  priceVersion: z.int().nullable(),
  estimateMicrosUsd: UsdMicrosSchema.nullable(),
  providerRequestId: z.string().nullable(),
  submittedAt: IsoDateTimeSchema.nullable(),
  completedAt: IsoDateTimeSchema.nullable(),
  statusChecks: z.int(),
  latencyMs: z.int().nullable(),
  errorClass: AiErrorClassSchema.nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
});

export const AiCostLineSchema = z.object({
  attemptNo: z.int(),
  modelKey: z.string(),
  priceVersion: z.int().nullable(),
  unit: PriceUnitSchema,
  units: z.number(),
  estimatedMicrosUsd: UsdMicrosSchema,
  actualMicrosUsd: UsdMicrosSchema,
  source: CostLineSourceSchema,
});

export const AiResultSchema = z.object({
  id: IdSchema,
  jobId: IdSchema,
  kind: GenerationResultKindSchema,
  asset: MediaAssetSummarySchema.nullable(),
  text: z.string().nullable(),
  json: z.json().nullable(),
  durationMs: z.int().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  /** Some providers use 64-bit seeds, so it is text. */
  seed: z.string().nullable(),
  safetyStatus: SafetyStatusSchema,
  isSelected: z.boolean(),
  qualityRating: z.int().min(1).max(5).nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AiResult = z.infer<typeof AiResultSchema>;

export const AiJobSchema = AiJobSummarySchema.extend({
  routingMode: RoutingModeSchema,
  promptTemplate: z.object({ key: z.string(), version: z.int(), versionId: IdSchema }).nullable(),
  /** The validated input as it was sent: prompt, parameters, reference ids (BR-1334). */
  input: AiJsonObjectSchema,
  forPublication: z.boolean(),
  fallbackCount: z.int(),
  maxFallbacks: z.int(),
  manualRetryCount: z.int(),
  costCapMicrosUsd: UsdMicrosSchema.nullable(),
  budgetApprovedBy: AiStaffRefSchema.nullable(),
  budgetApprovedAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  deadLetteredAt: IsoDateTimeSchema.nullable(),
  idempotencyKey: z.string(),
  attempts: z.array(AiAttemptSchema),
  costLines: z.array(AiCostLineSchema),
  results: z.array(AiResultSchema),
  /** What the caller may do now, so the screen never offers a blind resubmission (BR-1222, BR-1226, BR-1228). */
  allowedActions: z.array(z.enum(['CANCEL', 'RETRY', 'EDIT_INPUT', 'APPROVE_SPEND', 'RECONCILE'])),
});
export type AiJob = z.infer<typeof AiJobSchema>;

/** One event of a job stream. The first event is the current state; the stream ends after a final status. */
export const AiJobEventSchema = z.object({
  at: IsoDateTimeSchema,
  job: AiJobSummarySchema,
  /** Last known position in the queue. Null when the job is not waiting. */
  queuePosition: z.int().min(0).nullable(),
});
export type AiJobEvent = z.infer<typeof AiJobEventSchema>;
export const StreamAiJobsQuerySchema = z.object({
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
});

export const CancelAiJobRequestSchema = z.strictObject({ reason: text(1, 500).optional() });

/** Manual retry of the same input (BR-1228). It is a new attempt with a new reservation, so it is priced again. */
export const RetryAiJobRequestSchema = z.strictObject({ modelId: IdSchema.optional(), ...AI_SPEND_SHAPE });

export const RateAiResultRequestSchema = z.strictObject({ rating: z.int().min(1).max(5) });

/** Approve or refuse the jobs of one action that waits for an approver (BR-1204). */
export const DecideAiSpendRequestSchema = z
  .strictObject({
    jobIds: z.array(IdSchema).min(1).max(AI_MAX_JOBS_PER_ACTION),
    decision: z.enum(['APPROVED', 'REJECTED']),
    /** Per job. Required when the price is unknown. */
    costCapMicrosUsd: AiSpendLimitSchema.optional(),
    note: text(1, 1000).optional(),
  })
  .refine((d) => d.decision === 'APPROVED' || d.note !== undefined, {
    path: ['note'],
    error: 'Say why the spend is refused',
  });
export const AiSpendDecisionResultSchema = z.object({ jobs: z.array(AiJobSummarySchema) });

export const ExportAiJobsQuerySchema = ListAiJobsQuerySchema.omit({ cursor: true, limit: true }).extend({
  format: z.enum(['csv', 'json']).default('csv'),
});

// ---- costs and budgets (S22, A12) --------------------------------------------------------------

export const AiCostGroupBySchema = z.enum([
  'PROJECT',
  'EPISODE',
  'SCENE',
  'LANGUAGE',
  'PROVIDER',
  'MODEL',
  'TASK_TYPE',
  'DAY',
]);
const AI_COST_FILTERS = {
  ...DATE_RANGE_SHAPE,
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  taskType: queryList(AiTaskTypeSchema).optional(),
  groupBy: AiCostGroupBySchema.default('PROJECT'),
} as const;
export const AiCostsQuerySchema = z.object(AI_COST_FILTERS);
export const ExportAiCostsQuerySchema = z.object(AI_COST_FILTERS);

export const AiCostReportSchema = z.object({
  spentMicrosUsd: UsdMicrosSchema,
  reservedMicrosUsd: UsdMicrosSchema,
  /** Null when no budget applies to the selection. */
  remainingMicrosUsd: UsdMicrosSchema.nullable(),
  /** BR-1208. Null until an episode in the selection is published. */
  perFinishedMinuteMicrosUsd: UsdMicrosSchema.nullable(),
  /** Never part of the numbers above (BR-808). */
  testSpendMicrosUsd: UsdMicrosSchema,
  cumulative: z.array(z.object({ date: IsoDateSchema, spentMicrosUsd: UsdMicrosSchema })),
  rows: z.array(
    z.object({
      /** Id, code or date of the group. */
      key: z.string(),
      label: z.string(),
      jobCount: z.int(),
      estimatedMicrosUsd: UsdMicrosSchema,
      actualMicrosUsd: UsdMicrosSchema,
    }),
  ),
});
export type AiCostReport = z.infer<typeof AiCostReportSchema>;

export const AiBudgetSchema = z.object({
  id: IdSchema,
  scope: BudgetScopeSchema,
  label: z.string(),
  providerId: IdSchema.nullable(),
  projectId: IdSchema.nullable(),
  episodeId: IdSchema.nullable(),
  userId: IdSchema.nullable(),
  periodStart: IsoDateSchema.nullable(),
  limitMicrosUsd: UsdMicrosSchema,
  reservedMicrosUsd: UsdMicrosSchema,
  spentMicrosUsd: UsdMicrosSchema,
  maxJobs: z.int().nullable(),
  jobCount: z.int(),
  alertsSent: z.array(z.int()),
  version: z.int(),
  updatedAt: IsoDateTimeSchema,
});
export type AiBudget = z.infer<typeof AiBudgetSchema>;

export const ListAiBudgetsQuerySchema = pageQuery({
  scope: queryList(BudgetScopeSchema).optional(),
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  providerId: IdSchema.optional(),
  /** Default: the current period. */
  periodStart: IsoDateSchema.optional(),
});

const budgetLimit = z.int().min(0).max(1_000_000_000_000);
const AI_BUDGET_CHANGE_SHAPE = {
  limitMicrosUsd: budgetLimit,
  maxJobs: z.int().min(0).max(1_000_000).nullable().optional(),
  /** `version` of the budget that was shown. 0 for a budget that does not exist yet. */
  version: z.int().min(0),
  ...OVERRIDE_REASON_SHAPE,
} as const;
/** Monthly and daily budgets apply to the current and all later periods. */
export const SetAiBudgetRequestSchema = z.discriminatedUnion('scope', [
  z.strictObject({
    scope: z.enum(['PLATFORM_MONTHLY', 'PLATFORM_DAILY', 'NONPROD_MONTHLY']),
    ...AI_BUDGET_CHANGE_SHAPE,
  }),
  z.strictObject({ scope: z.literal('PROVIDER_MONTHLY'), providerId: IdSchema, ...AI_BUDGET_CHANGE_SHAPE }),
  z.strictObject({ scope: z.literal('PROJECT'), projectId: IdSchema, ...AI_BUDGET_CHANGE_SHAPE }),
  z.strictObject({ scope: z.literal('EPISODE'), episodeId: IdSchema, ...AI_BUDGET_CHANGE_SHAPE }),
  z.strictObject({
    scope: z.enum(['USER_DAILY', 'USER_MONTHLY']),
    userId: IdSchema,
    ...AI_BUDGET_CHANGE_SHAPE,
  }),
]);

/** A producer asks for a larger project or episode budget (S22). The owner decides. */
export const RequestAiBudgetRequestSchema = z.strictObject({
  scope: BudgetScopeSchema.extract(['PROJECT', 'EPISODE']),
  projectId: IdSchema,
  /** Required for scope EPISODE. */
  episodeId: IdSchema.optional(),
  requestedLimitMicrosUsd: AiSpendLimitSchema,
  reason: text(10, 1000),
});
export const AiBudgetRequestSchema = z.object({
  approvalId: IdSchema,
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']),
  requestedLimitMicrosUsd: UsdMicrosSchema,
  expiresAt: IsoDateTimeSchema,
});

// ---- providers (A09) ---------------------------------------------------------------------------

/** An adapter that exists in the backend code. A provider is one configured use of an adapter. */
export const AiAdapterSchema = z.object({
  key: z.string(),
  displayName: z.string(),
  modalities: z.array(AiModalitySchema),
  authSchemes: z.array(AiAuthSchemeSchema),
  /** A base URL must be one of these hosts (SSRF guard). Self-hosted adapters list the hosts allowed by the server. */
  allowedHosts: z.array(z.string()),
  defaultBaseUrl: z.url().nullable(),
  documentationUrl: z.url().nullable(),
  isMock: z.boolean(),
});
export const AiAdapterListSchema = z.object({ items: z.array(AiAdapterSchema) });

export const AiKeySchema = z.object({
  id: IdSchema,
  providerId: IdSchema,
  providerName: z.string(),
  label: z.string(),
  /** Last four characters. The key itself is never returned. */
  maskedHint: z.string(),
  status: CredentialStatusSchema,
  isTestMode: z.boolean(),
  createdBy: AiStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  lastUsedAt: IsoDateTimeSchema.nullable(),
  rotatedAt: IsoDateTimeSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type AiKey = z.infer<typeof AiKeySchema>;

export const AiProviderSchema = z.object({
  id: IdSchema,
  key: z.string(),
  displayName: z.string(),
  adapterKey: z.string(),
  /** AWAITING_CONFIGURATION until an active key exists (D-007). */
  status: AiProviderStatusSchema,
  baseUrl: z.string().nullable(),
  authScheme: AiAuthSchemeSchema,
  modalities: z.array(AiModalitySchema),
  apiRegions: z.array(z.string()),
  termsUrl: z.string().nullable(),
  termsCheckedAt: IsoDateTimeSchema.nullable(),
  /** Null = not verified. */
  commercialUseAllowed: z.boolean().nullable(),
  trainsOnCustomerData: z.boolean().nullable(),
  attributionRequired: z.string().nullable(),
  dataRetentionNotes: z.string().nullable(),
  isMock: z.boolean(),
  activeKeyCount: z.int(),
  modelCount: z.int(),
  /** Worst circuit of its models. */
  circuit: CircuitStateSchema,
  errorRate24h: z.number().nullable(),
  p50LatencyMs: z.int().nullable(),
  lastHealthCheckAt: IsoDateTimeSchema.nullable(),
  lastHealthStatus: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type AiProvider = z.infer<typeof AiProviderSchema>;

const AI_PROVIDER_SHAPE = {
  displayName: text(1, 100),
  /** https only. The server checks the host against the adapter's list. */
  baseUrl: z
    .url({ protocol: /^https$/ })
    .max(512)
    .nullable()
    .optional(),
  apiRegions: z.array(text(1, 64)).max(50).optional(),
  termsUrl: UrlSchema.max(512).nullable().optional(),
  /** The day a person read the terms (BR-1337). */
  termsCheckedAt: IsoDateTimeSchema.nullable().optional(),
  commercialUseAllowed: z.boolean().nullable().optional(),
  trainsOnCustomerData: z.boolean().nullable().optional(),
  attributionRequired: text(1, 200).nullable().optional(),
  dataRetentionNotes: text(1, 1000).nullable().optional(),
} as const;
export const CreateAiProviderRequestSchema = z.strictObject({
  key: z
    .string()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9_-]+$/),
  adapterKey: text(1, 48),
  authScheme: AiAuthSchemeSchema,
  ...AI_PROVIDER_SHAPE,
});
export const UpdateAiProviderRequestSchema = z.strictObject(AI_PROVIDER_SHAPE).partial();

export const SetAiProviderStateRequestSchema = z.strictObject({
  enabled: z.boolean(),
  ...OVERRIDE_REASON_SHAPE,
});

export const TestAiProviderRequestSchema = z.strictObject({
  /** Default: the active key. */
  keyId: IdSchema.optional(),
});
/** A connection test is free: it lists models or reads the account, and never generates anything (AIE-013). */
export const AiProviderTestSchema = z.object({
  ok: z.boolean(),
  checkedAt: IsoDateTimeSchema,
  latencyMs: z.int().nullable(),
  errorClass: AiErrorClassSchema.nullable(),
  message: z.string().nullable(),
});

// ---- keys (A11) --------------------------------------------------------------------------------

/** Sent once, encrypted at rest, never returned and never logged. */
const AiSecretInputSchema = z.string().min(8).max(16_384);

export const CreateAiKeyRequestSchema = z.strictObject({
  providerId: IdSchema,
  label: text(1, 100),
  secret: AiSecretInputSchema,
  isTestMode: z.boolean().default(false),
  expiresAt: IsoDateTimeSchema.optional(),
});
export const RotateAiKeyRequestSchema = z.strictObject({
  secret: AiSecretInputSchema,
  /** The old key keeps working for running jobs this long, then it is revoked. */
  overlapHours: z.int().min(0).max(168).default(24),
});
export const RevokeAiKeyRequestSchema = z.strictObject({ ...OVERRIDE_REASON_SHAPE });
export const ListAiKeysQuerySchema = pageQuery({
  providerId: IdSchema.optional(),
  status: queryList(CredentialStatusSchema).optional(),
});

// ---- models and prices (A10) -------------------------------------------------------------------

/** Job parameters a price applies to, for example `{ "resolution": "1080p", "audio": true }`. Empty = always. */
export const AiPriceConditionsSchema = z
  .strictObject({
    resolution: text(1, 32),
    region: text(1, 32),
    mode: text(1, 32),
    kind: text(1, 32),
    script: text(1, 32),
    quality: text(1, 32),
    plan: text(1, 32),
    tier: text(1, 32),
    audio: z.boolean(),
    inputVideo: z.boolean(),
  })
  .partial();

export const AiModelPriceSchema = z.object({
  priceVersion: z.int().min(1),
  unit: PriceUnitSchema,
  amountMicrosUsd: UsdMicrosSchema,
  conditions: AiPriceConditionsSchema,
  effectiveFrom: IsoDateTimeSchema,
  effectiveTo: IsoDateTimeSchema.nullable(),
  sourceUrl: z.string().nullable(),
  verifiedAt: IsoDateTimeSchema.nullable(),
});

export const AiModelSchema = z.object({
  id: IdSchema,
  providerId: IdSchema,
  providerName: z.string(),
  key: z.string(),
  modelFamily: z.string(),
  providerModelId: z.string(),
  version: z.string(),
  modality: AiModalitySchema,
  taskTypes: z.array(AiTaskTypeSchema),
  lifecycle: AiModelLifecycleSchema,
  isEnabled: z.boolean(),
  costClass: AiCostClassSchema,
  capabilities: ModelCapabilitiesSchema,
  supportedLanguages: z.array(z.string()),
  commercialUseAllowed: z.boolean(),
  termsCheckedAt: IsoDateTimeSchema.nullable(),
  maxConcurrency: z.int().nullable(),
  rpm: z.int().nullable(),
  wallTimeoutSec: z.int().nullable(),
  releaseDate: IsoDateSchema.nullable(),
  retirementDate: IsoDateSchema.nullable(),
  sourceUrls: z.array(z.string()),
  verifiedAt: IsoDateTimeSchema.nullable(),
  qualityRatingAvg: z.number().nullable(),
  qualityRatingCount: z.int(),
  p50LatencyMs: z.int().nullable(),
  errorRate24h: z.number().nullable(),
  adminNotes: z.string().nullable(),
  circuit: z.object({
    state: CircuitStateSchema,
    openedAt: IsoDateTimeSchema.nullable(),
    halfOpenAt: IsoDateTimeSchema.nullable(),
    lastErrorClass: AiErrorClassSchema.nullable(),
  }),
  /** Task types whose platform default or fallback is this model. */
  routing: z.array(
    z.object({
      taskType: AiTaskTypeSchema,
      role: z.enum(['DEFAULT', 'FALLBACK']),
      position: z.int().nullable(),
    }),
  ),
  /** Empty = may be enabled and used for publishable work. */
  publicationBlockers: z.array(AiExclusionReasonSchema),
  currentPrices: z.array(AiModelPriceSchema),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type AiModel = z.infer<typeof AiModelSchema>;

export const ListAiModelsQuerySchema = pageQuery({
  taskType: AiTaskTypeSchema.optional(),
  modality: queryList(AiModalitySchema).optional(),
  lifecycle: queryList(AiModelLifecycleSchema).optional(),
  providerId: IdSchema.optional(),
  isEnabled: queryBoolean().optional(),
  /** False: the "models to check" list of A43, named somewhere but not verified by us. */
  verified: queryBoolean().optional(),
  q: text(1, 100).optional(),
  sort: sortBy(['key', 'qualityRatingAvg', 'p50LatencyMs', 'createdAt'], 'key'),
});

const AI_MODEL_SHAPE = {
  modelFamily: text(1, 64),
  taskTypes: z.array(AiTaskTypeSchema).min(1).max(40),
  costClass: AiCostClassSchema,
  capabilities: ModelCapabilitiesSchema,
  supportedLanguages: z.array(LanguageCodeSchema).max(200).optional(),
  commercialUseAllowed: z.boolean(),
  termsCheckedAt: IsoDateTimeSchema.nullable().optional(),
  maxConcurrency: z.int().min(1).max(1000).nullable().optional(),
  rpm: z.int().min(1).max(100_000).nullable().optional(),
  wallTimeoutSec: z.int().min(10).max(86_400).nullable().optional(),
  releaseDate: IsoDateSchema.nullable().optional(),
  retirementDate: IsoDateSchema.nullable().optional(),
  sourceUrls: z.array(UrlSchema).max(20).optional(),
  /** The day a person compared this row with the sources. */
  verifiedAt: IsoDateTimeSchema.nullable().optional(),
  adminNotes: text(1, 2000).nullable().optional(),
  lifecycle: AiModelLifecycleSchema,
} as const;
/** A new model is disabled. Enable it after a price, the terms and a key exist. */
export const CreateAiModelRequestSchema = z.strictObject({
  providerId: IdSchema,
  key: z
    .string()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9][a-z0-9._@-]*$/),
  providerModelId: text(1, 200),
  version: text(1, 64),
  modality: AiModalitySchema,
  ...AI_MODEL_SHAPE,
});
export const UpdateAiModelRequestSchema = z
  .strictObject({ ...AI_MODEL_SHAPE, isEnabled: z.boolean() })
  .partial();

/** Creates the next price version and closes the current one. Old jobs keep the version they were priced with. */
export const SetAiModelPricesRequestSchema = z.strictObject({
  effectiveFrom: IsoDateTimeSchema,
  sourceUrl: UrlSchema.max(512),
  verifiedAt: IsoDateTimeSchema,
  prices: z
    .array(
      z.strictObject({
        unit: PriceUnitSchema,
        /** 0 is allowed for self-hosted models. */
        amountMicrosUsd: z.int().min(0).max(1_000_000_000_000),
        conditions: AiPriceConditionsSchema.default({}),
      }),
    )
    .min(1)
    .max(60),
});
export const AiModelPriceHistorySchema = z.object({ items: z.array(AiModelPriceSchema) });

export const CompareAiModelsQuerySchema = z.object({
  modelIds: queryList(IdSchema, 4),
  taskType: AiTaskTypeSchema.optional(),
  ...DATE_RANGE_SHAPE,
});
export const AiModelComparisonSchema = z.object({
  items: z.array(
    z.object({
      modelId: IdSchema,
      modelKey: z.string(),
      jobCount: z.int(),
      failureRate: z.number().nullable(),
      p50LatencyMs: z.int().nullable(),
      costPerOutputSecondMicrosUsd: UsdMicrosSchema.nullable(),
      costPerSuccessMicrosUsd: UsdMicrosSchema.nullable(),
      qualityRatingAvg: z.number().nullable(),
      qualityRatingCount: z.int(),
    }),
  ),
});

// ---- routing (A10, A12) ------------------------------------------------------------------------

export const AiTaskTypeParamsSchema = z.object({ taskType: AiTaskTypeSchema });

export const AiRoutingSchema = z.object({
  taskType: AiTaskTypeSchema,
  scope: ConfigScopeSchema,
  projectId: IdSchema.nullable(),
  defaultModelId: IdSchema.nullable(),
  routingMode: RoutingModeSchema,
  fallbackEnabled: z.boolean(),
  /** In order. Tried only after transient errors, never after a content refusal (BR-1222, BR-1223). */
  fallbackModelIds: z.array(IdSchema),
  /** Null = the platform default per cost class (BR-1221). */
  maxAttempts: z.int().nullable(),
  settings: GenerationSettingsSchema,
  jobCostCapMicrosUsd: UsdMicrosSchema.nullable(),
  version: z.int(),
  updatedBy: AiStaffRefSchema.nullable(),
  updatedAt: IsoDateTimeSchema.nullable(),
});
export type AiRouting = z.infer<typeof AiRoutingSchema>;

export const ListAiRoutingQuerySchema = z.object({
  /** With a project: its overrides where they exist, the platform rows otherwise. */
  projectId: IdSchema.optional(),
});
export const AiRoutingListSchema = z.object({ items: z.array(AiRoutingSchema) });

export const SetAiRoutingRequestSchema = z
  .strictObject({
    /** Omit for the platform default. */
    projectId: IdSchema.optional(),
    defaultModelId: IdSchema.nullable(),
    routingMode: RoutingModeSchema,
    fallbackEnabled: z.boolean(),
    fallbackModelIds: z.array(IdSchema).max(5),
    maxAttempts: z.int().min(1).max(5).nullable(),
    settings: GenerationSettingsSchema,
    jobCostCapMicrosUsd: AiSpendLimitSchema.nullable(),
    /** `version` of the row that was shown. 0 when it does not exist yet. */
    version: z.int().min(0),
  })
  .refine((r) => r.routingMode !== 'PINNED' || r.defaultModelId !== null, {
    path: ['defaultModelId'],
    error: 'A pinned task needs a model',
  })
  .refine((r) => new Set(r.fallbackModelIds).size === r.fallbackModelIds.length, {
    path: ['fallbackModelIds'],
    error: 'A model can be a fallback only once',
  });
export const DeleteAiRoutingQuerySchema = z.object({ projectId: IdSchema });

// ---- safety lists (A12, BR-1330, BR-1331) ------------------------------------------------------

export const AiSafetyTermSchema = z.object({
  id: IdSchema,
  /** PROTECTED_WORK: franchises and characters of others. REAL_PERSON: needs a likeness release. */
  list: z.enum(['PROTECTED_WORK', 'REAL_PERSON']),
  term: z.string(),
  aliases: z.array(z.string()),
  createdAt: IsoDateTimeSchema,
});
export const ListAiSafetyTermsQuerySchema = pageQuery({
  list: AiSafetyTermSchema.shape.list.optional(),
  q: text(1, 100).optional(),
});
export const CreateAiSafetyTermRequestSchema = z.strictObject({
  list: AiSafetyTermSchema.shape.list,
  term: text(2, 200),
  aliases: z.array(text(2, 200)).max(20).default([]),
});

// ---- prompt templates (A13) --------------------------------------------------------------------

export const AiPromptVariableSchema = z.strictObject({
  name: z
    .string()
    .max(64)
    .regex(/^[a-z][A-Za-z0-9_.]*$/),
  type: z.enum(['STRING', 'NUMBER', 'BOOLEAN', 'LIST', 'OBJECT']),
  required: z.boolean(),
  description: text(1, 300),
  example: z.string().max(2000).optional(),
});

export const AiPromptVersionSummarySchema = z.object({
  id: IdSchema,
  templateId: IdSchema,
  version: z.int().min(1),
  status: PromptTemplateStatusSchema,
  createdBy: AiStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  activatedAt: IsoDateTimeSchema.nullable(),
});
export const AiPromptVersionSchema = AiPromptVersionSummarySchema.extend({
  systemPrompt: z.string(),
  userTemplate: z.string(),
  variables: z.array(AiPromptVariableSchema),
  /** JSON Schema of the structured answer. Null for free text. */
  outputSchema: AiJsonObjectSchema.nullable(),
  modelHints: AiJsonObjectSchema.nullable(),
});
export type AiPromptVersion = z.infer<typeof AiPromptVersionSchema>;

export const AiPromptTemplateSummarySchema = z.object({
  id: IdSchema,
  key: z.string(),
  taskType: AiTaskTypeSchema,
  description: z.string().nullable(),
  activeVersion: z.int().nullable(),
  latestVersion: z.int(),
  /** Jobs that used any version in the last 30 days. */
  recentJobCount: z.int(),
  updatedAt: IsoDateTimeSchema,
});
export const AiPromptTemplateSchema = AiPromptTemplateSummarySchema.extend({
  versions: z.array(AiPromptVersionSummarySchema),
  active: AiPromptVersionSchema.nullable(),
});
export type AiPromptTemplate = z.infer<typeof AiPromptTemplateSchema>;

export const ListAiPromptTemplatesQuerySchema = pageQuery({
  taskType: queryList(AiTaskTypeSchema).optional(),
  q: text(1, 100).optional(),
  sort: sortBy(['key', 'updatedAt'], 'key'),
});

/** Versions never change. Saving an edit creates the next one as a draft. */
export const CreateAiPromptVersionRequestSchema = z.strictObject({
  systemPrompt: text(1, 60_000),
  /** Variables are written as `{{character.lena.appearance}}`. An undeclared variable is refused. */
  userTemplate: text(1, 60_000),
  variables: z.array(AiPromptVariableSchema).max(60),
  outputSchema: AiJsonObjectSchema.nullable().optional(),
  modelHints: AiJsonObjectSchema.nullable().optional(),
});
export const CreateAiPromptTemplateRequestSchema = z.strictObject({
  key: z
    .string()
    .max(96)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
  taskType: AiTaskTypeSchema,
  description: text(1, 500).optional(),
  version: CreateAiPromptVersionRequestSchema,
});
export const RenderAiPromptRequestSchema = z.strictObject({
  /** Fill the variables from a real project. */
  projectId: IdSchema.optional(),
  episodeId: IdSchema.optional(),
  shotId: IdSchema.optional(),
  /** Win over the project's values. */
  variables: AiJsonObjectSchema.optional(),
});
/** Text only. Rendering never calls a model. */
export const AiPromptRenderSchema = z.object({
  systemPrompt: z.string(),
  userPrompt: z.string(),
  tokenEstimate: z.int(),
  missingVariables: z.array(z.string()),
});

// ---- operating the queue (A14) -----------------------------------------------------------------

export const AiQueueSchema = z.object({
  /** True when the whole queue is paused. */
  paused: z.boolean(),
  pausedProviderIds: z.array(IdSchema),
  counts: z.array(z.object({ status: GenerationJobStatusSchema, count: z.int() })),
  oldestQueuedAt: IsoDateTimeSchema.nullable(),
  deadLetterCount: z.int(),
  history: z.array(
    z.object({
      at: IsoDateTimeSchema,
      queued: z.int(),
      running: z.int(),
      finished: z.int(),
      failed: z.int(),
    }),
  ),
  providers: z.array(
    z.object({
      providerId: IdSchema,
      providerName: z.string(),
      running: z.int(),
      queued: z.int(),
      failureRate24h: z.number().nullable(),
      circuit: CircuitStateSchema,
    }),
  ),
});
export type AiQueue = z.infer<typeof AiQueueSchema>;

/** Running jobs finish. A paused queue accepts new jobs and sends none. */
export const SetAiQueueStateRequestSchema = z.strictObject({
  paused: z.boolean(),
  /** Omit for the whole queue. */
  providerId: IdSchema.optional(),
  ...OVERRIDE_REASON_SHAPE,
});
export const SetAiJobPriorityRequestSchema = z.strictObject({ priority: z.int().min(0).max(9) });

/** A person looked at the provider's console and says what really happened (BR-1226). */
export const ReconcileAiJobRequestSchema = z.discriminatedUnion('resolution', [
  z.strictObject({
    resolution: z.literal('ATTACH_OUTPUT'),
    /** The provider's output, uploaded by the person. */
    assetId: IdSchema,
    actualCostMicrosUsd: z.int().min(0).max(1_000_000_000_000),
    note: text(10, 1000),
  }),
  z.strictObject({
    resolution: z.literal('MARK_FAILED'),
    /** 0 when the provider did not bill the attempt. */
    actualCostMicrosUsd: z.int().min(0).max(1_000_000_000_000),
    note: text(10, 1000),
  }),
]);

export const AiDeadLetterSchema = z.object({
  id: IdSchema,
  queue: z.string(),
  jobId: IdSchema.nullable(),
  job: AiJobSummarySchema.nullable(),
  attempts: z.int(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  status: DeadLetterStatusSchema,
  resolvedBy: AiStaffRefSchema.nullable(),
  resolvedAt: IsoDateTimeSchema.nullable(),
  resolutionNote: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export const ListAiDeadLettersQuerySchema = pageQuery({
  status: queryList(DeadLetterStatusSchema).optional(),
  sort: sortBy(['createdAt'], '-createdAt'),
});
/** One item at a time, never automatically (BR-1231). A replay reserves budget again. */
export const ResolveAiDeadLetterRequestSchema = z.strictObject({
  action: z.enum(['REPLAY', 'DISCARD']),
  note: text(10, 1000),
});

// ---- benchmarks (A43, brief 5) -----------------------------------------------------------------

/** `visual.skin`, `audio.lip_sync`, `motion.realism`. Equals quality_review_scores.criterion. */
export const AiCriterionKeySchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/);

export const AiRubricItemSchema = z.strictObject({
  criterion: AiCriterionKeySchema,
  weight: z.number().gt(0).max(1),
  guidance: text(1, 1000),
});
/** Weights add up to 1. */
export const AiRubricSchema = z
  .array(AiRubricItemSchema)
  .min(1)
  .max(40)
  .refine((items) => new Set(items.map((i) => i.criterion)).size === items.length, {
    error: 'A criterion appears twice',
  })
  .refine((items) => Math.abs(items.reduce((sum, i) => sum + i.weight, 0) - 1) < 0.001, {
    error: 'The weights must add up to 1',
  });

export const AiBenchmarkPromptInputSchema = z.strictObject({
  key: z
    .string()
    .max(64)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
  prompt: text(1, 20_000),
  negativePrompt: text(1, 4000).nullable().optional(),
  /** The same for every model, including the seed. */
  params: GenerationSettingsSchema,
  referenceAssetIds: z.array(IdSchema).max(30).default([]),
});
export const AiBenchmarkPromptSchema = z.object({
  id: IdSchema,
  key: z.string(),
  prompt: z.string(),
  negativePrompt: z.string().nullable(),
  params: GenerationSettingsSchema,
  references: z.array(MediaAssetSummarySchema),
});

export const AiBenchmarkSuiteSummarySchema = z.object({
  id: IdSchema,
  key: z.string(),
  version: z.int().min(1),
  name: z.string(),
  taskType: AiTaskTypeSchema,
  promptCount: z.int(),
  runCount: z.int(),
  /** Null = draft. A published suite never changes, so old runs stay comparable. */
  publishedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export const AiBenchmarkSuiteSchema = AiBenchmarkSuiteSummarySchema.extend({
  rubric: z.array(AiRubricItemSchema),
  prompts: z.array(AiBenchmarkPromptSchema),
});
export type AiBenchmarkSuite = z.infer<typeof AiBenchmarkSuiteSchema>;

const AI_SUITE_SHAPE = {
  name: text(1, 200),
  rubric: AiRubricSchema,
  prompts: z.array(AiBenchmarkPromptInputSchema).min(1).max(50),
} as const;
export const CreateAiBenchmarkSuiteRequestSchema = z.strictObject({
  /** An existing key creates the next version. */
  key: z
    .string()
    .max(64)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
  taskType: AiTaskTypeSchema,
  ...AI_SUITE_SHAPE,
});
export const UpdateAiBenchmarkSuiteRequestSchema = z.strictObject(AI_SUITE_SHAPE);
export const ListAiBenchmarkSuitesQuerySchema = pageQuery({
  taskType: queryList(AiTaskTypeSchema).optional(),
  published: queryBoolean().optional(),
  sort: sortBy(['createdAt', 'key'], '-createdAt'),
});

export const AiBenchmarkRunSummarySchema = z.object({
  id: IdSchema,
  suiteId: IdSchema,
  suiteKey: z.string(),
  suiteVersion: z.int(),
  taskType: AiTaskTypeSchema,
  modelId: IdSchema,
  modelKey: z.string(),
  status: RunStatusSchema,
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
  sampleCount: z.int(),
  /** Failed outputs stay visible: they count against reliability. */
  failedCount: z.int(),
  costMicrosUsd: UsdMicrosSchema,
  p50LatencyMs: z.int().nullable(),
  overallScore: z.number().min(0).max(100).nullable(),
  raterCount: z.int(),
  /** Fewer than 3 raters or 10 outputs. */
  lowConfidence: z.boolean(),
  notes: z.string().nullable(),
  isTest: z.boolean(),
});
/** Model names are hidden from a rater until the ratings are in, so this detail is not for rating. */
export const AiBenchmarkRunSchema = AiBenchmarkRunSummarySchema.extend({
  results: z.array(
    z.object({
      id: IdSchema,
      promptId: IdSchema,
      sampleNo: z.int().min(1),
      generationJobId: IdSchema.nullable(),
      output: AiResultSchema.nullable(),
      costMicrosUsd: UsdMicrosSchema,
      latencyMs: z.int().nullable(),
      errorClass: AiErrorClassSchema.nullable(),
      scores: z.array(
        z.object({ criterion: AiCriterionKeySchema, average: z.number(), raterCount: z.int() }),
      ),
    }),
  ),
});
export type AiBenchmarkRun = z.infer<typeof AiBenchmarkRunSchema>;

export const ListAiBenchmarkRunsQuerySchema = pageQuery({
  suiteId: IdSchema.optional(),
  modelId: IdSchema.optional(),
  taskType: queryList(AiTaskTypeSchema).optional(),
  status: queryList(RunStatusSchema).optional(),
  ...DATE_RANGE_SHAPE,
  sort: sortBy(['startedAt', 'overallScore', 'costMicrosUsd'], '-startedAt'),
});

/** One run per model, all with the same published suite. */
export const CreateAiBenchmarkRunsRequestSchema = z.strictObject({
  suiteId: IdSchema,
  modelIds: z.array(IdSchema).min(1).max(10),
  samplesPerPrompt: z.int().min(1).max(5).default(1),
  notes: text(1, 2000).optional(),
  ...AI_SPEND_SHAPE,
});
export const AiBenchmarkRunsStartedSchema = z.object({ runs: z.array(AiBenchmarkRunSummarySchema) });

/** Outputs in random order without model, cost or latency. */
export const AiBlindSampleSchema = z.object({
  /** Opaque and different for every rater. */
  sampleToken: z.string(),
  prompt: AiBenchmarkPromptSchema,
  kind: GenerationResultKindSchema,
  mediaUrl: z.url().nullable(),
  text: z.string().nullable(),
  durationMs: z.int().nullable(),
});
export const AiBlindSamplesSchema = z.object({
  rubric: z.array(AiRubricItemSchema),
  items: z.array(AiBlindSampleSchema),
  remaining: z.int(),
});
export const RateAiBlindSamplesRequestSchema = z.strictObject({
  ratings: z
    .array(
      z.strictObject({
        sampleToken: z.string().min(16).max(512),
        scores: z
          .array(
            z.strictObject({
              criterion: AiCriterionKeySchema,
              /** Stored as 0..100 (1 = 0, 5 = 100). */
              score: z.int().min(1).max(5),
              atMs: z.int().min(0).optional(),
              note: text(1, 1000).optional(),
            }),
          )
          .min(1)
          .max(40),
      }),
    )
    .min(1)
    .max(50),
});
/** The models behind the samples, shown only after the ratings are stored. */
export const AiBlindRatingResultSchema = z.object({
  revealed: z.array(z.object({ sampleToken: z.string(), modelId: IdSchema, modelKey: z.string() })),
});

/** Matrix models x criteria of one suite. Every cell says where its value comes from. */
export const AiBenchmarkComparisonSchema = z.object({
  suite: AiBenchmarkSuiteSummarySchema,
  models: z.array(
    z.object({
      modelId: IdSchema,
      modelKey: z.string(),
      /** Null when the model was not run. */
      runId: IdSchema.nullable(),
      state: z.enum(['TESTED', 'AWAITING_CONFIGURATION', 'NOT_TESTED']),
      cells: z.array(
        z.object({
          criterion: z.string(),
          evidence: z.enum(['MEASURED', 'HUMAN_RATED', 'DOCUMENTED', 'NOT_TESTED']),
          value: z.string().nullable(),
          score: z.number().min(0).max(100).nullable(),
          sourceUrl: z.string().nullable(),
        }),
      ),
    }),
  ),
});

export const AiRecommendationSchema = z.object({
  id: IdSchema,
  taskType: AiTaskTypeSchema,
  routingMode: RoutingModeSchema,
  rank: z.int().min(1).max(10),
  modelId: IdSchema,
  modelKey: z.string(),
  currentDefaultModelId: IdSchema.nullable(),
  benchmarkRunId: IdSchema,
  comparedRunIds: z.array(IdSchema),
  recommendedOn: IsoDateSchema,
  /** Older than 90 days. */
  isOutdated: z.boolean(),
  rationale: z.string(),
  acceptedBy: AiStaffRefSchema.nullable(),
  acceptedAt: IsoDateTimeSchema.nullable(),
  supersededAt: IsoDateTimeSchema.nullable(),
});
export type AiRecommendation = z.infer<typeof AiRecommendationSchema>;
export const ListAiRecommendationsQuerySchema = pageQuery({
  taskType: queryList(AiTaskTypeSchema).optional(),
  /** True: also the ones replaced by a newer recommendation. */
  includeSuperseded: queryBoolean().optional(),
});
export const CreateAiRecommendationRequestSchema = z.strictObject({
  taskType: AiTaskTypeSchema,
  routingMode: RoutingModeSchema.exclude(['PINNED']),
  rank: z.int().min(1).max(10).default(1),
  /** A finished run of the recommended model. */
  benchmarkRunId: IdSchema,
  comparedRunIds: z.array(IdSchema).max(20).default([]),
  rationale: text(20, 4000),
});
/** Applying changes the platform routing of that task. Read the current row first: its version must still match. */
export const ApplyAiRecommendationRequestSchema = z.strictObject({
  routingVersion: z.int().min(0),
  role: z.enum(['DEFAULT', 'FIRST_FALLBACK']).default('DEFAULT'),
});
