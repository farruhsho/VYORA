/**
 * The interface every AI provider adapter implements (video studio spec, section 9.2). It is fixed, so the gateway (WP-1)
 * and the adapters (comfyui WP-2, dev-mock) are built in parallel. Adapters are free and local in this build: a paid
 * provider has no adapter at all, so it can never be called.
 */
import type { AiTaskType } from '@prisma/client';

/** A prompt finding. Same shape as `LintFinding` of `@platform/contracts/dist/video-studio`. */
export interface LintFinding {
  ruleId: string;
  severity: 'warn' | 'error';
  messageKey: string;
  fixPresetId?: string;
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
}

export interface AdapterJobInput {
  taskType: AiTaskType;
  modelKey: string;
  recipe: ModelRecipe;
  prompt: string;
  negativePrompt: string | null;
  startImage: AdapterImageInput | null;
  refs: AdapterImageInput[];
  width: number;
  height: number;
  /** Null for a still. Video frame counts are 4k+1. */
  frames: number | null;
  seed: number;
  steps?: number;
}

export type ProviderErrorCode =
  'INVALID_INPUT' | 'TRANSIENT' | 'UNKNOWN_STATE' | 'PROVIDER_CAPACITY' | 'CONTENT_REJECTED' | 'AUTH';

/**
 * What went wrong at the provider. `mayHaveBeenAccepted` is true when the request may have reached it (for example a
 * timeout after sending): the gateway then never sends it again, it reconciles (BR-1226).
 */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly mayHaveBeenAccepted: boolean;
  readonly retryAfterMs?: number;

  constructor(
    code: ProviderErrorCode,
    message: string,
    opts: { mayHaveBeenAccepted?: boolean; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.mayHaveBeenAccepted = opts.mayHaveBeenAccepted ?? false;
    if (opts.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
  }
}

export const isProviderError = (error: unknown): error is ProviderError => error instanceof ProviderError;

export type SubmitResult = { kind: 'ACCEPTED'; providerRequestId: string; pollAfterMs: number };

export interface ProviderFile {
  /** Where the gateway downloads it from. Only hosts of the provider are allowed. */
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
  | { state: 'NOT_FOUND' };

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

export const readsOutputs = (adapter: object): adapter is AiAdapterOutputReader =>
  typeof (adapter as Partial<AiAdapterOutputReader>).readOutput === 'function';

export interface AiAdapter {
  /** 'comfyui' | 'dev-mock'. Equals `ai_providers.adapter_key`. */
  key: string;
  taskTypes: AiTaskType[];
  /** comfyui: false. When false a lost answer is never resent: the job is reconciled with `findByJob`. */
  idempotentSubmit: boolean;
  /**
   * 'set COMFYUI_URL' | 'awaiting files: …'. With a registry model key it answers for that model alone, so one model
   * without its files does not hide the others of the same provider.
   */
  configured(modelKey?: string): Promise<AdapterConfigured>;
  test(): Promise<ProviderTestResult>;
  estimate(input: AdapterJobInput): AdapterEstimate;
  submit(input: AdapterJobInput, ctx: { attemptKey: string; jobId: string }): Promise<SubmitResult>;
  poll(providerRequestId: string): Promise<PollResult>;
  cancel(providerRequestId: string): Promise<void>;
  /** Reconcile: finds what was sent for this job. Never resubmits. */
  findByJob(jobId: string): Promise<{ providerRequestId: string } | null>;
  cleanup?(outputs: ProviderFile[]): Promise<void>;
}
