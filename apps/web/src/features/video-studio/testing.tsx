/** Fixtures and the render helper of the video-studio tests. No page imports this file. */
import type {
  AiEstimate,
  AiJob,
  AiJobSummary,
  AiModel,
  AiProvider,
  AiResult,
  AiSellerPricing,
  CharacterContinuity,
  PermissionName,
  Shot,
} from '@platform/contracts';
import { fireEvent, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { person, renderAs } from '@/features/account/testing';
import corpus from '../../../../../packages/contracts/test/one-prompt.corpus.json';
import { json } from '../../../test/network';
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

/** The prompt of the founder: a man in a black sedan in the night rain. Three shots, the first one of the studio. */
export const HIS_PROMPT = corpus.prompts.find(({ id }) => id === 'p01')!.prompt;
/** Two shots of which the rules are sure, 4 and 3 seconds. */
export const BRIDGE = 'Anna stands on a bridge at night. She throws a ring into the river. She walks away.';
/** The same with a view from outside that the studio adds: 3, 4 and 3 seconds. */
export const CAR =
  'Night. Anna sits in a car in the rain. She reads a message on her phone. She starts to cry.';
/** Three shots of which the rules are not sure, 10 seconds. */
export const DOORS = 'Anna opens the door. She sees the empty room. She drops the keys.';

/** Opens «Ещё настройки» of the clip form. */
export const openMore = () => {
  const button = screen.getByTestId('studio-more');
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
};
/** The line with the name of the model, which stands under «Ещё настройки». */
export const modelLine = () => {
  openMore();
  return screen.getByTestId('studio-model-picker');
};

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

export const FAL_ID = '0192f0c1-0000-7000-8000-0000000000d5';
export const ALIBABA_ID = '0192f0c1-0000-7000-8000-0000000000d6';
export const PRIME_ID = '0192f0c1-0000-7000-8000-0000000000d7';
/** Far away, so no test depends on the day it runs. */
export const SALE_ENDS = '2100-01-14T00:00:00.000Z';

const rates = (
  region: string,
  prices: readonly [string, number][],
  { percent = 0, sale = false }: { percent?: number; sale?: boolean } = {},
): AiSellerPricing['rates'] =>
  prices.map(([resolution, net]) => ({
    region,
    resolution,
    netPerSecondMicrosUsd: net,
    perSecondMicrosUsd: Math.ceil(net * (1 + percent / 100)),
    validUntil: sale ? SALE_ENDS : null,
    nextPerSecondMicrosUsd: sale ? net * 2 : null,
  }));

export const falPricing: AiSellerPricing = {
  seller: 'fal.ai',
  region: 'global',
  rates: rates(
    'global',
    [
      ['480p', 25_000],
      ['720p', 50_000],
      ['1080p', 100_000],
    ],
    { sale: true },
  ),
  tax: null,
  note: null,
  sourceUrl: null,
  checkedAt: null,
};

/** No account connected: the rows of every region. Tokyo comes first by name, Singapore is what the screen shows. */
export const alibabaPricing: AiSellerPricing = {
  seller: 'Alibaba Model Studio',
  region: null,
  rates: [
    ...rates(
      'ap-northeast-1',
      [
        ['480p', 41_256],
        ['720p', 82_513],
        ['1080p', 165_025],
      ],
      { percent: 12 },
    ),
    ...rates(
      'ap-southeast-1',
      [
        ['480p', 50_000],
        ['720p', 100_000],
        ['1080p', 200_000],
      ],
      { percent: 12 },
    ),
  ],
  tax: { percent: 12, note: 'VAT', sourceUrl: null },
  note: null,
  sourceUrl: null,
  checkedAt: null,
};

/** HappyWan at fal.ai with its key in place. */
export const falOption = (change: Partial<AiModelOption> = {}): AiModelOption =>
  option({
    modelId: FAL_ID,
    key: 'fal-ai.happywan@2026-12-07',
    providerName: 'fal.ai',
    modelFamily: 'happywan',
    version: '2026-12-07',
    isRecommended: false,
    estimateMicrosUsd: null,
    pricing: falPricing,
    capabilities: { supports9x16: true, durationSec: { min: 2, max: 45 } },
    ...change,
  });

export const alibabaOption = (change: Partial<AiModelOption> = {}): AiModelOption =>
  falOption({
    modelId: ALIBABA_ID,
    key: 'alibaba.happywan@2026-12-07',
    providerName: 'Alibaba Cloud Model Studio',
    eligible: false,
    exclusionReasons: ['PROVIDER_NOT_CONFIGURED'],
    pricing: alibabaPricing,
    ...change,
  });

export const primeOption = (change: Partial<AiModelOption> = {}): AiModelOption =>
  alibabaOption({
    modelId: PRIME_ID,
    key: 'alibaba.happywan@prime-2026-12-07',
    version: 'prime-2026-12-07',
    ...change,
  });

/** What the server answers for a paid take: 5 seconds at 480p from fal.ai unless told otherwise. */
export const paidEstimate = (
  change: Partial<AiEstimate> = {},
  pricing: Partial<NonNullable<AiEstimate['items'][number]['pricing']>> = {},
): AiEstimate =>
  estimate({
    totalMicrosUsd: 125_000,
    // One second more is held than confirmed: the seller bills the seconds of the finished video.
    reserveMicrosUsd: 150_000,
    etaSec: null,
    items: [
      {
        taskType: 'VIDEO_GENERATION',
        label: 'Take',
        sceneId: null,
        shotId: null,
        characterId: null,
        languageCode: null,
        modelId: FAL_ID,
        modelKey: 'fal-ai.happywan@2026-12-07',
        priceVersion: 1,
        units: [],
        estimateMicrosUsd: 125_000,
        pricing: {
          seller: 'fal.ai',
          region: 'global',
          resolution: '480p',
          seconds: 5,
          perSecondMicrosUsd: 25_000,
          netMicrosUsd: 125_000,
          taxMicrosUsd: 0,
          tax: null,
          validUntil: SALE_ENDS,
          note: null,
          ...pricing,
        },
      },
    ],
    budgets: [
      {
        scope: 'PLATFORM_DAILY',
        label: 'day',
        limitMicrosUsd: 5_000_000,
        remainingMicrosUsd: 5_000_000,
        remainingAfterMicrosUsd: 4_850_000,
      },
      {
        scope: 'PLATFORM_MONTHLY',
        label: 'month',
        limitMicrosUsd: 30_000_000,
        remainingMicrosUsd: 20_000_000,
        remainingAfterMicrosUsd: 19_850_000,
      },
    ],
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

/** The three calls of an upload through our own API. The file is then still in the check: the test answers `getAsset`. */
export const uploadAnswer = (route: string): Response | undefined => {
  if (route === 'POST /api/v1/media/uploads') {
    return json(
      {
        uploadId: PICTURE_ID,
        kind: 'IMAGE',
        filename: 'girl.png',
        status: 'UPLOADING',
        transport: 'API',
        sizeBytes: 4,
        partSizeBytes: 1024,
        partCount: 1,
        uploadedParts: [],
        expiresAt: SALE_ENDS,
      },
      201,
    );
  }
  if (route.startsWith('PUT ')) return json({ partNumber: 1, etag: 'e1' });
  return route.endsWith('/complete') ? json(picture('VALIDATING'), 202) : undefined;
};
export const PICTURE_ID = '0192f0c1-0000-7000-8000-000000000a01';
/** An uploaded picture as `getAsset` gives it. */
export const picture = (status: string) => ({
  ...result().asset,
  id: PICTURE_ID,
  kind: 'IMAGE',
  status,
  mimeType: 'image/png',
  originalFilename: 'girl.png',
  thumbnailUrl: status === 'READY' ? 'https://media.example.test/girl.webp' : null,
});
