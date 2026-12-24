/**
 * Pure rules of the video-studio kit: how a model is grouped and labelled, what a job card says, what blocks the Generate
 * button and what the composer sends. No React and no I/O, so every rule has a plain unit test.
 */
import type {
  AiEstimate,
  AiJobInput,
  AiJobSummary,
  AiModel,
  AiModelOptionSchema,
  AiProviderTestSchema,
  AiSellerPricing,
  GenerationJobStatus,
  GenerationSettings,
  ReferenceKind,
} from '@platform/contracts';
import type { z } from 'zod';
import {
  HAPPYWAN,
  PROMPT_SUFFIX,
  RECIPE,
  REJECT_TAGS,
  durationFromFrames,
  framesFromDuration,
  recipeErrors,
  splitRejectNote,
  stripPresetMarkers,
  type LintFinding,
  type RejectTag,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import { splitActorLines, withoutActorLines } from '@/features/studio-actors/prompt';
import { keptClipOf, type Clip, type KeptClip } from './clipPlan';
import {
  CLOUD_DEFAULTS,
  SELLER_NAME,
  cloudFailureOf,
  cloudNameOf,
  cloudReferencesOf,
  cloudSettingsOf,
  cloudValuesOf,
  fileWaitOf,
  lateCancelOf,
  sellerOf,
  type CloudBlocker,
  type CloudFix,
  type CloudValues,
  type PictureRef,
} from './cloud';
import type { StudioKey } from './messages';

export type AiModelOption = z.infer<typeof AiModelOptionSchema>;
export type AiProviderTest = z.infer<typeof AiProviderTestSchema>;

// ---- models ----------------------------------------------------------------------------------------

export type ModelGroup =
  'recommended' | 'local' | 'cloud' | 'notInstalled' | 'paid' | 'noAdapter' | 'retired';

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
  /**
   * HappyWan at one seller (D-045). It can be chosen before its key or the limits are set, so that the composer can say what
   * is missing and where to enter it.
   */
  cloud: boolean;
  /** Name of the seller of a cloud model. */
  seller: string | null;
  /** Prices of the seller today. */
  pricing: AiSellerPricing | null;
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

/** HappyWan at one seller: its own group, its seller and price, and the reasons that the owner can remove himself. */
function cloudView(view: ModelView, option: AiModelOption | null, reasons: readonly string[]): ModelView {
  const pricing = option?.pricing ?? null;
  const why: StudioKey[] = [];
  if (reasons.includes('PROVIDER_NOT_CONFIGURED')) why.push('model.reason.noKey');
  if (reasons.includes('BUDGET_NOT_RESERVABLE')) {
    why.push(pricing === null ? 'model.reason.noPrice' : 'model.reason.ownerOnly');
  }
  if (reasons.includes('CIRCUIT_OPEN')) why.push('model.reason.circuitOpen');
  if (option && !option.eligible && why.length === 0) why.push('model.reason.notEligible');
  const known = sellerOf(view.key);
  return {
    ...view,
    name: cloudNameOf(view.key),
    group: 'cloud',
    available: Boolean(option?.eligible),
    paid: true,
    cloud: true,
    seller: known ? SELLER_NAME[known] : (pricing?.seller ?? view.providerName),
    pricing,
    // The list price of the registry is not the price of today.
    price: pricing ? null : view.price,
    reasons: why,
    status: why.includes('model.reason.noKey')
      ? { key: 'model.status.noKey', variant: 'warning' }
      : { key: 'model.status.paid', variant: 'warning' },
  };
}

/**
 * `Wan 2.2-i2v-flash` for `wan` in version `2.2-i2v-flash-2026-12-17`: the family alone is the same word on several
 * cards. A family that somebody wrote out as a name stays as it is.
 */
export function modelName(family: string, version: string): string {
  if (!/^[a-z][\w.-]*$/.test(family)) return family;
  const own = version.replace(/(-listed)?-\d{4}-\d{2}-\d{2}$/, '');
  return `${family[0]!.toUpperCase()}${family.slice(1)} ${own}`.trim();
}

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

  const family = option?.modelFamily ?? model?.modelFamily ?? '';
  const version = option?.version ?? model?.version ?? '';
  const view: ModelView = {
    modelId: option?.modelId ?? model?.id ?? '',
    key: option?.key ?? model?.key ?? '',
    version,
    name: modelName(family, version),
    providerName,
    group,
    available,
    local,
    paid,
    cloud: false,
    seller: null,
    pricing: null,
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
  // A row that is switched off or retired stays what it is: it cannot be chosen.
  const cloud = family === HAPPYWAN.family && !retired && !disabled;
  return cloud ? cloudView(view, option, reasons) : view;
}

export const GROUP_ORDER: readonly ModelGroup[] = [
  'recommended',
  'local',
  'cloud',
  'notInstalled',
  'paid',
  'noAdapter',
  'retired',
];

/** fal.ai first, then Alibaba, Prime last. The API lists models by key. */
export const sellerRank = (view: ModelView): number =>
  sellerOf(view.key) === 'fal' ? 0 : view.name === 'HappyWan Prime' ? 2 : 1;

export function groupModels(all: readonly ModelView[]): { group: ModelGroup; items: ModelView[] }[] {
  const views = all.filter((view) => !isMock(view));
  return GROUP_ORDER.map((group) => {
    const items = views.filter((view) => view.group === group);
    return {
      group,
      items: group === 'cloud' ? items.sort((a, b) => sellerRank(a) - sellerRank(b)) : items,
    };
  }).filter(({ items }) => items.length > 0);
}

/** The test card of a development machine. It makes no film, so no list shows it and nothing ever starts with it. */
export const isMock = (view: Pick<ModelView, 'key'>): boolean => view.key.startsWith('dev-mock.');

/**
 * The free model of this machine: the routing choice, else the first usable one, else one that only waits for ComfyUI. Null
 * when none is there, for example while the weights of the local video model are deleted. What the form opens on, HappyWan
 * included, is `autoModel`.
 */
export function defaultModel(all: readonly ModelView[]): ModelView | null {
  const views = all.filter((view) => view.local && !isMock(view));
  return (
    views.find((view) => view.recommended && view.available) ??
    views.find((view) => view.available) ??
    views.find((view) => view.group === 'local') ??
    null
  );
}

/** HappyWan is there and this person may start it, also while its key or its limits are still missing. */
export const offersCloud = (views: readonly ModelView[]): boolean =>
  views.some((view) => view.cloud && !view.reasons.includes('model.reason.ownerOnly'));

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

/** Nothing of the old words is left at the start or at the end: another text, however it came into the field. */
export function isOtherText(before: string, now: string): boolean {
  if (before.trim() === '') return false;
  if (now.trim() === '') return true;
  const room = Math.min(before.length, now.length);
  let start = 0;
  while (start < room && before[start] === now[start]) start += 1;
  let end = 0;
  while (end < room - start && before.at(-1 - end) === now.at(-1 - end)) end += 1;
  return start + end < room / 4;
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
/** It comes by itself. Of a take with a lost answer nobody knows that. */
export const isBeingMade = (status: GenerationJobStatus): boolean =>
  status !== 'UNKNOWN_NEEDS_RECONCILE' && isUnfinished(status);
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
  /** What solves a failed take of a paid seller. */
  fix?: CloudFix;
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
    | 'status'
    | 'errorClass'
    | 'errorMessage'
    | 'errorCode'
    | 'startedAt'
    | 'nextAttemptAt'
    | 'progressPct'
    | 'modelKey'
    | 'cancelRequestedAt'
  >,
  options: { position?: number | null; now?: number } = {},
): CardState {
  const now = options.now ?? Date.now();
  const base = { canCancel: false, canRetry: false, elapsedSec: null as number | null };
  // Made by a seller on the internet: the texts about ComfyUI and the GPU would be wrong.
  const cloud = sellerOf(job.modelKey) !== null;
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
      if (fileWaitOf(job)) return { ...base, tone: 'warning', key: 'job.cloud.fileWaiting' };
      // Asked for already, and a second request would be refused. A seller that has begun still finishes the take.
      if (job.cancelRequestedAt !== null) {
        const key: StudioKey = lateCancelOf(job) ? 'job.cloud.tooLate' : 'job.cancelling';
        return { ...base, tone: 'running', key, elapsedSec: seconds(job.startedAt, now) };
      }
      const waitingGpu =
        job.errorClass === 'PROVIDER_CAPACITY' ||
        (job.nextAttemptAt !== null && Date.parse(job.nextAttemptAt) > now && job.status === 'SUBMITTING');
      const key: StudioKey = waitingGpu
        ? cloud
          ? 'job.cloud.waiting'
          : 'job.waitingGpu'
        : job.progressPct === 100
          ? 'job.importing'
          : job.status === 'SUBMITTING'
            ? cloud
              ? 'job.cloud.submitting'
              : 'job.submitting'
            : cloud
              ? 'job.cloud.filming'
              : 'job.generating';
      return { ...base, tone: 'running', key, canCancel: true, elapsedSec: seconds(job.startedAt, now) };
    }
    case 'SUCCEEDED':
      return { ...base, tone: 'done', key: 'job.succeeded' };
    case 'FAILED_NEEDS_REVIEW': {
      if (cloud) return { ...base, tone: 'danger', ...cloudFailureOf(job) };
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
      return { ...base, tone: 'warning', key: cloud ? 'job.cloud.reconcile' : 'job.reconcile' };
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

/** What the toast says after `ai.cancelJob`: a take that is being made is only asked to stop. */
export function cancelToastOf(job: Pick<AiJobSummary, 'status' | 'modelKey'>): StudioKey {
  if (job.status === 'CANCELLED') return 'job.cancelledToast';
  return sellerOf(job.modelKey) ? 'job.cloud.cancelAsked' : 'job.cancelAsked';
}

/**
 * Position of each waiting job: what runs comes first, then the queue in the order it was filled. A take of a paid seller
 * does not use our GPU, so it has no place in this queue.
 */
export function queuePositions(all: readonly AiJobSummary[]): Map<string, number> {
  const jobs = all.filter((job) => sellerOf(job.modelKey) === null);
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

/** Prompt without markers, the lines about the actors and the fixed suffix: what the person wrote. */
export const ownText = (prompt: string): string =>
  stripPresetMarkers(withoutActorLines(prompt)).replace(PROMPT_SUFFIX, '').trim();

/** The words of the person as the form shows them. The English words for the free model are added when it is used. */
export function withoutFilmWords(prompt: string): string {
  const text = prompt.trimEnd();
  return text.endsWith(PROMPT_SUFFIX) ? text.slice(0, -PROMPT_SUFFIX.length).trimEnd() : prompt;
}

const RESHOOT_WORDS = REJECT_TAGS.flatMap(({ id, instruction, instructionWithCuts }) =>
  [instruction, instructionWithCuts].filter(Boolean).map((words) => ({ id, end: ` ${words}` })),
);
/**
 * The words of a reshoot stand at the end of what was sent. Taken off and read back, so a repeat has them again and a second
 * reshoot does not add the first one.
 */
function splitReshoot(sent: string): Pick<ComposerValues, 'prompt' | 'rejects' | 'rejectNote'> {
  const { prompt: withReasons, note } = splitRejectNote(sent);
  const { prompt, rejects } = splitReasons(withReasons);
  return { prompt, rejects, rejectNote: note };
}
function splitReasons(sent: string): Pick<ComposerValues, 'prompt' | 'rejects'> {
  const text = sent.trimEnd();
  const last = RESHOOT_WORDS.find(({ end }) => text.endsWith(end));
  if (!last) return { prompt: sent, rejects: [] };
  const { prompt, rejects } = splitReasons(text.slice(0, -last.end.length));
  return { prompt, rejects: [...rejects, last.id] };
}

/** The free model was measured with `PROMPT_SUFFIX` at the end, so it gets it unless the person switched it off. */
export function recipePromptOf(values: Pick<ComposerValues, 'prompt' | 'filmWords'>): string {
  const text = values.prompt.trim();
  if (!values.filmWords) return text;
  return `${withoutFilmWords(text)} ${PROMPT_SUFFIX}`.trim();
}

export interface FrameRef {
  assetId: string;
  thumbnailUrl: string | null;
  name: string | null;
}

/** The length of a shot that was added to the board by hand or by «Авто-шоты»: nobody planned it. */
export const AUTO_SHOT_MS = 2500;

export type SizeId = 'final' | 'draft';
export type FrameCount = 73 | 81 | 97;

/** `CloudValues` count only while HappyWan is chosen; the rest of the form belongs to the local recipe or to both. */
export interface ComposerValues extends CloudValues {
  mode: StudioMode;
  /** Null = routing chooses. */
  modelId: string | null;
  prompt: string;
  negativePrompt: string;
  /** `PROMPT_SUFFIX` goes along with the prompt. The free model only. */
  filmWords: boolean;
  frames: FrameCount;
  /** Null = as many as usual: one paid take, two free ones (`takesOf`). */
  takes: number | null;
  sizeId: SizeId;
  /** Empty = auto. */
  seed: string;
  firstFrame: FrameRef | null;
  lastFrame: FrameRef | null;
  /** picture mode only, at most `RECIPE.maxRefs`. */
  refs: FrameRef[];
  /** What was wrong with the take that is made again (spec 3.2). The request turns it into words. */
  rejects: readonly RejectTag[];
  /** The same in his own words. */
  rejectNote: string;
  /**
   * The shots that the studio made of `prompt`, which stays what he typed. Null: not divided yet, or nothing to divide.
   * `clipRequest` keeps it in step with the text.
   */
  clip: Clip | KeptClip | null;
}

export const EMPTY_VALUES: ComposerValues = {
  mode: 'VIDEO',
  modelId: null,
  prompt: '',
  negativePrompt: '',
  filmWords: true,
  frames: RECIPE.defaultFrames,
  takes: null,
  sizeId: 'final',
  seed: '',
  firstFrame: null,
  lastFrame: null,
  refs: [],
  rejects: [],
  rejectNote: '',
  clip: null,
  ...CLOUD_DEFAULTS,
};

/** Every take of a paid model costs money, so it starts with one. */
export const takesOf = (values: Pick<ComposerValues, 'takes'>, cloud: boolean): number =>
  values.takes ?? (cloud ? 1 : RECIPE.defaultTakes);

export function sizeOf(values: Pick<ComposerValues, 'mode' | 'sizeId'>): { width: number; height: number } {
  const id = values.mode === 'IMAGE' ? 'key' : values.sizeId;
  const size = RECIPE.sizes.find((entry) => entry.id === id) ?? RECIPE.sizes[0];
  return { width: size.width, height: size.height };
}

/**
 * The settings the gateway gets: 704×1280, `durationSec` 3.04/3.38/4.04 at 24 fps, `count` = takes (spec 3.1(8)). With
 * `cloud` (HappyWan is chosen) whole seconds and 480p, 720p or 1080p instead (spec 9.10).
 */
export function settingsOf(values: ComposerValues, cloud = false): GenerationSettings {
  if (cloud) return cloudSettingsOf({ ...values, takes: takesOf(values, true) });
  const { width, height } = sizeOf(values);
  const seed = values.seed.trim() === '' ? null : Number(values.seed);
  const base: GenerationSettings = {
    aspectRatio: '9:16',
    resolution: `${width}x${height}`,
    count: takesOf(values, false),
    ...(seed !== null && Number.isInteger(seed) && seed >= 0 ? { seed } : {}),
  };
  if (values.mode === 'IMAGE') return base;
  const option = RECIPE.frameOptions.find((entry) => entry.frames === values.frames);
  return { ...base, durationSec: option?.durationSec ?? durationFromFrames(values.frames), fps: RECIPE.fps };
}

/** References of the job: the frames in video mode, the image refs in picture mode, frames or pictures for HappyWan. */
export function referencesOf(
  values: ComposerValues,
  cloud = false,
): { assetId: string; kind: ReferenceKind }[] {
  if (cloud) return cloudReferencesOf(values);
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

/** What he typed and the shots of it, from the words that were sent without the lines about the actors. */
export function typedOf(sent: string, settings: GenerationSettings): Pick<ComposerValues, 'prompt' | 'clip'> {
  const clip = keptClipOf(settings);
  return { prompt: clip?.text ?? withoutFilmWords(sent), clip };
}

/** The same for a line in a list: his own words, not the text that the studio made of them. */
export function typedWordsOf(input: Record<string, unknown>): string {
  const { prompt, settings } = input as Pick<AiJobInput, 'prompt' | 'settings'>;
  return ownText(keptClipOf(settings ?? {})?.text ?? prompt ?? '');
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
  const { prompt, rejects, rejectNote } =
    typeof input.prompt === 'string'
      ? splitReshoot(input.prompt)
      : { prompt: null, rejects: [], rejectNote: '' };
  const texts = {
    ...(prompt === null ? {} : { prompt: withoutFilmWords(prompt), clip: null }),
    rejects,
    rejectNote,
    negativePrompt: typeof input.negativePrompt === 'string' ? input.negativePrompt : '',
  };
  const cloud = mode === 'VIDEO' ? cloudValuesOf(settings) : null;
  if (cloud) {
    // One take, whatever the first action asked for: every take costs money. The pictures come back too, because a
    // refused one has to be changed.
    const { prompt: words, ...pictures } = picturesOf(prompt ?? '', input.references);
    return {
      mode,
      modelId,
      ...texts,
      ...(prompt === null ? {} : typedOf(words, settings)),
      ...cloud,
      ...pictures,
      takes: 1,
      seed: '',
    };
  }
  return {
    mode,
    modelId,
    ...texts,
    // The same take again: with the film words only if they were in it.
    ...(prompt === null ? {} : { filmWords: withoutFilmWords(prompt) !== prompt }),
    ...(frames === 73 || frames === 81 || frames === 97 ? { frames } : {}),
    ...(settings.count ? { takes: Math.min(RECIPE.maxTakes, Math.max(1, settings.count)) } : {}),
    sizeId: settings.resolution === `${draft.width}x${draft.height}` ? 'draft' : 'final',
    seed: settings.seed !== undefined ? String(settings.seed) : '',
  };
}

/** Words, people and pictures of an earlier job. The job keeps the ids of the pictures only, so they have no thumbnail. */
function picturesOf(
  prompt: string,
  references: unknown,
): Pick<ComposerValues, 'prompt' | 'actors' | 'firstFrame' | 'lastFrame' | 'pictures' | 'source'> {
  const refs = Array.isArray(references) ? (references as { assetId: string; kind: ReferenceKind }[]) : [];
  const plain = ({ assetId }: { assetId: string }) => ({ assetId, thumbnailUrl: null, name: null });
  const frame = (kind: ReferenceKind): FrameRef | null => {
    const ref = refs.find((entry) => entry.kind === kind);
    return ref ? plain(ref) : null;
  };
  const pictures: PictureRef[] = refs
    .filter(({ kind }) => kind !== 'FIRST_FRAME' && kind !== 'LAST_FRAME' && kind !== 'VOICE_SAMPLE')
    .map((ref) => ({ ...plain(ref), kind: ref.kind }));
  return {
    ...splitActorLines(prompt, pictures),
    firstFrame: frame('FIRST_FRAME'),
    lastFrame: frame('LAST_FRAME'),
    source: pictures.length > 0 ? 'pictures' : 'frames',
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

export type Blocker = CloudBlocker;

/** Every reason the button is disabled, the most important first: the form shows that one. Empty = it may start. */
export function generateBlockers(input: BlockerInput): Blocker[] {
  const out: Blocker[] = [];
  const codes = new Set(input.serverCodes);
  // ComfyUI only matters for a model that runs in it. Without a chosen model it is not what a person has to solve first.
  const inComfy = input.model?.local && !isMock(input.model) ? input.model : null;
  const comfyDown =
    inComfy !== null &&
    (input.gpu === 'down' ||
      input.gpu === 'unconfigured' ||
      inComfy.runtimeDown ||
      codes.has('INTEGRATION_AWAITING_CONFIGURATION'));
  if (!input.model && !input.modelsLoading) out.push({ key: 'generate.blocked.noModel' });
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
  if (input.promptEmpty) out.push({ key: 'generate.blocked.prompt' });
  if (input.recipeErrors.length > 0) out.push({ key: 'generate.blocked.recipe' });
  return out;
}
