/**
 * The interface every AI provider adapter implements (video studio spec, section 9.2). ComfyUI and dev-mock are free and
 * local. The two sellers of HappyWan (fal.ai and Alibaba, D-045) cost money: they implement `PaidSeller` as well, and the
 * gateway starts them only for the owner, with a confirmed price and inside the spending limits. Any other paid provider
 * has no adapter, so it can never be called.
 */
import type { AiTaskType } from '@prisma/client';

/** A prompt finding. Same shape as `LintFinding` of `@platform/contracts/dist/video-studio`. */
export interface LintFinding {
  ruleId: string;
  severity: 'warn' | 'error';
  messageKey: string;
  fixPresetId?: string;
  /** Text for a person, when the rule has no translation key of its own. */
  message?: string;
}

/** `capabilities.recipe` of a registry model: the measured defaults of its graph. Unknown keys are kept. */
export interface ModelRecipe {
  steps?: number;
  cfg?: number;
  shift?: number;
  width?: number;
  height?: number;
  frames?: number;
  fps?: number;
  /** VAEDecodeTiled tile size. */
  vaeTile?: number;
  loras?: { name: string; strength: number }[];
  files?: { name: string; sha256?: string | null }[];
  [key: string]: unknown;
}

/** An input picture: the start frame or a reference. The bytes are read only when the adapter needs them. */
export interface AdapterImageInput {
  assetId: string;
  bytes: () => Promise<Buffer>;
  sha256: string;
  width?: number | null;
  height?: number | null;
}

/** What a cloud video model is asked for: whole seconds and a named resolution instead of frames and pixels. */
export interface CloudVideoAsk {
  /** As chosen; the adapter refuses what it does not know, it never picks another value. */
  resolution: string | null;
  durationSec: number | null;
  /** Null: the default of the model for a vertical film (9:16). */
  aspectRatio: string | null;
  fps: number | null;
  audio: boolean;
  /** A person typed a seed. The model takes none, so the estimate says so. */
  seedAsked?: boolean;
  /** Price region the confirmed price belongs to. Null while a price is only being asked for. */
  region: string | null;
}

export interface AdapterJobInput {
  taskType: AiTaskType;
  modelKey: string;
  recipe: ModelRecipe;
  prompt: string;
  negativePrompt: string | null;
  startImage: AdapterImageInput | null;
  /** The last frame. Only a model whose adapter says so uses it. */
  endImage?: AdapterImageInput | null;
  refs: AdapterImageInput[];
  /** Always there for a video; the local graphs use `width`, `height` and `frames`. */
  cloud?: CloudVideoAsk;
  width: number;
  height: number;
  /** Null for a still. Video frame counts are 4k+1. */
  frames: number | null;
  seed: number;
  steps?: number;
}

export type ProviderErrorCode =
  | 'INVALID_INPUT'
  | 'TRANSIENT'
  | 'UNKNOWN_STATE'
  | 'PROVIDER_CAPACITY'
  | 'CONTENT_REJECTED'
  | 'AUTH'
  /** The account at the seller is empty. The key is good. */
  | 'NO_MONEY';

/**
 * What went wrong at the provider. `mayHaveBeenAccepted` is true when the request may have reached it (for example a
 * timeout after sending): the gateway then never sends it again, it reconciles (BR-1226).
 */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly mayHaveBeenAccepted: boolean;
  readonly retryAfterMs?: number;
  /** The seller may take money for this failure (fal.ai and code 422): the job is then settled at its full price. */
  readonly mayBeCharged: boolean;
  /** Text for a person. Without it the gateway uses the general text of the code. */
  readonly userText?: string;

  constructor(
    code: ProviderErrorCode,
    message: string,
    opts: {
      mayHaveBeenAccepted?: boolean;
      retryAfterMs?: number;
      mayBeCharged?: boolean;
      userText?: string;
    } = {},
  ) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.mayHaveBeenAccepted = opts.mayHaveBeenAccepted ?? false;
    this.mayBeCharged = opts.mayBeCharged ?? false;
    if (opts.userText !== undefined) this.userText = opts.userText;
    if (opts.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
  }
}

/**
 * A finished result lies on a host that is not one of the documented hosts of its provider, so it is not fetched. Asking
 * again at once changes nothing; a paid result is asked for again later, because the list of hosts can be corrected while
 * the seller still keeps the file.
 */
export class ForeignHostError extends Error {
  constructor(readonly host: string) {
    super(`The result is on a host that is not on the list: ${host}`);
    this.name = 'ForeignHostError';
  }
}

export const isProviderError = (error: unknown): error is ProviderError => error instanceof ProviderError;

export interface SubmitContext {
  attemptKey: string;
  jobId: string;
  /**
   * The last look before money is spent. An adapter of a paid seller calls it after its own preparations and directly
   * before the request; when it throws, nothing may be sent.
   */
  beforeSend?: () => Promise<void>;
}

export type SubmitResult = { kind: 'ACCEPTED'; providerRequestId: string; pollAfterMs: number };

export interface ProviderFile {
  /**
   * Where the gateway downloads it from. Only hosts of the provider are allowed. An adapter with `readOutput` may put its
   * own reference here: the addresses of a paid seller are signed, so they are never stored.
   */
  url: string;
  kind: 'VIDEO' | 'IMAGE';
  seed: number | null;
  width: number;
  height: number;
  durationMs: number | null;
  fileName: string;
}

export type PollResult =
  | { state: 'RUNNING'; progress: { stage: string; step?: number; steps?: number } | null }
  | { state: 'DONE'; files: ProviderFile[]; meta: Record<string, unknown> }
  | { state: 'FAILED'; error: ProviderError }
  /** Stopped at the provider before it ran. */
  | { state: 'CANCELLED' }
  | { state: 'NOT_FOUND' };

/** STOPPED: it will not run and costs nothing. TOO_LATE: it runs or has ended, so its result still comes. */
export type CancelOutcome = 'STOPPED' | 'TOO_LATE';

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number | null;
  /** Why it is not ok, for the admin screen. */
  message?: string;
  details: {
    devices?: string[];
    vramFreeMb?: number;
    vramTotalMb?: number;
    missingFiles: string[];
    lockOwner: string | null;
  };
}

export type AdapterConfigured = { ok: true } | { ok: false; reason: string };

export interface AdapterEstimate {
  costMicrosUsd: 0n;
  etaSec: number | null;
  warnings: LintFinding[];
  errors: LintFinding[];
}

/**
 * Optional, beside `AiAdapter`: an adapter whose outputs are not behind an HTTP address (dev-mock writes files). Without
 * it the gateway downloads `ProviderFile.url`, and only from the provider's own host (COMFYUI_URL for comfyui).
 */
export interface AiAdapterOutputReader {
  readOutput(file: ProviderFile): Promise<Buffer>;
}

/**
 * Beside `AiAdapter`: a seller that takes money. The gateway counts the price itself from `ai_model_prices`; the adapter
 * only says which price list applies. `poll()` puts the billed milliseconds into `meta.billedMs` when the seller tells them.
 */
export interface PaidSeller {
  /** Region of the price list of the connected account, for example `ap-southeast-1` or `global`. Null: not connected. */
  priceRegion(): Promise<string | null>;
  /** Pixels a take will have without an input frame. */
  sizeOf(ask: CloudVideoAsk): { width: number; height: number };
}

export const isPaidSeller = <T extends object>(adapter: T | null): adapter is T & PaidSeller =>
  adapter !== null && typeof (adapter as Partial<PaidSeller>).priceRegion === 'function';

export const readsOutputs = (adapter: object): adapter is AiAdapterOutputReader =>
  typeof (adapter as Partial<AiAdapterOutputReader>).readOutput === 'function';

export interface AiAdapter {
  /** 'comfyui' | 'dev-mock' | 'fal-ai' | 'alibaba'. Equals `ai_providers.adapter_key`. */
  key: string;
  taskTypes: AiTaskType[];
  /** Without it the adapter takes every model of its provider that has a fitting task. */
  runsModel?(modelKey: string): boolean;
  /** False for all of them. When false a lost answer is never resent: the job is reconciled with `findByJob`. */
  idempotentSubmit: boolean;
  /**
   * 'set COMFYUI_URL' | 'awaiting files: …'. With a registry model key it answers for that model alone, so one model
   * without its files does not hide the others of the same provider.
   */
  configured(modelKey?: string): Promise<AdapterConfigured>;
  test(): Promise<ProviderTestResult>;
  estimate(input: AdapterJobInput): AdapterEstimate;
  submit(input: AdapterJobInput, ctx: SubmitContext): Promise<SubmitResult>;
  poll(providerRequestId: string): Promise<PollResult>;
  /** Nothing (or STOPPED) means the provider stopped it. */
  cancel(providerRequestId: string): Promise<CancelOutcome | void>;
  /**
   * Reconcile: finds what was sent for this job. Never resubmits. A provider that cannot search by our id has no such
   * method: a request whose answer was lost then counts as sent and paid.
   */
  findByJob?(jobId: string): Promise<{ providerRequestId: string } | null>;
  cleanup?(outputs: ProviderFile[]): Promise<void>;
}
