/**
 * Rules of the paid cloud model HappyWan in the studio (D-045, spec 9.10): what a take sends, what it costs by the price list
 * and why it cannot start. No React and no I/O. The server counts the price that is reserved; the numbers here only fill the
 * button until its answer arrives.
 */
import type {
  AiEstimate,
  AiJobSummary,
  AiSellerPricing,
  GenerationSettings,
  ReferenceKind,
} from '@platform/contracts';
import {
  HAPPYWAN,
  happyWanProblems,
  isHappyWanAspectRatio,
  isHappyWanResolution,
  type HappyWanAspectRatio,
  type HappyWanFinding,
  type HappyWanResolution,
} from '@platform/contracts/dist/video-studio';
import { actorPrompt, type ActorPrompt, type CastActor } from '@/features/studio-actors/prompt';
import type { StudioKey } from './messages';

export type { HappyWanAspectRatio, HappyWanResolution };
export type SellerRate = AiSellerPricing['rates'][number];

export const MAX_PICTURES = HAPPYWAN.maxReferenceImages;
/** Price region of Alibaba that is shown while no account is connected, and the default of the integration. */
const DEFAULT_REGION = 'ap-southeast-1';

// ---- which jobs and models are HappyWan ----------------------------------------------------------------

export type SellerId = 'fal' | 'alibaba';

/** The seller of a model or job by its registry key; null for everything that is not a paid cloud take. */
export function sellerOf(modelKey: string | null | undefined): SellerId | null {
  if (modelKey?.startsWith('fal-ai.')) return 'fal';
  if (modelKey?.startsWith('alibaba.happywan')) return 'alibaba';
  return null;
}
export const SELLER_NAME: Record<SellerId, string> = { fal: 'fal.ai', alibaba: 'Alibaba Model Studio' };
/** The registry key ends with the version, which is what tells Prime apart: `alibaba.happywan@prime-2026-12-07`. */
export const cloudNameOf = (modelKey: string | null | undefined): string =>
  /@prime/i.test(modelKey ?? '') ? 'HappyWan Prime' : 'HappyWan';
/** «HappyWan Prime · Alibaba Model Studio», or null for a model that no seller runs. */
export function cloudLabelOf(modelKey: string | null | undefined): string | null {
  const seller = sellerOf(modelKey);
  return seller && `${cloudNameOf(modelKey)} · ${SELLER_NAME[seller]}`;
}
export const isCloudJob = (job: Pick<AiJobSummary, 'modelKey'>): boolean => sellerOf(job.modelKey) !== null;

// ---- values of the composer ----------------------------------------------------------------------------

export interface PictureRef {
  assetId: string;
  thumbnailUrl: string | null;
  name: string | null;
  /** Kept from the shot, so a face stays a face. A new picture is a STYLE reference, like in picture mode. */
  kind: ReferenceKind;
}

/** Frames and other pictures cannot go together, so the person chooses one of the two. */
export type PictureSource = 'frames' | 'pictures';

export interface CloudValues {
  seconds: number;
  resolution: HappyWanResolution;
  ratio: HappyWanAspectRatio;
  sound: boolean;
  source: PictureSource;
  pictures: PictureRef[];
  /** Who plays in the take. Their photos follow `pictures`, so nobody is chosen while the video starts with a photo. */
  actors: CastActor[];
}

export const CLOUD_DEFAULTS: CloudValues = {
  seconds: HAPPYWAN.durationSec.default,
  resolution: HAPPYWAN.defaultResolution,
  ratio: HAPPYWAN.defaultAspectRatio,
  sound: true,
  source: 'frames',
  pictures: [],
  actors: [],
};

type Photo = Omit<PictureRef, 'kind'>;
type Frames = { firstFrame: { assetId: string } | null; lastFrame: { assetId: string } | null };
type CloudTake = CloudValues & Frames & { takes: number };

export const usesFrames = (values: Pick<CloudValues, 'source'> & Frames): boolean =>
  values.source === 'frames' && (values.firstFrame !== null || values.lastFrame !== null);

/**
 * The other use of the photo. A single photo moves along, so the photo area does not look empty after the change; several
 * stay where they are and come back with the first choice. The actors go when the video starts with a photo.
 */
export function withSource(
  values: CloudValues & { firstFrame: Photo | null; lastFrame: Photo | null },
  source: PictureSource,
): Partial<CloudValues & { firstFrame: Photo | null }> {
  const { firstFrame, lastFrame, pictures } = values;
  if (source === values.source) return {};
  if (source === 'pictures') {
    return firstFrame && !lastFrame && pictures.length === 0
      ? { source, firstFrame: null, pictures: [{ ...firstFrame, kind: 'STYLE' as const }] }
      : { source };
  }
  const [only] = pictures;
  if (!only || pictures.length > 1 || firstFrame || lastFrame) return { source, actors: [] };
  const { assetId, thumbnailUrl, name } = only;
  return { source, actors: [], firstFrame: { assetId, thumbnailUrl, name }, pictures: [] };
}

const NO_ACTORS: ActorPrompt = { references: [], lines: '', shown: [], leftOut: [] };
/** What the chosen actors add to the take: their photos behind the pictures of the person, and the lines about them. */
export const actorPartOf = (values: Pick<CloudValues, 'source' | 'pictures' | 'actors'>): ActorPrompt =>
  values.source === 'pictures' ? actorPrompt(values.actors, values.pictures) : NO_ACTORS;

/** The words that the model gets, behind the lines that say who is on which picture. */
export const withActorLines = (
  words: string,
  values: Pick<CloudValues, 'source' | 'pictures' | 'actors'>,
): string => [actorPartOf(values).lines, words].filter(Boolean).join('\n\n');

/** The planned length of a shot in whole seconds, as HappyWan takes it. */
export function cloudSecondsOf(durationMs: number): number {
  const { min, max } = HAPPYWAN.durationSec;
  return Math.min(Math.max(Math.round(durationMs / 1000), min), max);
}

/** Resolution, ratio, seconds and sound are always sent: the seller's own default is 1080p at four times the price. */
export function cloudSettingsOf(values: CloudTake): GenerationSettings {
  return {
    // With a frame the ratio of the picture is kept, so a leftover choice is not sent.
    aspectRatio: usesFrames(values) ? HAPPYWAN.defaultAspectRatio : values.ratio,
    resolution: values.resolution,
    durationSec: values.seconds,
    fps: HAPPYWAN.fps,
    nativeAudio: values.sound,
    count: values.takes,
  };
}

export function cloudReferencesOf(values: CloudValues & Frames): { assetId: string; kind: ReferenceKind }[] {
  if (values.source === 'pictures') {
    return [...values.pictures, ...actorPartOf(values).references].map(({ assetId, kind }) => ({
      assetId,
      kind,
    }));
  }
  return [
    ...(values.firstFrame ? [{ assetId: values.firstFrame.assetId, kind: 'FIRST_FRAME' as const }] : []),
    ...(values.lastFrame ? [{ assetId: values.lastFrame.assetId, kind: 'LAST_FRAME' as const }] : []),
  ];
}

/** Cloud values stored with a shot or an earlier job. Null when they belong to a local model. */
export function cloudValuesOf(settings: GenerationSettings): Partial<CloudValues> | null {
  if (!isHappyWanResolution(settings.resolution)) return null;
  const { min, max } = HAPPYWAN.durationSec;
  const seconds = settings.durationSec;
  return {
    resolution: settings.resolution,
    ...(seconds !== undefined && Number.isInteger(seconds) && seconds >= min && seconds <= max
      ? { seconds }
      : {}),
    ...(isHappyWanAspectRatio(settings.aspectRatio) ? { ratio: settings.aspectRatio } : {}),
    sound: settings.nativeAudio === true,
  };
}

/** A rule of the model, or of a text that was written for another one. */
export interface CloudFinding extends Omit<HappyWanFinding, 'ruleId'> {
  ruleId: HappyWanFinding['ruleId'] | 'cloud-negative-words';
}

/** `take`: the request as it is sent. `negativePrompt`: the field of the free model, which HappyWan does not have. */
export function cloudProblems(
  take: {
    prompt: string;
    settings: GenerationSettings;
    references: readonly { kind: ReferenceKind }[];
  },
  negativePrompt: string,
): CloudFinding[] {
  const { prompt, settings, references } = take;
  const has = (frame: ReferenceKind) => references.some(({ kind }) => kind === frame);
  const problems = happyWanProblems({
    prompt,
    negativePrompt,
    resolution: settings.resolution,
    durationSec: settings.durationSec,
    aspectRatio: settings.aspectRatio,
    fps: settings.fps,
    firstFrame: has('FIRST_FRAME'),
    lastFrame: has('LAST_FRAME'),
    referenceImages: references.filter(({ kind }) => kind !== 'FIRST_FRAME' && kind !== 'LAST_FRAME').length,
  });
  // Pasted from another generator: here everything in the text is a wish.
  return /\bnegative prompt\b/i.test(prompt)
    ? [
        {
          ruleId: 'cloud-negative-words',
          severity: 'warn',
          messageKey: 'studio.lint.cloud-negative-words',
        },
        ...problems,
      ]
    : problems;
}

// ---- price -----------------------------------------------------------------------------------------------

/** The prices of the connected account, or of Singapore while no key is entered. */
export function ratesOf(pricing: AiSellerPricing | null | undefined): SellerRate[] {
  const rates = pricing?.rates ?? [];
  const region =
    pricing?.region ??
    (rates.some((rate) => rate.region === DEFAULT_REGION) ? DEFAULT_REGION : rates[0]?.region);
  const order = (rate: SellerRate) => HAPPYWAN.resolutions.indexOf(rate.resolution as HappyWanResolution);
  return rates.filter((rate) => rate.region === region).sort((a, b) => order(a) - order(b));
}

export const rateOf = (
  pricing: AiSellerPricing | null | undefined,
  resolution: HappyWanResolution,
): SellerRate | null => ratesOf(pricing).find((rate) => rate.resolution === resolution) ?? null;

const hasEnded = (rate: SellerRate, now: number): boolean =>
  rate.validUntil !== null && Date.parse(rate.validUntil) <= now;

/** One output second at `now`, tax included. The next price takes over by itself when the current one ends. */
export const perSecondAt = (rate: SellerRate, now = Date.now()): number | null =>
  hasEnded(rate, now) ? rate.nextPerSecondMicrosUsd : rate.perSecondMicrosUsd;

/** `480p` is smaller than `720p`. */
export const isSmaller = (one: HappyWanResolution, other: HappyWanResolution): boolean =>
  parseInt(one, 10) < parseInt(other, 10);

/** What the takes cost by the price list, tax included. Null while no price is known. */
export function listPriceOf(
  pricing: AiSellerPricing | null | undefined,
  values: Pick<CloudValues, 'resolution' | 'seconds'> & { takes: number },
  now = Date.now(),
): number | null {
  const rate = rateOf(pricing, values.resolution);
  if (!rate) return null;
  if (hasEnded(rate, now)) {
    return rate.nextPerSecondMicrosUsd === null
      ? null
      : rate.nextPerSecondMicrosUsd * values.seconds * values.takes;
  }
  const net = rate.netPerSecondMicrosUsd * values.seconds * values.takes;
  return net + Math.ceil((net * (pricing?.tax?.percent ?? 0)) / 100);
}

// ---- why a take cannot start -------------------------------------------------------------------------------

/** Screens that solve a problem (limits.ts and the settings own these addresses). */
export const FIX_KEYS = { href: '/admin/settings?tab=integrations', key: 'cloud.fix.keys' } as const;
/** The same screen before there is a key at all. */
export const FIX_CONNECT = { href: FIX_KEYS.href, key: 'cloud.fix.connect' } as const;
/** At the seller itself: its account is topped up there, and a take whose answer was lost can be looked for there. */
export const FIX_MONEY = {
  fal: { href: 'https://fal.ai/dashboard/billing', key: 'cloud.fix.falMoney' },
  alibaba: { href: 'https://usercenter2-intl.console.alibabacloud.com/', key: 'cloud.fix.alibabaMoney' },
} as const;
export const FIX_CHECK = {
  fal: { href: 'https://fal.ai/dashboard', key: 'cloud.fix.falCheck' },
  alibaba: { href: 'https://modelstudio.console.alibabacloud.com/', key: 'cloud.fix.alibabaCheck' },
} as const;
export const FIX_LIMITS = { href: '/admin/ai/settings', key: 'cloud.fix.limits' } as const;
/** The two scopes that hold the owner's money back. */
export const LIMITS = { day: 'PLATFORM_DAILY', month: 'PLATFORM_MONTHLY' } as const;

/** Codes that `cloudBlockers` turns into a line of its own. The message of any other code is shown as it came. */
export const EXPLAINED_CODES: ReadonlySet<string> = new Set([
  'INTEGRATION_AWAITING_CONFIGURATION',
  'BUDGET_NOT_SET',
  'BUDGET_EXCEEDED',
  'FEATURE_DISABLED',
  'GENERATION_LIMIT_REACHED',
  'MODEL_NOT_ELIGIBLE',
  'PROMPT_BLOCKED',
  'FILE_QUARANTINED',
]);

export interface CloudBlocker {
  key: StudioKey;
  values?: Record<string, string>;
  /** The screen that solves it. */
  fix?: { href: string; key: StudioKey };
}

/** A reason of the server why a take cannot start: its code, and its own words when it has some. */
export interface ServerReason {
  code: string;
  message: string | null;
  /** PROMPT_BLOCKED: the rule, and what it found in the text. */
  found?: { rule: string; word?: string | undefined } | undefined;
}
const BLOCKED: Readonly<Record<string, StudioKey>> = {
  MINORS: 'generate.blocked.minors',
  REAL_PERSON: 'generate.blocked.realPerson',
  PROTECTED_WORK: 'generate.blocked.protected',
  NUDITY: 'generate.blocked.nudity',
};
/** What stands in the text and must not: said with the word itself, so that he can change it. */
export function blockedWordOf({ found }: Pick<ServerReason, 'found'>): CloudBlocker | null {
  const key = found && BLOCKED[found.rule];
  return key && found.word ? { key, values: { word: found.word } } : null;
}

export interface CloudBlockerInput {
  /** Name of the seller, for the text about its key. */
  seller: string;
  /** Reasons of the model list that stop this model. */
  reasons: readonly StudioKey[];
  unlockedCast: readonly string[];
  promptEmpty: boolean;
  problems: readonly CloudFinding[];
  /** Blockers of the estimate, or the error code of the last call. */
  server: readonly ServerReason[];
  budgets: AiEstimate['budgets'];
  /** Formats micro-dollars. */
  usd: (micros: number) => string;
}

/** Every reason why a paid take cannot start, the most basic one first. Empty = it may start. */
export function cloudBlockers(input: CloudBlockerInput): CloudBlocker[] {
  const out: CloudBlocker[] = [];
  const codes = new Set(input.server.map(({ code }) => code));
  if (input.reasons.includes('model.reason.noKey') || codes.has('INTEGRATION_AWAITING_CONFIGURATION')) {
    out.push({ key: 'generate.blocked.noKey', values: { seller: input.seller }, fix: FIX_CONNECT });
  }
  if (input.reasons.includes('model.reason.ownerOnly')) out.push({ key: 'generate.blocked.ownerOnly' });
  if (input.reasons.includes('model.reason.noPrice')) out.push({ key: 'generate.blocked.noPrice' });
  for (const key of ['model.reason.circuitOpen', 'model.reason.notEligible'] as const) {
    if (input.reasons.includes(key)) out.push({ key });
  }
  if (codes.has('BUDGET_NOT_SET')) out.push({ key: 'generate.blocked.limitZero', fix: FIX_LIMITS });
  else if (codes.has('BUDGET_EXCEEDED')) out.push({ ...limitFull(input), fix: FIX_LIMITS });
  if (codes.has('FEATURE_DISABLED')) out.push({ key: 'generate.blocked.killSwitch' });
  if (codes.has('GENERATION_LIMIT_REACHED')) out.push({ key: 'generate.blocked.limit' });
  if (input.unlockedCast.length > 0) {
    out.push({ key: 'generate.blocked.identity', values: { name: input.unlockedCast.join(', ') } });
  }
  if (input.promptEmpty) out.push({ key: 'generate.blocked.prompt' });
  if (codes.has('FILE_QUARANTINED')) out.push({ key: 'generate.blocked.picture' });
  for (const { severity, ruleId } of input.problems) {
    // An empty prompt has its own line above.
    if (severity === 'error' && ruleId !== 'cloud-prompt-empty') out.push({ key: `lint.${ruleId}` });
  }
  for (const reason of input.server) {
    const { code, message } = reason;
    if (out.length > 0) break;
    const blocked = code === 'PROMPT_BLOCKED' ? blockedWordOf(reason) : null;
    if (blocked) out.push(blocked);
    // The server explains these in its own words. What the form already names is not said twice.
    else if ((code === 'MODEL_NOT_ELIGIBLE' || code === 'PROMPT_BLOCKED') && message) {
      out.push({ key: 'generate.blocked.server', values: { message } });
    }
  }
  return out;
}

/** Which of the two limits is too small, what the take needs (its price and the second to spare) and what is left. */
function limitFull({ budgets, usd }: CloudBlockerInput): CloudBlocker {
  const short = budgets
    .filter(({ remainingAfterMicrosUsd: after }) => after !== null && after < 0)
    .sort((a, b) => a.remainingMicrosUsd - b.remainingMicrosUsd)[0];
  if (!short) return { key: 'generate.blocked.limitFull' };
  const values = {
    need: usd(short.remainingMicrosUsd - (short.remainingAfterMicrosUsd ?? 0)),
    left: usd(Math.max(0, short.remainingMicrosUsd)),
  };
  if (short.scope === LIMITS.day) return { key: 'generate.blocked.limitDay', values };
  if (short.scope === LIMITS.month) return { key: 'generate.blocked.limitMonth', values };
  return { key: 'generate.blocked.limitFull' };
}

// ---- a take after it started --------------------------------------------------------------------------------

/** What the person can do about a failed take: change it, or open the screen of the key or the limits. */
export type CloudFix = 'edit' | 'keys' | 'limits' | 'money' | 'check';

/** Codes of a video that is made and paid for, and whose file is still on its way to us. */
const FILE_WAITS = {
  FOREIGN_HOST: 'job.cloud.wait.host',
  IMPORT_FAILED: 'job.cloud.wait.download',
  NO_MEMORY: 'job.cloud.wait.memory',
  NO_DISK_SPACE: 'job.cloud.wait.disk',
  NOT_STORED: 'job.cloud.wait.storage',
} as const satisfies Record<string, StudioKey>;

/** Why the file of a finished take is not here yet. The server keeps trying to bring it in: nothing is left to cancel. */
export function fileWaitOf(job: Pick<AiJobSummary, 'status' | 'errorCode' | 'modelKey'>): StudioKey | null {
  if (!isCloudJob(job) || job.status !== 'RUNNING') return null;
  return FILE_WAITS[job.errorCode as keyof typeof FILE_WAITS] ?? null;
}

/**
 * The server explains in Russian why a paid take failed, with the reason of the seller and what happened to the money, and at
 * which unknown address its file lies. Null for other languages and other jobs: they show the text of the code.
 */
export function serverTextOf(
  job: Pick<AiJobSummary, 'status' | 'errorCode' | 'errorMessage' | 'modelKey'>,
  language: string,
): string | null {
  if (!isCloudJob(job) || language !== 'ru') return null;
  const isUnknownHost = fileWaitOf(job) === FILE_WAITS.FOREIGN_HOST;
  return job.status === 'FAILED_NEEDS_REVIEW' || isUnknownHost ? job.errorMessage || null : null;
}

/** Code of a running take: the seller was asked to stop and answered that it had already begun. */
const CANCEL_TOO_LATE = 'CANCEL_TOO_LATE';

/** A paid take that was cancelled too late: it still comes and is paid for, and its card says so in every language. */
export function lateCancelOf(
  job: Pick<AiJobSummary, 'status' | 'errorCode' | 'modelKey' | 'cancelRequestedAt'>,
): StudioKey | null {
  if (!isCloudJob(job) || job.cancelRequestedAt === null) return null;
  if (job.status === 'SUCCEEDED') return 'job.cloud.lateDone';
  return job.status === 'RUNNING' && job.errorCode === CANCEL_TOO_LATE ? 'job.cloud.lateRunning' : null;
}

export function cloudFailureOf(job: Pick<AiJobSummary, 'errorClass' | 'errorCode'>): {
  key: StudioKey;
  canRetry: boolean;
  fix?: CloudFix;
} {
  // One class covers very different cases, so our own codes come first. Up to NOT_SENT nothing has left our server.
  switch (job.errorCode) {
    case 'PRICE_CHANGED':
    case 'CONFIRMATION_OLD':
      return { key: 'job.cloud.priceChanged', canRetry: true };
    case 'SWITCHED_OFF':
      return { key: 'job.cloud.switchedOff', canRetry: true };
    case 'NOT_RESERVED':
    case 'LIMIT_LOWERED':
      return { key: 'job.cloud.limitLowered', canRetry: true, fix: 'limits' };
    case 'NOT_SENT':
      return { key: 'job.cloud.notSent', canRetry: true };
    case 'NO_MONEY':
      // The key is good: another one would not help.
      return { key: 'job.cloud.noMoney', canRetry: true, fix: 'money' };
    case 'FOREIGN_HOST':
    case 'IMPORT_FAILED':
    case 'UPLOAD_REJECTED':
      // Neither the picture nor the settings were wrong, and a repeat would be paid for again.
      return { key: 'job.cloud.noFile', canRetry: false };
  }
  switch (job.errorClass) {
    // The same picture or text would be refused again, and a refusal can cost money. So it is changed first.
    case 'CONTENT_REJECTED':
      return { key: 'job.cloud.rejected', canRetry: false, fix: 'edit' };
    case 'INVALID_INPUT':
      return { key: 'job.cloud.input', canRetry: false, fix: 'edit' };
    case 'AUTH_OR_QUOTA':
      return { key: 'job.cloud.auth', canRetry: true, fix: 'keys' };
    case 'PROVIDER_CAPACITY':
      return { key: 'job.cloud.busy', canRetry: true };
    case 'TRANSIENT':
      return { key: 'job.cloud.unavailable', canRetry: true };
    case 'BUDGET':
      return { key: 'job.cloud.budget', canRetry: true, fix: 'limits' };
    case 'UNKNOWN_STATE':
      // Never offered as a repeat: the seller may have made and billed the take. A new take is a new decision.
      return { key: 'job.cloud.lost', canRetry: false, fix: 'check' };
    default:
      return { key: 'job.cloud.failed', canRetry: true };
  }
}

const CENT = 10_000;

/** The money of one take in words: its price while it is made, then spent, counted in full after a lost answer, or nothing. */
export function moneyOf(
  job: Pick<AiJobSummary, 'status' | 'reservedMicrosUsd' | 'actualCostMicrosUsd' | 'estimateMicrosUsd'>,
): { key: StudioKey; micros: number; confirmed?: number } | null {
  const spent = job.actualCostMicrosUsd ?? 0;
  const confirmed = job.estimateMicrosUsd ?? 0;
  switch (job.status) {
    case 'SUCCEEDED':
    case 'FAILED_NEEDS_REVIEW':
    case 'REJECTED_SAFETY':
    case 'CANCELLED':
      if (spent === 0) return { key: 'job.cloud.notCharged', micros: 0 };
      // The seller bills the seconds of the finished video, and an earlier try may have been billed too. A part of a cent is
      // no news.
      if (job.status === 'SUCCEEDED' && spent - confirmed >= CENT) {
        return { key: 'job.cloud.spentOver', micros: spent, confirmed };
      }
      // Without a video the seller may or may not have charged it, so the text only says what counts in the limit.
      return {
        key: job.status === 'SUCCEEDED' ? 'job.cloud.spent' : 'job.cloud.countedInFull',
        micros: spent,
      };
    default: {
      // The limit holds back one second more than that, in case the video is longer. The person agreed to this price.
      const price = job.estimateMicrosUsd || job.reservedMicrosUsd || 0;
      return price > 0 ? { key: 'job.cloud.price', micros: price } : null;
    }
  }
}

/** The numbers of `moneyOf` for its text. */
export const moneyValues = (
  money: NonNullable<ReturnType<typeof moneyOf>>,
  usd: (micros: number) => string,
): Record<string, string> => ({
  ...(money.micros > 0 ? { price: usd(money.micros) } : {}),
  ...(money.confirmed === undefined ? {} : { confirmed: usd(money.confirmed) }),
});
