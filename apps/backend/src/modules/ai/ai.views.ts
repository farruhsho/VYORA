import {
  ModelCapabilitiesSchema,
  type AiJob,
  type AiJobSummary,
  type AiResult,
  type MediaAssetSummary,
  type ModelCapabilities,
} from '@platform/contracts';
import type {
  AiModel,
  GenerationAttempt,
  GenerationCostLine,
  GenerationJob,
  GenerationResult,
  MediaAsset,
  Prisma,
} from '@prisma/client';

export const iso = (date: Date): string => date.toISOString();
export const isoOrNull = (date: Date | null | undefined): string | null => (date ? date.toISOString() : null);
export const isoDate = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);
/** Micro-USD stored as bigint, answered as an integer number. */
export const micros = (value: bigint): number => Number(value);

/** Statuses after which nothing happens to a job any more. */
export const FINAL_STATUSES = ['SUCCEEDED', 'FAILED_NEEDS_REVIEW', 'CANCELLED', 'REJECTED_SAFETY'] as const;
export const isFinal = (status: string): boolean => (FINAL_STATUSES as readonly string[]).includes(status);

export const JOB_INCLUDE = {
  selectedModel: { select: { key: true } },
} satisfies Prisma.GenerationJobInclude;
export type JobRow = GenerationJob & { selectedModel: Pick<AiModel, 'key'> | null };

export const JOB_DETAIL_INCLUDE = {
  selectedModel: { select: { key: true } },
  attempts: {
    orderBy: { attemptNo: 'asc' },
    include: { model: { select: { key: true } }, provider: { select: { key: true } } },
  },
  costLines: { orderBy: { createdAt: 'asc' }, include: { model: { select: { key: true } } } },
  results: { orderBy: { createdAt: 'asc' }, include: { asset: true } },
} satisfies Prisma.GenerationJobInclude;
export type JobDetailRow = JobRow & {
  attempts: (GenerationAttempt & { model: { key: string }; provider: { key: string } })[];
  costLines: (GenerationCostLine & { model: { key: string } })[];
  results: (GenerationResult & { asset: MediaAsset | null })[];
};

/** What the job is, in the words of the studio: «Дубль 2/3» for a take of a shot. */
export function labelOf(job: Pick<GenerationJob, 'taskType' | 'input'>): string {
  const take = (job.input as { take?: { index?: number; of?: number } } | null)?.take;
  const position = take && typeof take.index === 'number' && take.of ? ` ${take.index + 1}/${take.of}` : '';
  switch (job.taskType) {
    case 'VIDEO_GENERATION':
      return `Дубль${position}`;
    case 'IMAGE_GENERATION':
    case 'CHARACTER_SHEET':
      return `Кадр${position}`;
    default:
      return `${job.taskType}${position}`;
  }
}

export function jobSummaryOf(job: JobRow, people: ReadonlyMap<string, string> = new Map()): AiJobSummary {
  return {
    id: job.id,
    taskType: job.taskType,
    status: job.status,
    priority: job.priority,
    label: labelOf(job),
    projectId: job.projectId,
    episodeId: job.episodeId,
    sceneId: job.sceneId,
    shotId: job.shotId,
    characterId: job.characterId,
    campaignId: job.campaignId,
    localizationJobId: job.localizationJobId,
    selectedModelId: job.selectedModelId,
    modelKey: job.selectedModel?.key ?? null,
    qualityStage: job.qualityStage,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    // Only a provider that reports progress may fill it. ComfyUI does over its socket, which is P2 (spec 9.9).
    progressPct: null,
    estimateMicrosUsd: job.estimateMicrosUsd === null ? null : micros(job.estimateMicrosUsd),
    reservedMicrosUsd: micros(job.reservedMicrosUsd),
    actualCostMicrosUsd: micros(job.actualCostMicrosUsd),
    safetyStatus: job.safetyStatus,
    errorClass: job.errorClass,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    requestedBy: job.requestedById
      ? { id: job.requestedById, displayName: people.get(job.requestedById) ?? '' }
      : null,
    isTest: job.isTest,
    queuedAt: iso(job.queuedAt),
    startedAt: isoOrNull(job.startedAt),
    nextAttemptAt: isoOrNull(job.nextAttemptAt),
    finishedAt: isoOrNull(job.finishedAt),
    cancelRequestedAt: isoOrNull(job.cancelRequestedAt),
  };
}

/** Set while a paid take still runs: the seller was asked to stop and answered that it had already begun. */
export const CANCEL_TOO_LATE = 'CANCEL_TOO_LATE';

/** Set by reconcile when the provider confirmed it has no request for the job: nothing runs, so a resend is safe. */
export const NOT_FOUND_AT_PROVIDER = 'NOT_FOUND_AT_PROVIDER';

/**
 * Whether a failed job may be priced again. Never after a content rejection, and never while the state at the provider
 * is unknown (BR-1226), except when reconcile confirmed the provider does not have it.
 */
export function failureIsRetryable(job: Pick<GenerationJob, 'errorClass' | 'errorCode'>): boolean {
  if (job.errorClass === 'CONTENT_REJECTED') return false;
  if (job.errorClass === 'UNKNOWN_STATE') return job.errorCode === NOT_FOUND_AT_PROVIDER;
  return true;
}

/** Never a blind resubmission: a job whose state at the provider is unknown has no retry (BR-1226). */
export function allowedActionsOf(job: GenerationJob): AiJob['allowedActions'] {
  const actions: AiJob['allowedActions'] = [];
  if (!isFinal(job.status) && job.cancelRequestedAt === null) actions.push('CANCEL');
  if (job.status === 'FAILED_NEEDS_REVIEW') {
    actions.push('EDIT_INPUT');
    if (failureIsRetryable(job)) actions.push('RETRY');
  }
  if (job.status === 'PENDING_APPROVAL') actions.push('APPROVE_SPEND');
  return actions;
}

export function assetSummaryOf(asset: MediaAsset, thumbnailUrl: string | null): MediaAssetSummary {
  return {
    id: asset.id,
    kind: asset.kind,
    status: asset.status,
    mimeType: asset.mimeType,
    originalFilename: asset.originalFilename,
    sizeBytes: asset.sizeBytes === null ? null : Number(asset.sizeBytes),
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    projectId: asset.projectId,
    rightsType: asset.rightsType,
    scanStatus: asset.scanStatus,
    isTest: asset.isTest,
    // The file itself is read through the media routes (signed access url), never from the provider.
    thumbnailUrl,
    createdAt: iso(asset.createdAt),
  };
}

export function resultOf(
  result: GenerationResult & { asset: MediaAsset | null },
  thumbnails: ReadonlyMap<string, string>,
): AiResult {
  return {
    id: result.id,
    jobId: result.jobId,
    kind: result.kind,
    asset: result.asset ? assetSummaryOf(result.asset, thumbnails.get(result.asset.id) ?? null) : null,
    text: result.text,
    json: (result.json ?? null) as AiResult['json'],
    durationMs: result.durationMs,
    width: result.width,
    height: result.height,
    seed: result.seed,
    safetyStatus: result.safetyStatus,
    isSelected: result.isSelected,
    qualityRating: result.qualityRating,
    createdAt: iso(result.createdAt),
  };
}

/** `thumbnails`: signed address of the small picture per asset id. */
export function jobDetailOf(
  job: JobDetailRow,
  people: ReadonlyMap<string, string> = new Map(),
  thumbnails: ReadonlyMap<string, string> = new Map(),
): AiJob {
  return {
    ...jobSummaryOf(job, people),
    routingMode: job.routingMode,
    promptTemplate: null,
    input: (job.input ?? {}) as AiJob['input'],
    forPublication: job.forPublication,
    fallbackCount: job.fallbackCount,
    maxFallbacks: job.maxFallbacks,
    manualRetryCount: job.manualRetryCount,
    costCapMicrosUsd: job.costCapMicrosUsd === null ? null : micros(job.costCapMicrosUsd),
    budgetApprovedBy: job.budgetApprovalById
      ? { id: job.budgetApprovalById, displayName: people.get(job.budgetApprovalById) ?? '' }
      : null,
    budgetApprovedAt: isoOrNull(job.budgetApprovedAt),
    cancelReason: job.cancelReason,
    deadLetteredAt: isoOrNull(job.deadLetteredAt),
    idempotencyKey: job.idempotencyKey,
    attempts: job.attempts.map((attempt) => ({
      id: attempt.id,
      attemptNo: attempt.attemptNo,
      modelId: attempt.modelId,
      modelKey: attempt.model.key,
      providerKey: attempt.provider.key,
      isFallback: attempt.isFallback,
      isManualRetry: attempt.isManualRetry,
      status: attempt.status,
      priceVersion: attempt.priceVersion,
      estimateMicrosUsd: attempt.estimateMicrosUsd === null ? null : micros(attempt.estimateMicrosUsd),
      providerRequestId: attempt.providerRequestId,
      submittedAt: isoOrNull(attempt.submittedAt),
      completedAt: isoOrNull(attempt.completedAt),
      statusChecks: attempt.statusChecks,
      latencyMs: attempt.latencyMs,
      errorClass: attempt.errorClass,
      errorCode: attempt.errorCode,
      errorMessage: attempt.errorMessage,
    })),
    costLines: job.costLines.map((line) => ({
      attemptNo: line.attemptNo,
      modelKey: line.model.key,
      priceVersion: line.priceVersion,
      unit: line.unit,
      units: Number(line.units),
      estimatedMicrosUsd: micros(line.estimatedMicrosUsd),
      actualMicrosUsd: micros(line.actualMicrosUsd),
      source: line.source,
    })),
    results: job.results.map((result) => resultOf(result, thumbnails)),
    allowedActions: allowedActionsOf(job),
  };
}

const CAPABILITY_KEYS = new Set(Object.keys(ModelCapabilitiesSchema.shape));

/**
 * The contract keys of `ai_models.capabilities`. The registry stores more (recipe, timings, VRAM); the contract schema
 * is strict, so those stay on the server until the contract has fields for them.
 */
export function contractCapabilities(stored: unknown): ModelCapabilities {
  const source = (stored ?? {}) as Record<string, unknown>;
  const picked = Object.fromEntries(Object.entries(source).filter(([key]) => CAPABILITY_KEYS.has(key)));
  const parsed = ModelCapabilitiesSchema.safeParse(picked);
  if (parsed.success) return parsed.data;
  // Keep what is valid key by key, so one bad value does not hide the rest.
  const valid: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(picked)) {
    if (ModelCapabilitiesSchema.safeParse({ [key]: value }).success) valid[key] = value;
  }
  return valid as ModelCapabilities;
}
