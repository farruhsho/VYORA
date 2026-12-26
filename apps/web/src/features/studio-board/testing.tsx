/** Fixtures of the studio-screen tests. No page imports this file. */
import type {
  GateStatus,
  Project,
  RenderFilm,
  RenderJob,
  Scene,
  SceneSummary,
  Script,
  ScriptVersion,
  StudioEpisode,
} from '@platform/contracts';
import { json, stubApi, type Call } from '../../../test/network';
import { PROJECT_ID, SCENE_ID, modelOptions, option, page } from '@/features/video-studio/testing';

export const EPISODE_ID = '0192f0c1-0000-7000-8000-0000000000e9';
export const SCENE_2_ID = '0192f0c1-0000-7000-8000-0000000000c2';
export const VERSION_ID = '0192f0c1-0000-7000-8000-0000000000f9';
export const ME_ID = '0192f0c1-0000-7000-8000-000000000001';
const NOW = '2026-12-20T10:00:00.000Z';

export const gate = (change: Partial<GateStatus> = {}): GateStatus => ({
  gate: 'G4_SCENE_OUTPUT',
  languageCode: null,
  state: 'NOT_READY',
  artifactId: null,
  artifactVersion: null,
  latestDecision: null,
  missing: [],
  ...change,
});

export const project = (change: Partial<Project> = {}): Project =>
  ({
    id: PROJECT_ID,
    contentType: 'SERIES',
    title: 'Ранг: Пепел',
    logline: null,
    seriesId: null,
    status: 'DRAFT',
    column: 'PRODUCTION',
    owner: { id: ME_ID, displayName: 'Aida' },
    posterUrl: null,
    publishedEpisodeCount: 0,
    targetEpisodeCount: null,
    currentEpisodeNumber: null,
    nextGate: null,
    blockerCount: 0,
    budget: null,
    updatedAt: NOW,
    targetAudience: null,
    targetEpisodeDurationSec: null,
    originalLanguageCode: 'ru',
    publishable: true,
    allowedProviderRegions: [],
    defaultRoutingMode: 'QUALITY',
    setup: {},
    members: [],
    createdAt: NOW,
    ...change,
  }) as Project;

export const episode = (change: Partial<StudioEpisode> = {}): StudioEpisode => ({
  id: EPISODE_ID,
  projectId: PROJECT_ID,
  seriesId: '0192f0c1-0000-7000-8000-0000000000aa',
  episodeNumber: 1,
  title: null,
  status: 'DRAFT',
  currentStage: null,
  scriptStatus: 'APPROVED',
  scriptVersion: 1,
  gates: [gate({ gate: 'G1_SCRIPT', state: 'APPROVED' })],
  updatedAt: NOW,
  ...change,
});

export const scriptVersion = (change: Partial<ScriptVersion> = {}): ScriptVersion =>
  ({
    id: VERSION_ID,
    episodeId: EPISODE_ID,
    version: 1,
    status: 'APPROVED',
    title: null,
    runtimeEstimateSec: 30,
    changeNote: null,
    createdBy: null,
    createdAt: NOW,
    content: {
      scenes: [
        {
          id: 's1',
          heading: { setting: 'EXT', locationId: null, locationName: 'КРЫША', timeOfDay: 'НОЧЬ' },
          blocks: [{ id: 'b1', type: 'ACTION', text: 'Она подходит к краю.' }],
        },
      ],
    },
    context: {
      storyBibleVersionId: null,
      storyBibleVersion: null,
      episodeSummaryIds: [],
      promptTemplateVersionId: null,
      modelId: null,
      generationJobId: null,
    },
    checks: [],
    continuityCheckedAt: null,
    removedFromBoard: [],
    gate: gate({ gate: 'G1_SCRIPT', state: 'APPROVED' }),
    ...change,
  }) as ScriptVersion;

export const script = (change: Partial<Script> = {}): Script =>
  ({
    episodeId: EPISODE_ID,
    brief: { goal: null, beats: [], cliffhanger: null, targetRuntimeSec: null, notes: null },
    current: scriptVersion(),
    approvedVersion: 1,
    draft: null,
    staleReasons: [],
    ...change,
  }) as Script;

export const sceneSummary = (change: Partial<SceneSummary> = {}): SceneSummary => ({
  id: SCENE_ID,
  episodeId: EPISODE_ID,
  scriptVersionId: VERSION_ID,
  sceneNumber: 1,
  heading: 'Крыша — ночь',
  status: 'DRAFT',
  version: 3,
  durationTargetMs: null,
  thumbnailUrl: null,
  shotCount: 0,
  readyShotCount: 0,
  gate: gate(),
  staleReasons: [],
  ...change,
});

export const scene = (change: Partial<Scene> = {}): Scene =>
  ({
    ...sceneSummary(),
    projectId: PROJECT_ID,
    locationId: null,
    timeOfDay: null,
    mood: null,
    visualStyle: null,
    cameraDirection: null,
    lighting: null,
    audioRequirements: null,
    negativePrompt: null,
    selectedModelId: null,
    dialogue: [],
    characters: [],
    continuityRules: [],
    references: [],
    shots: [],
    generationBlockers: [],
    updatedAt: NOW,
    ...change,
  }) as Scene;

/** A finished film of the episode without anything to say about it. */
export const filmJob = (
  change: Partial<Omit<RenderJob, 'film'>> = {},
  film: Partial<RenderFilm> = {},
): RenderJob => ({
  id: 'film-1',
  kind: 'EPISODE_ASSEMBLY',
  quality: 'PREVIEW',
  status: 'SUCCEEDED',
  priority: 5,
  projectId: PROJECT_ID,
  projectTitle: null,
  episodeId: EPISODE_ID,
  episodeNumber: 1,
  videoAssetId: null,
  localizationJobId: null,
  outputs: [{ assetId: 'film-file', role: 'episode-video' }],
  film: {
    takes: [],
    skippedShotIds: [],
    missing: [],
    width: 720,
    height: 1280,
    durationMs: 72_000,
    canBeEpisodeVideo: true,
    isOutdated: false,
    notes: [],
    ...film,
  },
  progressPct: 100,
  attempts: 1,
  maxAttempts: 2,
  errorCode: null,
  errorMessage: null,
  computeSeconds: 60,
  requestedBy: null,
  queuedAt: NOW,
  startedAt: NOW,
  finishedAt: NOW,
  cancelRequestedAt: null,
  ...change,
});

type Answer = (call: Call) => Response | undefined;

/** The common answers of a studio screen (model options, jobs, estimates); `own` answers first. */
export function stubStudio(own: Answer) {
  return stubApi((call) => {
    const answer = own(call);
    if (answer) return answer;
    const { route } = call;
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option()]));
    if (route.startsWith('GET /api/v1/ai/jobs')) return json(page([]));
    if (route.startsWith('GET /api/v1/studio/renders?')) return json(page([]));
    if (route === 'POST /api/v1/ai/estimates')
      return json({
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
      });
    return undefined;
  });
}
