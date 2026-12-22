/** Fixtures and the render helper of the video-studio tests. No page imports this file. */
import type {
  AiEstimate,
  AiJob,
  AiJobSummary,
  AiModel,
  AiProvider,
  AiResult,
  CharacterContinuity,
  PermissionName,
  Shot,
} from '@platform/contracts';
import type { ReactElement } from 'react';
import { person, renderAs } from '@/features/account/testing';
import type { AiModelOption } from './logic';

export const PROJECT_ID = '0192f0c1-0000-7000-8000-0000000000a1';
export const SHOT_ID = '0192f0c1-0000-7000-8000-0000000000b1';
export const SCENE_ID = '0192f0c1-0000-7000-8000-0000000000c1';
export const WAN_ID = '0192f0c1-0000-7000-8000-0000000000d1';
export const KLEIN_ID = '0192f0c1-0000-7000-8000-0000000000d2';
export const SEEDANCE_ID = '0192f0c1-0000-7000-8000-0000000000d3';
export const LTX_ID = '0192f0c1-0000-7000-8000-0000000000d4';

const NOW = '2026-12-20T10:00:00.000Z';

export const STUDIO_PERMISSIONS: PermissionName[] = [
  'studio.generate',
  'studio.project.read',
  'studio.project.edit',
];

/** Renders as a studio producer; pass more permissions for the admin views. `segment` 'ru' renders in Russian. */
export function renderStudio(
  ui: ReactElement,
  {
    segment = 'en',
    permissions = STUDIO_PERMISSIONS,
  }: { segment?: string; permissions?: PermissionName[] } = {},
) {
  return renderAs(person({ roles: ['producer'], permissions }), ui, segment);
}

export const option = (change: Partial<AiModelOption> = {}): AiModelOption => ({
  modelId: WAN_ID,
  key: 'wan22.ti2v5b',
  providerName: 'Local OSS (ComfyUI)',
  modelFamily: 'Wan 2.2 TI2V-5B',
  version: '2.2-5b',
  eligible: true,
  exclusionReasons: [],
  isRecommended: true,
  routingScore: null,
  estimateMicrosUsd: 0,
  qualityRatingAvg: null,
  qualityRatingCount: 0,
  p50LatencyMs: null,
  errorRate24h: null,
  circuit: 'CLOSED',
  capabilities: {
    selfHosted: true,
    supports9x16: true,
    durationSec: { min: 1, max: 5 },
    references: { imagesMax: 0, videosMax: 0, audioMax: 0, firstFrame: true, lastFrame: false },
    license: 'Apache-2.0',
  },
  ...change,
});

export const paidOption = (change: Partial<AiModelOption> = {}): AiModelOption =>
  option({
    modelId: SEEDANCE_ID,
    key: 'bytedance.seedance',
    providerName: 'ByteDance',
    modelFamily: 'Seedance 1.0 Pro',
    version: '1.0',
    eligible: false,
    isRecommended: false,
    exclusionReasons: ['PROVIDER_NOT_CONFIGURED', 'BUDGET_NOT_RESERVABLE'],
    estimateMicrosUsd: null,
    capabilities: { supports9x16: true, durationSec: { min: 2, max: 10 } },
    ...change,
  });

export const modelOptions = (items: AiModelOption[], routingMode: 'QUALITY' | 'PINNED' = 'QUALITY') => ({
  routingMode,
  items,
});

export const estimate = (change: Partial<AiEstimate> & { etaSec?: number | null } = {}): AiEstimate =>
  ({
    estimateToken: 'estimate-token-0123456789abcdef',
    expiresAt: NOW,
    items: [],
    totalMicrosUsd: 0,
    reserveMicrosUsd: 0,
    budgets: [],
    approval: { required: false, reasons: [], thresholdMicrosUsd: 0 },
    blockers: [],
    warnings: [],
    etaSec: 200,
    ...change,
  }) as AiEstimate;

let jobCounter = 0;
export const job = (change: Partial<AiJobSummary> = {}): AiJobSummary => {
  jobCounter += 1;
  return {
    id: `0192f0c1-0000-7000-8000-${String(jobCounter).padStart(12, '0')}`,
    taskType: 'VIDEO_GENERATION',
    status: 'QUEUED',
    priority: 5,
    label: 'Shot 1.2',
    projectId: PROJECT_ID,
    episodeId: null,
    sceneId: SCENE_ID,
    shotId: SHOT_ID,
    characterId: null,
    campaignId: null,
    localizationJobId: null,
    selectedModelId: WAN_ID,
    modelKey: 'wan22.ti2v5b',
    qualityStage: 'DRAFT',
    attemptCount: 0,
    maxAttempts: 3,
    progressPct: null,
    estimateMicrosUsd: 0,
    reservedMicrosUsd: 0,
    actualCostMicrosUsd: 0,
    safetyStatus: 'PENDING',
    errorClass: null,
    errorCode: null,
    errorMessage: null,
    requestedBy: { id: 'u1', displayName: 'Aida' },
    isTest: false,
    queuedAt: `2026-12-20T09:${String(jobCounter % 60).padStart(2, '0')}:00.000Z`,
    startedAt: null,
    nextAttemptAt: null,
    finishedAt: null,
    cancelRequestedAt: null,
    ...change,
  };
};

export const result = (change: Partial<AiResult> = {}): AiResult => ({
  id: '0192f0c1-0000-7000-8000-0000000000e1',
  jobId: 'job',
  kind: 'VIDEO',
  asset: {
    id: '0192f0c1-0000-7000-8000-0000000000f1',
    kind: 'VIDEO',
    status: 'READY',
    mimeType: 'video/mp4',
    originalFilename: 'take.mp4',
    sizeBytes: 1000,
    durationMs: 3040,
    width: 704,
    height: 1280,
    projectId: PROJECT_ID,
    rightsType: 'ORIGINAL_AI',
    scanStatus: 'CLEAN',
    isTest: false,
    thumbnailUrl: 'https://media.example.test/thumb.jpg',
    createdAt: NOW,
  } as AiResult['asset'],
  text: null,
  json: null,
  durationMs: 3040,
  width: 704,
  height: 1280,
  seed: '2',
  safetyStatus: 'PASSED',
  isSelected: false,
  qualityRating: null,
  createdAt: NOW,
  ...change,
});

export const jobDetail = (
  summary: AiJobSummary,
  results: AiResult[] = [],
  input: Record<string, unknown> = {},
): AiJob =>
  ({
    ...summary,
    routingMode: 'QUALITY',
    promptTemplate: null,
    input: {
      prompt: 'She turns to the window. Cinematic film scene, realistic physics, natural motion.',
      settings: { resolution: '704x1280', durationSec: 3.04, fps: 24, count: 1, seed: 2 },
      ...input,
    },
    forPublication: false,
    fallbackCount: 0,
    maxFallbacks: 0,
    manualRetryCount: 0,
    costCapMicrosUsd: null,
    budgetApprovedBy: null,
    budgetApprovedAt: null,
    cancelReason: null,
    deadLetteredAt: null,
    idempotencyKey: 'k',
    attempts: [],
    costLines: [],
    results,
    allowedActions: [],
  }) as AiJob;

export const shot = (change: Partial<Shot> = {}): Shot => ({
  id: SHOT_ID,
  sceneId: SCENE_ID,
  sceneNumber: 1,
  shotNumber: 2,
  description: null,
  cameraMovement: null,
  framing: null,
  durationMs: 2500,
  prompt: null,
  negativePrompt: null,
  promptState: 'MISSING',
  settings: { aspectRatio: '9:16', resolution: '704x1280', durationSec: 3.04, fps: 24 },
  references: [],
  characterIds: [],
  locationId: null,
  status: 'DRAFT',
  selectedModelId: null,
  selectedTake: null,
  activeJob: null,
  estimateMicrosUsd: 0,
  ...change,
});

export const castMember = (change: Partial<CharacterContinuity> = {}): CharacterContinuity =>
  ({
    sceneId: SCENE_ID,
    characterId: '0192f0c1-0000-7000-8000-000000000c99',
    characterName: 'Lena',
    characterVersion: 1,
    identityVersionId: null,
    outfitId: null,
    hair: null,
    injuries: null,
    objects: [],
    emotionalState: null,
    exitState: null,
    ...change,
  }) as CharacterContinuity;

export const registryModel = (change: Partial<AiModel> = {}): AiModel =>
  ({
    id: WAN_ID,
    providerId: 'p-local',
    providerName: 'Local OSS (ComfyUI)',
    key: 'wan22.ti2v5b',
    modelFamily: 'Wan 2.2 TI2V-5B',
    providerModelId: 'wan2.2_ti2v_5B_fp16',
    version: '2.2-5b',
    modality: 'VIDEO',
    taskTypes: ['VIDEO_GENERATION'],
    lifecycle: 'GA',
    isEnabled: true,
    costClass: 'CHEAP',
    capabilities: { selfHosted: true, supports9x16: true, license: 'Apache-2.0' },
    supportedLanguages: [],
    commercialUseAllowed: true,
    termsCheckedAt: '2026-12-16T00:00:00.000Z',
    maxConcurrency: 1,
    rpm: null,
    wallTimeoutSec: 1800,
    releaseDate: null,
    retirementDate: null,
    sourceUrls: [],
    verifiedAt: null,
    qualityRatingAvg: null,
    qualityRatingCount: 0,
    p50LatencyMs: null,
    errorRate24h: null,
    adminNotes: null,
    circuit: { state: 'CLOSED', openedAt: null, halfOpenAt: null, lastErrorClass: null },
    routing: [],
    publicationBlockers: [],
    currentPrices: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...change,
  }) as AiModel;

export const provider = (change: Partial<AiProvider> = {}): AiProvider =>
  ({
    id: 'p-local',
    key: 'local-oss',
    displayName: 'Local OSS (ComfyUI)',
    adapterKey: 'comfyui',
    status: 'ACTIVE',
    baseUrl: null,
    authScheme: 'NONE',
    modalities: ['VIDEO', 'IMAGE'],
    apiRegions: [],
    termsUrl: null,
    termsCheckedAt: null,
    commercialUseAllowed: true,
    trainsOnCustomerData: false,
    attributionRequired: null,
    dataRetentionNotes: null,
    isMock: false,
    activeKeyCount: 0,
    modelCount: 2,
    circuit: 'CLOSED',
    errorRate24h: null,
    p50LatencyMs: null,
    lastHealthCheckAt: null,
    lastHealthStatus: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...change,
  }) as AiProvider;

export const page = <T,>(items: T[]) => ({ items, nextCursor: null });
