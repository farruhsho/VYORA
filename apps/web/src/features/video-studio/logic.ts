/**
 * Pure rules of the video-studio kit: how a model is grouped and labelled, what a job card says, what blocks the Generate
 * button and what the composer sends. No React and no I/O, so every rule has a plain unit test.
 */
import type {
  AiEstimate,
  AiJobSummary,
  AiModel,
  AiModelOptionSchema,
  AiProviderTestSchema,
  GenerationJobStatus,
  GenerationSettings,
} from '@platform/contracts';
import type { z } from 'zod';
import {
  RECIPE,
  durationFromFrames,
  framesFromDuration,
  recipeErrors,
  type LintFinding,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import type { StudioKey } from './messages';

export type AiModelOption = z.infer<typeof AiModelOptionSchema>;
export type AiProviderTest = z.infer<typeof AiProviderTestSchema>;

// ---- models ----------------------------------------------------------------------------------------

export type ModelGroup = 'recommended' | 'local' | 'notInstalled' | 'paid' | 'noAdapter' | 'retired';

export interface ModelView {
  modelId: string;
  key: string;
  version: string;
  name: string;
  providerName: string;
  group: ModelGroup;
  /** Can take a job right now. */
  available: boolean;
  local: boolean;
  paid: boolean;
  /** The local runtime (ComfyUI) did not answer or is not configured. */
  runtimeDown: boolean;
  recommended: boolean;
  /** Why the model cannot be used, as `studio` keys, most important first. */
  reasons: StudioKey[];
  /** The status badge of the catalogue card. */
  status: { key: StudioKey; variant: 'success' | 'neutral' | 'warning' | 'danger' | 'info' };
  /** Largest list price in micro-dollars and its unit, when the registry knows one. */
  price: { amountMicrosUsd: number; unit: string } | null;
  supports9x16: boolean | null;
  maxDurationSec: number | null;
  lastFrame: boolean | null;
  imagesMax: number | null;
  license: string | null;
  commercialUse: boolean | null;
  commercialCheckedAt: string | null;
  taskTypes: string[];
}

const isLocalProvider = (providerName: string, selfHosted: boolean | null | undefined): boolean =>
  selfHosted === true || /local|comfy/i.test(providerName);

/** Turns a model option (`ai.listModelOptions`) and, when the caller may read it, the registry row into one view. */
export function modelView(option: AiModelOption | null, model: AiModel | null = null): ModelView {
  const capabilities = option?.capabilities ?? model?.capabilities ?? {};
  const providerName = option?.providerName ?? model?.providerName ?? '';
  const local = isLocalProvider(providerName, capabilities.selfHosted);
  const reasons = option?.exclusionReasons ?? model?.publicationBlockers ?? [];
  const prices = model?.currentPrices ?? [];
  const top = prices.reduce<(typeof prices)[number] | null>(
    (best, price) => (best === null || price.amountMicrosUsd > best.amountMicrosUsd ? price : best),
    null,
  );
  const listPrice =
    top && top.amountMicrosUsd > 0 ? { amountMicrosUsd: top.amountMicrosUsd, unit: top.unit } : null;
  const disabled = option ? reasons.includes('MODEL_DISABLED') : model ? !model.isEnabled : false;
  const retired = model ? model.lifecycle === 'RETIRED' || model.lifecycle === 'DEPRECATED' : false;
  const paid =
    !local &&
    (listPrice !== null || reasons.includes('BUDGET_NOT_RESERVABLE') || (option?.estimateMicrosUsd ?? 0) > 0);
  const notConfigured = reasons.includes('PROVIDER_NOT_CONFIGURED');
  const runtimeDown = local && !disabled && notConfigured;
  const available = option ? option.eligible : Boolean(model?.isEnabled) && local && !retired;

  const why: StudioKey[] = [];
  if (local && disabled) why.push('model.reason.noFiles');
  if (runtimeDown) why.push('model.reason.comfyDown');
  if (paid) why.push('model.reason.paid');
  if (!local && !paid && (notConfigured || !option)) why.push('model.reason.noAdapter');
  if (!local && !paid && disabled && why.length === 0) why.push('model.reason.disabled');
  if (reasons.includes('NO_COMMERCIAL_USE')) why.push('model.reason.noCommercialUse');
  if (reasons.includes('CIRCUIT_OPEN')) why.push('model.reason.circuitOpen');
  if (why.length === 0 && option && !option.eligible) why.push('model.reason.notEligible');

  let group: ModelGroup;
  if (retired) group = 'retired';
  else if (option?.isRecommended && option.eligible) group = 'recommended';
  else if (local && disabled) group = 'notInstalled';
  else if (local) group = 'local';
  else if (paid) group = 'paid';
  else group = 'noAdapter';

  let status: ModelView['status'];
  if (retired) status = { key: 'model.status.retired', variant: 'neutral' };
  else if (local && disabled) status = { key: 'model.status.noFiles', variant: 'neutral' };
  else if (runtimeDown) status = { key: 'model.status.comfyDown', variant: 'warning' };
  else if (local) status = { key: 'model.status.localWorking', variant: 'success' };
  else if (paid) status = { key: 'model.status.paidAwaiting', variant: 'warning' };
  else status = { key: 'model.status.noAdapter', variant: 'neutral' };

  return {
    modelId: option?.modelId ?? model?.id ?? '',
    key: option?.key ?? model?.key ?? '',
    version: option?.version ?? model?.version ?? '',
    name: option?.modelFamily ?? model?.modelFamily ?? option?.key ?? model?.key ?? '',
    providerName,
    group,
    available,
    local,
    paid,
    runtimeDown,
    recommended: Boolean(option?.isRecommended),
    reasons: available ? [] : why,
    status,
    price: listPrice,
    supports9x16: capabilities.supports9x16 ?? null,
    maxDurationSec: capabilities.durationSec?.max ?? null,
    lastFrame: capabilities.references?.lastFrame ?? null,
    imagesMax: capabilities.references?.imagesMax ?? null,
    license: capabilities.license ?? null,
    commercialUse: model ? model.commercialUseAllowed : null,
    commercialCheckedAt: model?.termsCheckedAt ?? null,
    taskTypes: model?.taskTypes ?? [],
  };
}

export const GROUP_ORDER: readonly ModelGroup[] = [
  'recommended',
  'local',
  'notInstalled',
  'paid',
  'noAdapter',
  'retired',
];

export function groupModels(views: readonly ModelView[]): { group: ModelGroup; items: ModelView[] }[] {
  return GROUP_ORDER.map((group) => ({ group, items: views.filter((view) => view.group === group) })).filter(
    ({ items }) => items.length > 0,
  );
}

/** The model the composer starts with: the routing choice, else the first usable one, else the first local one. */
export function defaultModel(views: readonly ModelView[]): ModelView | null {
  return (
    views.find((view) => view.recommended && view.available) ??
    views.find((view) => view.available) ??
    views.find((view) => view.local && view.group !== 'notInstalled') ??
    views[0] ??
    null
  );
}

// ---- GPU / ComfyUI state -----------------------------------------------------------------------------

export type GpuState = 'ready' | 'down' | 'unconfigured' | 'missingFiles' | 'error' | 'unknown';

/** Reads the free connection test of the local provider. The server's message is kept for the details line. */
export function gpuStateOf(test: AiProviderTest | null | undefined): GpuState {
  if (!test) return 'unknown';
  if (test.ok) return 'ready';
  const message = test.message ?? '';
  if (/COMFYUI_URL/i.test(message)) return 'unconfigured';
  if (/not running|not answering|refused|недоступ|не запущен/i.test(message)) return 'down';
  if (/missing model files|нет файлов модели|awaiting files/i.test(message)) return 'missingFiles';
  return 'error';
}

// ---- jobs ------------------------------------------------------------------------------------------

/** Statuses that still change by themselves: the takes poll every 3 s while one of them is visible (spec 3.3). */
export const UNFINISHED: ReadonlySet<GenerationJobStatus> = new Set([
  'QUEUED',
  'SUBMITTING',
  'RUNNING',
  'UNKNOWN_NEEDS_RECONCILE',
]);
export const isUnfinished = (status: GenerationJobStatus): boolean => UNFINISHED.has(status);
export const POLL_MS = 3000;

export type CardTone = 'neutral' | 'running' | 'done' | 'danger' | 'warning' | 'muted';

export interface CardState {
  tone: CardTone;
  key: StudioKey;
  values?: Record<string, string | number>;
  /** «Отменить» (ai.cancelJob). */
  canCancel: boolean;
  /** «Повторить» (ai.retryJob). Never while the state at ComfyUI is unknown (spec 3.3). */
  canRetry: boolean;
  /** Seconds since the job started, for «1:12 из ~1:40». */
  elapsedSec: number | null;
}

const seconds = (from: string | null, now: number): number | null =>
  from ? Math.max(0, Math.round((now - Date.parse(from)) / 1000)) : null;

/** The failure text of a job: out of memory, a graph error or ComfyUI not answering (spec 3.3). */
export function failureOf(job: Pick<AiJobSummary, 'errorClass' | 'errorMessage' | 'errorCode'>): {
  key: StudioKey;
  values?: Record<string, string>;
} {
  const message = job.errorMessage ?? '';
  if (job.errorClass === 'PROVIDER_CAPACITY' || /out of memory|OOM|видеопамят/i.test(message)) {
    return { key: 'job.failed.oom' };
  }
  if (job.errorClass === 'INVALID_INPUT')
    return { key: 'job.failed.graph', values: { message: message || '—' } };
  if (job.errorClass === 'TRANSIENT' || /not running|refused|недоступ/i.test(message)) {
    return { key: 'job.failed.unavailable' };
  }
  return { key: 'job.failed.other', values: { message: message || job.errorCode || '—' } };
}

/** What a take card shows for a job (spec 3.3 table). */
export function cardStateOf(
  job: Pick<
    AiJobSummary,
    'status' | 'errorClass' | 'errorMessage' | 'errorCode' | 'startedAt' | 'nextAttemptAt' | 'progressPct'
  >,
  options: { position?: number | null; now?: number } = {},
): CardState {
  const now = options.now ?? Date.now();
  const base = { canCancel: false, canRetry: false, elapsedSec: null as number | null };
  switch (job.status) {
    case 'QUEUED':
      return {
        ...base,
        tone: 'neutral',
        key: options.position ? 'job.queuedAt' : 'job.queued',
        values: options.position ? { n: options.position } : {},
        canCancel: true,
      };
    case 'SUBMITTING':
    case 'RUNNING': {
      const waitingGpu =
        job.errorClass === 'PROVIDER_CAPACITY' ||
        (job.nextAttemptAt !== null && Date.parse(job.nextAttemptAt) > now && job.status === 'SUBMITTING');
      const key: StudioKey = waitingGpu
        ? 'job.waitingGpu'
        : job.progressPct === 100
          ? 'job.importing'
          : job.status === 'SUBMITTING'
            ? 'job.submitting'
            : 'job.generating';
      return { ...base, tone: 'running', key, canCancel: true, elapsedSec: seconds(job.startedAt, now) };
    }
    case 'SUCCEEDED':
      return { ...base, tone: 'done', key: 'job.succeeded' };
    case 'FAILED_NEEDS_REVIEW': {
      const failure = failureOf(job);
      return {
        ...base,
        tone: 'danger',
        key: failure.key,
        ...(failure.values ? { values: failure.values } : {}),
        canRetry: true,
      };
    }
    case 'UNKNOWN_NEEDS_RECONCILE':
      return { ...base, tone: 'warning', key: 'job.reconcile' };
    case 'PENDING_APPROVAL':
    case 'BLOCKED_BUDGET':
      return { ...base, tone: 'warning', key: 'job.needsBudget', canCancel: true };
    case 'REJECTED_SAFETY':
      return {
        ...base,
        tone: 'danger',
        key: 'job.rejectedSafety',
        values: { rule: job.errorMessage ?? job.errorCode ?? '—' },
      };
    case 'CANCELLED':
      return { ...base, tone: 'muted', key: 'job.cancelled' };
  }
}

/** Position of each waiting job: what runs comes first, then the queue in the order it was filled. */
export function queuePositions(jobs: readonly AiJobSummary[]): Map<string, number> {
  const ahead = jobs.filter((job) => job.status === 'SUBMITTING' || job.status === 'RUNNING').length;
  const queued = jobs
    .filter((job) => job.status === 'QUEUED')
    .sort((a, b) => a.priority - b.priority || Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  return new Map(queued.map((job, index) => [job.id, ahead + index + 1]));
}

// ---- time ------------------------------------------------------------------------------------------

/** 100 → "1:40". */
export function clock(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** The ETA part of the Generate label: seconds below 90 s, whole minutes (rounded up) above. */
export function etaParts(etaSec: number | null | undefined): {
  unit: 'sec' | 'min' | 'unknown';
  value: number;
} {
  if (etaSec === null || etaSec === undefined || !Number.isFinite(etaSec) || etaSec <= 0) {
    return { unit: 'unknown', value: 0 };
  }
  if (etaSec < 90) return { unit: 'sec', value: Math.max(1, Math.round(etaSec)) };
  return { unit: 'min', value: Math.ceil(etaSec / 60) };
}

/** The gateway adds `etaSec` to the estimate (spec 3.1(9)); the contract has no field for it yet. */
export function etaOf(estimate: AiEstimate | null | undefined): number | null {
  const eta = (estimate as (AiEstimate & { etaSec?: unknown }) | null | undefined)?.etaSec;
  return typeof eta === 'number' && Number.isFinite(eta) ? eta : null;
}

// ---- composer --------------------------------------------------------------------------------------

export interface FrameRef {
  assetId: string;
  thumbnailUrl: string | null;
  name: string | null;
}

export type SizeId = 'final' | 'draft';
export type FrameCount = 73 | 81 | 97;

export interface ComposerValues {
  mode: StudioMode;
  /** Null = routing chooses. */
  modelId: string | null;
  prompt: string;
  negativePrompt: string;
  frames: FrameCount;
  takes: number;
  sizeId: SizeId;
  /** Empty = auto. */
  seed: string;
  firstFrame: FrameRef | null;
  lastFrame: FrameRef | null;
  /** Кадр mode only, at most `RECIPE.maxRefs`. */
  refs: FrameRef[];
  /** Positive reshoot text from the reject tags (spec 3.2). Sent as `instruction`. */
  instruction: string | null;
}

export const EMPTY_VALUES: ComposerValues = {
  mode: 'VIDEO',
  modelId: null,
  prompt: '',
  negativePrompt: '',
  frames: RECIPE.defaultFrames,
  takes: RECIPE.defaultTakes,
  sizeId: 'final',
  seed: '',
  firstFrame: null,
  lastFrame: null,
  refs: [],
  instruction: null,
};

export function sizeOf(values: Pick<ComposerValues, 'mode' | 'sizeId'>): { width: number; height: number } {
  const id = values.mode === 'IMAGE' ? 'key' : values.sizeId;
  const size = RECIPE.sizes.find((entry) => entry.id === id) ?? RECIPE.sizes[0];
  return { width: size.width, height: size.height };
}

/** The settings the gateway gets: 704×1280, `durationSec` 3.04/3.38/4.04 at 24 fps, `count` = takes (spec 3.1(8)). */
export function settingsOf(values: ComposerValues): GenerationSettings {
  const { width, height } = sizeOf(values);
  const seed = values.seed.trim() === '' ? null : Number(values.seed);
  const base: GenerationSettings = {
    aspectRatio: '9:16',
    resolution: `${width}x${height}`,
    count: values.takes,
    ...(seed !== null && Number.isInteger(seed) && seed >= 0 ? { seed } : {}),
  };
  if (values.mode === 'IMAGE') return base;
  const option = RECIPE.frameOptions.find((entry) => entry.frames === values.frames);
  return { ...base, durationSec: option?.durationSec ?? durationFromFrames(values.frames), fps: RECIPE.fps };
}

/** References of the job: the frames in video mode, the image refs in Кадр mode. */
export function referencesOf(
  values: ComposerValues,
): { assetId: string; kind: 'FIRST_FRAME' | 'LAST_FRAME' | 'STYLE' }[] {
  if (values.mode === 'IMAGE') return values.refs.map(({ assetId }) => ({ assetId, kind: 'STYLE' as const }));
  return [
    ...(values.firstFrame ? [{ assetId: values.firstFrame.assetId, kind: 'FIRST_FRAME' as const }] : []),
    ...(values.lastFrame ? [{ assetId: values.lastFrame.assetId, kind: 'LAST_FRAME' as const }] : []),
  ];
}

/** Server-side limits, checked here too so the button says why before a call (spec 3.4 errors). */
export function composerErrors(values: ComposerValues): LintFinding[] {
  const { width, height } = sizeOf(values);
  return recipeErrors({
    width,
    height,
    frames: values.mode === 'VIDEO' ? values.frames : null,
    refCount: values.mode === 'IMAGE' ? values.refs.length : 0,
  });
}

/** Composer values from the input of an earlier job, for «Повторить настройки» (spec 3.2). */
export function valuesFromJobInput(
  input: Record<string, unknown>,
  taskType: string,
  modelId: string | null,
): Partial<ComposerValues> {
  const settings = (input.settings ?? {}) as GenerationSettings;
  const mode: StudioMode = taskType === 'IMAGE_GENERATION' ? 'IMAGE' : 'VIDEO';
  const frames = settings.durationSec
    ? framesFromDuration(settings.durationSec, settings.fps ?? RECIPE.fps)
    : null;
  const draft = RECIPE.sizes.find((size) => size.id === 'draft')!;
  return {
    mode,
    modelId,
    ...(typeof input.prompt === 'string' ? { prompt: input.prompt } : {}),
    negativePrompt: typeof input.negativePrompt === 'string' ? input.negativePrompt : '',
    ...(frames === 73 || frames === 81 || frames === 97 ? { frames } : {}),
    ...(settings.count ? { takes: Math.min(RECIPE.maxTakes, Math.max(1, settings.count)) } : {}),
    sizeId: settings.resolution === `${draft.width}x${draft.height}` ? 'draft' : 'final',
    seed: settings.seed !== undefined ? String(settings.seed) : '',
  };
}

// ---- generate button -------------------------------------------------------------------------------

export interface BlockerInput {
  model: ModelView | null;
  gpu: GpuState;
  /** Cast members of the shot without a locked identity (G2). */
  unlockedCast: readonly string[];
  /** Errors of the last estimate or the start call, by API code. */
  serverCodes: readonly string[];
  promptEmpty: boolean;
  recipeErrors: readonly LintFinding[];
  modelsLoading: boolean;
}

export interface Blocker {
  key: StudioKey;
  values?: Record<string, string>;
}

/** Every reason the Generate button is disabled, in the order of spec 3.1(9). Empty = it may start. */
export function generateBlockers(input: BlockerInput): Blocker[] {
  const out: Blocker[] = [];
  const codes = new Set(input.serverCodes);
  const comfyDown =
    input.gpu === 'down' ||
    input.gpu === 'unconfigured' ||
    Boolean(input.model?.runtimeDown) ||
    (codes.has('INTEGRATION_AWAITING_CONFIGURATION') && Boolean(input.model?.local));
  if (comfyDown) out.push({ key: 'generate.blocked.comfyDown' });
  // Per model only: the provider test lists the missing files of EVERY model, so a global 'missingFiles'
  // must not block a model whose own files are present.
  else if (input.model?.group === 'notInstalled') out.push({ key: 'generate.blocked.noFiles' });
  if (input.model?.paid) out.push({ key: 'generate.blocked.paid' });
  if (input.unlockedCast.length > 0) {
    out.push({ key: 'generate.blocked.identity', values: { name: input.unlockedCast.join(', ') } });
  }
  if (codes.has('FEATURE_DISABLED')) out.push({ key: 'generate.blocked.killSwitch' });
  if (codes.has('GENERATION_LIMIT_REACHED')) out.push({ key: 'generate.blocked.limit' });
  if (!input.model && !input.modelsLoading && !comfyDown) out.push({ key: 'generate.blocked.noModel' });
  if (input.promptEmpty) out.push({ key: 'generate.blocked.prompt' });
  if (input.recipeErrors.length > 0) out.push({ key: 'generate.blocked.recipe' });
  return out;
}
