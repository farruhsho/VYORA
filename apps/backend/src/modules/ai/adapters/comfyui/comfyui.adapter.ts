/**
 * The ComfyUI adapter (spec 9.6): the free local path. FLUX.2 klein 4B keys and Wan 2.2 TI2V-5B + LongLive takes run in a
 * ComfyUI that the owner starts himself (GPL-3.0, a separate process, never started from here) at COMFYUI_URL.
 *
 * Submitting is not idempotent: a /prompt that may have reached ComfyUI is never sent again. It maps to UNKNOWN_STATE
 * and the gateway reconciles with `findByJob`, which scans the queue and the history for `extra_data.dastovia_job`.
 *
 * Error mapping (9.6):
 *  - /prompt 400 with node_errors          → INVALID_INPUT  (not accepted)
 *  - connection refused                     → TRANSIENT      (not accepted)
 *  - timeout or broken socket after sending → UNKNOWN_STATE  (may have been accepted; never resent)
 *  - execution error "out of memory"        → PROVIDER_CAPACITY «Не хватило видеопамяти»
 *  - GPU lock held by someone else          → PROVIDER_CAPACITY «GPU занята: {owner}» (the lock file is not touched)
 */
import type { AiTaskType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { etaFromTimings, type ModelTimings } from '../../ai.types';
import {
  ProviderError,
  type AdapterConfigured,
  type AdapterEstimate,
  type AdapterImageInput,
  type AdapterJobInput,
  type AiAdapter,
  type PollResult,
  type ProviderFile,
  type ProviderTestResult,
  type SubmitResult,
} from '../adapter.types';
import { GpuBusyError, GpuLock, isLocalUrl } from './gpu-lock';
import {
  buildKlein,
  buildWan5b,
  describeGraph,
  requiredModelFiles,
  type BuiltGraph,
  type ModelFileRef,
  type ModelLoader,
} from './graphs';
import { HttpFailure, joinUrl, request, type HttpResponse } from './http';
import { graphKindFor, problems, stripPresetMarkers, type ComfyGraphKind } from './problems';

export const COMFYUI_ADAPTER_KEY = 'comfyui';

export interface ComfyUiAdapterOptions {
  /** COMFYUI_URL; null when not set (the adapter then reports «set COMFYUI_URL»). */
  baseUrl: string | null;
  /** COMFYUI_GPU_LOCK_PATH; the lock is used only when this is set and the URL is local. */
  gpuLockPath?: string | null;
  timeouts?: Partial<ComfyUiTimeouts>;
  /** How long `cancel` waits for an interrupted prompt to leave the queue. */
  cancelSettleMs?: number;
  /** How long a `configured()` answer is reused. */
  configuredTtlMs?: number;
  /** How long a complete model file list is trusted by `configured()` (files change only on install). Default 10 min. */
  filesTtlMs?: number;
  /**
   * How long after the last good `configured()` probe a slow or timed-out probe still counts as healthy (ComfyUI is
   * slow while it samples or swaps, often rendering our own take). Default 30 min.
   */
  busyGraceMs?: number;
  /** Wait before the first poll. */
  pollAfterMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ComfyUiTimeouts {
  /** /history, /queue, /object_info: long and tolerant, ComfyUI answers slowly while it swaps (lab: 240 s). */
  statusMs: number;
  /** POST /prompt: validation of a big graph can be slow; on a timeout the prompt is never resent. */
  submitMs: number;
  /** POST /upload/image. */
  uploadMs: number;
  /** /system_stats in `configured()` and `test()`, and /object_info in `configured()` (it runs on estimates). */
  probeMs: number;
  /** /queue delete, /interrupt, /free. */
  controlMs: number;
}

const DEFAULT_TIMEOUTS: ComfyUiTimeouts = {
  statusMs: 240_000,
  submitMs: 120_000,
  uploadMs: 120_000,
  probeMs: 10_000,
  controlMs: 30_000,
};

/** Measured ETAs (spec 9.6), used when the registry passes no `timings` in the recipe. */
export const DEFAULT_TIMINGS: Record<'klein' | 'wan5b', ModelTimings> = {
  klein: {
    etaSec: [
      { refs: 0, sec: 7 },
      { refs: 1, sec: 13 },
      { refs: 2, sec: 19 },
      { refs: 3, sec: 32 },
    ],
  },
  wan5b: {
    etaSec: [
      { width: 704, height: 1280, frames: 73, sec: 100 },
      { width: 704, height: 1280, frames: 81, sec: 140 },
      { width: 704, height: 1280, frames: 97, sec: 207 },
      { width: 480, height: 832, frames: 73, sec: 50 },
    ],
  },
};

const OOM_RE = /out of memory|outofmemory|\boom\b|allocation on device|not enough memory/i;
const VIDEO_EXT = /\.(mp4|webm|mov|mkv|gif)$/i;
const LOADERS: { loader: ModelLoader; input: ModelFileRef['input'] }[] = [
  { loader: 'UNETLoader', input: 'unet_name' },
  { loader: 'CLIPLoader', input: 'clip_name' },
  { loader: 'VAELoader', input: 'vae_name' },
  { loader: 'LoraLoaderModelOnly', input: 'lora_name' },
];

type QueueItem = [number, string, unknown, Record<string, unknown> | undefined, ...unknown[]];

interface HistoryEntry {
  prompt?: QueueItem;
  outputs?: Record<string, Record<string, unknown>>;
  status?: { status_str?: string; completed?: boolean; messages?: [string, Record<string, unknown>][] };
}

/** A stable ComfyUI prompt id per attempt, so the same attempt is recognisable in the queue and the history. */
export function promptIdFor(attemptKey: string): string {
  const h = createHash('sha256').update(`dastovia:comfyui:${attemptKey}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x40; // version 4 layout
  h[8] = (h[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** The input file name of an uploaded asset (spec 9.6). */
export function uploadNameFor(image: Pick<AdapterImageInput, 'assetId' | 'sha256'>): string {
  const safeId = image.assetId.replace(/[^A-Za-z0-9_-]/g, '_');
  return `dst_${safeId}_${image.sha256.slice(0, 8)}.png`;
}

export class ComfyUiAdapter implements AiAdapter {
  readonly key = COMFYUI_ADAPTER_KEY;
  readonly taskTypes: AiTaskType[] = ['IMAGE_GENERATION', 'VIDEO_GENERATION'];
  readonly idempotentSubmit = false;

  private readonly base: string | null;
  private readonly timeouts: ComfyUiTimeouts;
  private readonly lock: GpuLock | null;
  private readonly lockPath: string | null;
  /** What holds our GPU lock: prompt ids, and `job:<id>` while a submit is in flight or its answer was lost. */
  private readonly holders = new Set<string>();
  /** Per graph ('' = every graph), because the files of one model say nothing about another. */
  private readonly configuredCache = new Map<ComfyGraphKind | '', { at: number; value: AdapterConfigured }>();
  /** When `configured()` last found ComfyUI up with the model files of the graph. */
  private readonly lastGoodAt = new Map<ComfyGraphKind | '', number>();
  /** The model files ComfyUI last listed. */
  private fileList: { at: number; available: Map<ModelLoader, Set<string>> } | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: ComfyUiAdapterOptions) {
    this.base = opts.baseUrl ? opts.baseUrl.replace(/\/+$/, '') : null;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...opts.timeouts };
    this.lockPath = opts.gpuLockPath || null;
    this.lock =
      this.base && this.lockPath && isLocalUrl(this.base) ? new GpuLock({ path: this.lockPath }) : null;
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  // ---- configuration and health -----------------------------------------------------------------

  /**
   * Cheap readiness for the registry (it runs on every model list and estimate): only short probes, the file list
   * cached while complete, and a busy ComfyUI (a prompt of ours in flight, or a slow probe after an earlier success)
   * still counts as ready. Only a refused connection or a real answer can turn a good state bad.
   *
   * With a model key only the files of that model's graph count: the stills of FLUX.2 klein keep working after the
   * weights of Wan 2.2 5B were deleted (D-038). A model without a graph here asks for no file; `estimate()` refuses it.
   */
  async configured(modelKey?: string): Promise<AdapterConfigured> {
    if (!this.base) return { ok: false, reason: 'set COMFYUI_URL' };
    const kind = (modelKey && graphKindFor(modelKey)) || '';
    const cached = this.configuredCache.get(kind);
    if (cached && this.now() - cached.at < this.configuredTtl) return cached.value;
    const value = await this.probeConfigured(kind);
    if (value.ok) this.lastGoodAt.set(kind, this.now());
    this.configuredCache.set(kind, { at: this.now(), value });
    return value;
  }

  private get configuredTtl(): number {
    return this.opts.configuredTtlMs ?? 15_000;
  }

  private async probeConfigured(kind: ComfyGraphKind | ''): Promise<AdapterConfigured> {
    const goodAt = this.lastGoodAt.get(kind);
    const recentlyGood = goodAt !== undefined && this.now() - goodAt < (this.opts.busyGraceMs ?? 30 * 60_000);
    // One of our prompts is queued or running: ComfyUI was ready when we sent it and is busy with it now.
    if (recentlyGood && this.holders.size > 0) return { ok: true };

    let stats: HttpResponse;
    try {
      stats = await this.http('/system_stats', { timeoutMs: this.timeouts.probeMs });
    } catch (error) {
      if (error instanceof HttpFailure && error.kind === 'refused') {
        this.fileList = null;
        return { ok: false, reason: `ComfyUI not running at ${this.base}` };
      }
      if (recentlyGood) return { ok: true };
      return { ok: false, reason: `ComfyUI not answering at ${this.base}: ${(error as Error).message}` };
    }
    if (!stats.ok) return { ok: false, reason: `ComfyUI /system_stats answered ${stats.status}` };

    let missing: string[];
    try {
      missing = await this.missingFiles(kind || undefined);
    } catch (error) {
      if (recentlyGood) return { ok: true };
      return { ok: false, reason: `ComfyUI /object_info failed: ${(error as Error).message}` };
    }
    return missing.length > 0 ? { ok: false, reason: `awaiting files: ${missing.join(', ')}` } : { ok: true };
  }

  /** A list with every file of the graph is trusted for long; one with gaps only shortly, somebody may be copying. */
  private async missingFiles(kind?: ComfyGraphKind): Promise<string[]> {
    if (this.fileList) {
      const known = missingFrom(this.fileList.available, kind);
      const ttl = known.length === 0 ? (this.opts.filesTtlMs ?? 10 * 60_000) : this.configuredTtl;
      if (this.now() - this.fileList.at < ttl) return known;
    }
    const available = await this.availableFiles(this.timeouts.probeMs);
    this.fileList = { at: this.now(), available };
    return missingFrom(available, kind);
  }

  async test(): Promise<ProviderTestResult> {
    const lockOwner = await this.readLockOwner();
    if (!this.base) {
      return {
        ok: false,
        latencyMs: null,
        message: 'set COMFYUI_URL',
        details: { missingFiles: [], lockOwner },
      };
    }
    const started = this.now();
    let stats: HttpResponse;
    try {
      stats = await this.http('/system_stats', { timeoutMs: this.timeouts.probeMs });
    } catch (error) {
      const message =
        error instanceof HttpFailure && error.kind === 'refused'
          ? `ComfyUI not running at ${this.base}`
          : `ComfyUI not answering at ${this.base}: ${(error as Error).message}`;
      return { ok: false, latencyMs: null, message, details: { missingFiles: [], lockOwner } };
    }
    const latencyMs = Math.max(0, this.now() - started);
    if (!stats.ok) {
      return {
        ok: false,
        latencyMs,
        message: `ComfyUI /system_stats answered ${stats.status}`,
        details: { missingFiles: [], lockOwner },
      };
    }
    const devices = Array.isArray((stats.json as { devices?: unknown })?.devices)
      ? ((stats.json as { devices: Record<string, unknown>[] }).devices ?? [])
      : [];
    const mb = (v: unknown) => (typeof v === 'number' ? Math.round(v / 1024 / 1024) : undefined);
    const gpu = devices.find((d) => d.type !== 'cpu') ?? devices[0];

    const missingFiles: string[] = [];
    let message: string | undefined;
    try {
      // An explicit health check: patient, like the status calls.
      const available = await this.availableFiles(this.timeouts.statusMs);
      this.fileList = { at: this.now(), available };
      missingFiles.push(...missingFrom(available));
    } catch (error) {
      message = `ComfyUI /object_info failed: ${(error as Error).message}`;
    }
    if (!message && missingFiles.length > 0) message = `missing model files: ${missingFiles.join(', ')}`;

    const details: ProviderTestResult['details'] = {
      devices: devices.map((d) => String(d.name ?? d.type ?? 'device')),
      missingFiles,
      lockOwner,
    };
    const free = mb(gpu?.vram_free);
    const total = mb(gpu?.vram_total);
    if (free !== undefined) details.vramFreeMb = free;
    if (total !== undefined) details.vramTotalMb = total;
    return { ok: !message, latencyMs, ...(message ? { message } : {}), details };
  }

  // ---- estimate -----------------------------------------------------------------------------------

  estimate(input: AdapterJobInput): AdapterEstimate {
    const { warnings, errors } = problems(input);
    const kind = graphKindFor(input.modelKey);
    let etaSec: number | null = null;
    if (kind) {
      const timings = (input.recipe.timings as ModelTimings | undefined) ?? DEFAULT_TIMINGS[kind];
      etaSec = etaFromTimings(
        { timings },
        { width: input.width, height: input.height, frames: input.frames, refs: input.refs.length },
      );
    }
    return { costMicrosUsd: 0n, etaSec, warnings, errors };
  }

  // ---- submit -------------------------------------------------------------------------------------

  async submit(input: AdapterJobInput, ctx: { attemptKey: string; jobId: string }): Promise<SubmitResult> {
    const { errors } = problems(input);
    if (errors.length > 0) {
      throw new ProviderError('INVALID_INPUT', `invalid input: ${errors.map((e) => e.ruleId).join(', ')}`);
    }
    if (!this.base) throw new ProviderError('TRANSIENT', 'set COMFYUI_URL');

    const holder = `job:${ctx.jobId}`;
    await this.takeLock(holder);
    let promptId: string;
    try {
      const graph = await this.buildGraph(input);
      promptId = await this.queuePrompt(graph, ctx);
    } catch (error) {
      const providerError = this.toProviderError(error, false);
      // A prompt that may be queued keeps the lock until reconcile finds out what happened.
      if (!providerError.mayHaveBeenAccepted) await this.dropLock(holder);
      throw providerError;
    }
    this.holders.delete(holder);
    this.holders.add(promptId);
    return { kind: 'ACCEPTED', providerRequestId: promptId, pollAfterMs: this.opts.pollAfterMs ?? 5_000 };
  }

  private async buildGraph(input: AdapterJobInput): Promise<BuiltGraph> {
    const kind = graphKindFor(input.modelKey)!;
    const prompt = stripPresetMarkers(input.prompt);
    const recipe = input.recipe;
    const n = (v: unknown): number | undefined =>
      typeof v === 'number' && Number.isFinite(v) ? v : undefined;
    if (kind === 'klein') {
      const refs: string[] = [];
      for (const ref of input.refs) refs.push(await this.upload(ref));
      return buildKlein({
        prompt,
        refs,
        w: input.width,
        h: input.height,
        seed: input.seed,
        steps: input.steps ?? n(recipe.steps) ?? 4,
      });
    }
    const startImage = input.startImage ? await this.upload(input.startImage) : null;
    const loras = Array.isArray(recipe.loras) ? recipe.loras : [];
    const loraStrength = (part: string) => loras.find((l) => l.name.includes(part))?.strength;
    return buildWan5b({
      prompt,
      startImage,
      seed: input.seed,
      w: input.width,
      h: input.height,
      frames: input.frames ?? 73,
      steps: input.steps ?? n(recipe.steps),
      cfg: n(recipe.cfg),
      shift: n(recipe.shift),
      tile: n(recipe.vaeTile),
      fps: n(recipe.fps),
      loraFew: loraStrength('few-step'),
      loraCfg: loraStrength('_cfg_'),
      ...(input.negativePrompt ? { negative: input.negativePrompt } : {}),
    });
  }

  private async upload(image: AdapterImageInput): Promise<string> {
    const bytes = await image.bytes();
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), uploadNameFor(image));
    form.append('type', 'input');
    form.append('overwrite', 'false');
    let res: HttpResponse;
    try {
      res = await this.http('/upload/image', { method: 'POST', form, timeoutMs: this.timeouts.uploadMs });
    } catch (error) {
      // Nothing is queued by an upload, so even a lost answer is safe to try again.
      throw new ProviderError('TRANSIENT', `upload failed: ${(error as Error).message}`);
    }
    if (!res.ok) {
      const code = res.status >= 500 ? 'TRANSIENT' : 'INVALID_INPUT';
      throw new ProviderError(code, `upload answered ${res.status}: ${res.text.slice(0, 300)}`);
    }
    const name = (res.json as { name?: unknown })?.name;
    const subfolder = (res.json as { subfolder?: unknown })?.subfolder;
    if (typeof name !== 'string' || !name)
      throw new ProviderError('TRANSIENT', 'upload answered without a name');
    return typeof subfolder === 'string' && subfolder ? `${subfolder}/${name}` : name;
  }

  private async queuePrompt(built: BuiltGraph, ctx: { attemptKey: string; jobId: string }): Promise<string> {
    const wanted = promptIdFor(ctx.attemptKey);
    let res: HttpResponse;
    try {
      res = await this.http('/prompt', {
        method: 'POST',
        json: {
          prompt: built.graph,
          prompt_id: wanted,
          client_id: ctx.attemptKey,
          extra_data: {
            dastovia_job: ctx.jobId,
            dastovia_attempt: ctx.attemptKey,
            dastovia_graph: built.graphHash,
          },
        },
        timeoutMs: this.timeouts.submitMs,
      });
    } catch (error) {
      if (error instanceof HttpFailure && error.kind === 'refused') {
        throw new ProviderError('TRANSIENT', `ComfyUI not running at ${this.base}`, { retryAfterMs: 30_000 });
      }
      throw new ProviderError(
        'UNKNOWN_STATE',
        `the prompt may have reached ComfyUI (${(error as Error).message}); it is not sent again`,
        { mayHaveBeenAccepted: true },
      );
    }
    if (res.ok) {
      const id = (res.json as { prompt_id?: unknown })?.prompt_id;
      if (typeof id === 'string' && id) return id;
      throw new ProviderError('UNKNOWN_STATE', 'ComfyUI accepted the prompt without an id', {
        mayHaveBeenAccepted: true,
      });
    }
    if (res.status === 400) {
      throw new ProviderError(
        'INVALID_INPUT',
        `Ошибка графа ComfyUI: ${describePromptError(res.json, res.text)}`,
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new ProviderError('AUTH', `ComfyUI refused the prompt (${res.status})`);
    }
    // A server error after the request arrived: it may or may not be queued.
    throw new ProviderError('UNKNOWN_STATE', `ComfyUI answered ${res.status}; the prompt is not sent again`, {
      mayHaveBeenAccepted: true,
    });
  }

  // ---- poll ---------------------------------------------------------------------------------------

  async poll(providerRequestId: string): Promise<PollResult> {
    const entry = await this.historyEntry(providerRequestId);
    if (entry) return this.finish(providerRequestId, entry);

    const queue = await this.queue();
    if (queue.running.some((i) => i[1] === providerRequestId)) {
      return { state: 'RUNNING', progress: { stage: 'running' } };
    }
    if (queue.pending.some((i) => i[1] === providerRequestId)) {
      return { state: 'RUNNING', progress: { stage: 'queued' } };
    }
    // It may have finished between the two reads.
    const late = await this.historyEntry(providerRequestId);
    if (late) return this.finish(providerRequestId, late);
    await this.dropLock(providerRequestId);
    return { state: 'NOT_FOUND' };
  }

  private async finish(promptId: string, entry: HistoryEntry): Promise<PollResult> {
    const status = entry.status ?? {};
    const messages = Array.isArray(status.messages) ? status.messages : [];
    const failed = messages.some((m) => m[0] === 'execution_error');
    // ComfyUI writes status_str 'error' for an interrupted run too (execution_interrupted, no execution_error):
    // a cancel or an owner's stop in the ComfyUI UI is not a graph error.
    if (!failed && messages.some((m) => m[0] === 'execution_interrupted')) {
      await this.dropLock(promptId);
      return { state: 'FAILED', error: new ProviderError('TRANSIENT', 'interrupted in ComfyUI') };
    }
    if (failed || status.status_str === 'error') {
      await this.dropLock(promptId);
      return { state: 'FAILED', error: executionError(messages) };
    }
    if (status.status_str !== 'success' && status.completed !== true) {
      return { state: 'RUNNING', progress: { stage: 'finishing' } };
    }
    const facts = describeGraph(entry.prompt?.[2]);
    const files: ProviderFile[] = [];
    for (const output of Object.values(entry.outputs ?? {})) {
      for (const key of ['images', 'video', 'gifs']) {
        const list = output[key];
        if (!Array.isArray(list)) continue;
        for (const f of list as Record<string, unknown>[]) {
          if (typeof f.filename !== 'string' || (f.type !== undefined && f.type !== 'output')) continue;
          const video = VIDEO_EXT.test(f.filename);
          const q = new URLSearchParams({
            filename: f.filename,
            subfolder: typeof f.subfolder === 'string' ? f.subfolder : '',
            type: 'output',
          });
          files.push({
            url: `${joinUrl(this.base!, '/view')}?${q.toString()}`,
            kind: video ? 'VIDEO' : 'IMAGE',
            seed: facts.seed,
            width: facts.width ?? 0,
            height: facts.height ?? 0,
            durationMs:
              video && facts.frames && facts.fps ? Math.round((facts.frames / facts.fps) * 1000) : null,
            fileName: f.filename,
          });
        }
      }
    }
    await this.dropLock(promptId);
    if (files.length === 0) {
      return {
        state: 'FAILED',
        error: new ProviderError('INVALID_INPUT', 'Ошибка графа ComfyUI: no output file'),
      };
    }
    const extra = entry.prompt?.[3] ?? {};
    const timing = (type: string) =>
      messages.find((m) => m[0] === type)?.[1]?.timestamp as number | undefined;
    const start = timing('execution_start');
    const end = timing('execution_success');
    return {
      state: 'DONE',
      files,
      meta: {
        promptId,
        graphHash: extra.dastovia_graph ?? null,
        modelKeys: facts.modelFiles,
        loras: facts.loras,
        steps: facts.steps,
        cfg: facts.cfg,
        shift: facts.shift,
        frames: facts.frames,
        fps: facts.fps,
        width: facts.width,
        height: facts.height,
        ...(start && end ? { executionMs: end - start } : {}),
      },
    };
  }

  // ---- cancel -------------------------------------------------------------------------------------

  async cancel(providerRequestId: string): Promise<void> {
    if (!this.base) return;
    let queue = await this.queue();
    if (queue.pending.some((i) => i[1] === providerRequestId)) {
      await this.control('/queue', { delete: [providerRequestId] });
      queue = await this.queue();
    }
    if (queue.running.some((i) => i[1] === providerRequestId)) {
      await this.control('/interrupt', { prompt_id: providerRequestId });
      const deadline = this.now() + (this.opts.cancelSettleMs ?? 15_000);
      while (this.now() < deadline) {
        await this.sleep(500);
        const q = await this.queue();
        if (!q.running.some((i) => i[1] === providerRequestId)) break;
      }
    }
    await this.dropLock(providerRequestId);
  }

  // ---- reconcile ----------------------------------------------------------------------------------

  async findByJob(jobId: string): Promise<{ providerRequestId: string } | null> {
    const holder = `job:${jobId}`;
    const ofJob = (item: QueueItem | undefined) => item?.[3]?.dastovia_job === jobId;
    const queue = await this.queue();
    const queued = [...queue.running, ...queue.pending].find(ofJob);
    if (queued) {
      if (this.holders.delete(holder)) this.holders.add(queued[1]);
      return { providerRequestId: queued[1] };
    }
    const res = await this.status('/history?max_items=500');
    const history = (res.json && typeof res.json === 'object' ? res.json : {}) as Record<
      string,
      HistoryEntry
    >;
    // Newest last in ComfyUI's history; prefer the newest attempt of the job.
    const found = Object.entries(history)
      .filter(([, e]) => ofJob(e.prompt))
      .sort(([, a], [, b]) => Number(b.prompt?.[0] ?? 0) - Number(a.prompt?.[0] ?? 0))[0];
    await this.dropLock(holder);
    return found ? { providerRequestId: found[0] } : null;
  }

  // ---- cleanup ------------------------------------------------------------------------------------

  /** Asks ComfyUI to unload models and free memory after an import (the lab saw ~10 GB kept after sampling). */
  async cleanup(_outputs: ProviderFile[]): Promise<void> {
    if (!this.base) return;
    try {
      await this.control('/free', { unload_models: true, free_memory: true });
    } catch {
      // best effort: a busy or stopped ComfyUI frees its memory itself on exit
    }
  }

  // ---- helpers ------------------------------------------------------------------------------------

  private http(path: string, opts: Parameters<typeof request>[2]): Promise<HttpResponse> {
    return request(this.base!, path, opts);
  }

  /** A status read: transport failures become TRANSIENT (polling simply tries again later). */
  private async status(path: string): Promise<HttpResponse> {
    if (!this.base) throw new ProviderError('TRANSIENT', 'set COMFYUI_URL');
    let res: HttpResponse;
    try {
      res = await this.http(path, { timeoutMs: this.timeouts.statusMs });
    } catch (error) {
      throw new ProviderError('TRANSIENT', `ComfyUI ${path}: ${(error as Error).message}`, {
        retryAfterMs: 30_000,
      });
    }
    if (!res.ok)
      throw new ProviderError('TRANSIENT', `ComfyUI ${path} answered ${res.status}`, {
        retryAfterMs: 30_000,
      });
    return res;
  }

  private async control(path: string, json: unknown): Promise<void> {
    let res: HttpResponse;
    try {
      res = await this.http(path, { method: 'POST', json, timeoutMs: this.timeouts.controlMs });
    } catch (error) {
      throw new ProviderError('TRANSIENT', `ComfyUI ${path}: ${(error as Error).message}`);
    }
    if (!res.ok) throw new ProviderError('TRANSIENT', `ComfyUI ${path} answered ${res.status}`);
  }

  private async historyEntry(promptId: string): Promise<HistoryEntry | null> {
    const res = await this.status(`/history/${encodeURIComponent(promptId)}`);
    const all = (res.json && typeof res.json === 'object' ? res.json : {}) as Record<string, HistoryEntry>;
    return all[promptId] ?? null;
  }

  private async queue(): Promise<{ running: QueueItem[]; pending: QueueItem[] }> {
    const res = await this.status('/queue');
    const q = (res.json ?? {}) as { queue_running?: unknown; queue_pending?: unknown };
    const list = (v: unknown) => (Array.isArray(v) ? (v.filter(Array.isArray) as QueueItem[]) : []);
    return { running: list(q.queue_running), pending: list(q.queue_pending) };
  }

  private async availableFiles(timeoutMs: number): Promise<Map<ModelLoader, Set<string>>> {
    const out = new Map<ModelLoader, Set<string>>();
    for (const { loader, input } of LOADERS) {
      const res = await this.http(`/object_info/${loader}`, { timeoutMs });
      if (!res.ok) throw new Error(`/object_info/${loader} answered ${res.status}`);
      const node = (res.json as Record<string, { input?: { required?: Record<string, unknown> } }>)?.[loader];
      out.set(loader, new Set(comboOptions(node?.input?.required?.[input])));
    }
    return out;
  }

  private async readLockOwner(): Promise<string | null> {
    if (!this.lockPath) return null;
    const reader = this.lock ?? new GpuLock({ path: this.lockPath });
    try {
      return await reader.heldBy();
    } catch {
      return null;
    }
  }

  private async takeLock(holder: string): Promise<void> {
    if (!this.lock) return;
    if (this.holders.size === 0 || !this.lock.held) {
      try {
        await this.lock.acquire();
      } catch (error) {
        if (error instanceof GpuBusyError) {
          throw new ProviderError(
            'PROVIDER_CAPACITY',
            `GPU занята: ${error.owner}${error.stale ? ' (процесс владельца завершён; снимите замок вручную)' : ''}`,
            { retryAfterMs: 60_000 },
          );
        }
        throw new ProviderError('TRANSIENT', `GPU lock: ${(error as Error).message}`);
      }
    }
    this.holders.add(holder);
  }

  /** Releases our lock once nothing of ours is queued or running any more. */
  private async dropLock(holder: string): Promise<void> {
    this.holders.delete(holder);
    if (!this.lock || this.holders.size > 0 || !this.lock.held) return;
    await this.lock.release();
  }

  private toProviderError(error: unknown, mayHaveBeenAccepted: boolean): ProviderError {
    if (error instanceof ProviderError) return error;
    return new ProviderError('TRANSIENT', (error as Error)?.message ?? String(error), {
      mayHaveBeenAccepted,
    });
  }
}

function missingFrom(available: Map<ModelLoader, Set<string>>, kind?: ComfyGraphKind): string[] {
  return requiredModelFiles(kind)
    .filter((f) => !available.get(f.loader)?.has(f.name))
    .map((f) => f.name);
}

/** The names a loader offers: `[[names...], {...}]` (classic) or `["COMBO", {options: [...]}]` (v3 schema). */
function comboOptions(spec: unknown): string[] {
  if (!Array.isArray(spec)) return [];
  if (Array.isArray(spec[0])) return spec[0].filter((x): x is string => typeof x === 'string');
  const options = (spec[1] as { options?: unknown } | undefined)?.options;
  return Array.isArray(options) ? options.filter((x): x is string => typeof x === 'string') : [];
}

function describePromptError(json: unknown, text: string): string {
  const body = (json ?? {}) as {
    error?: { message?: string; details?: string };
    node_errors?: Record<string, { class_type?: string; errors?: { message?: string; details?: string }[] }>;
  };
  const parts: string[] = [];
  if (body.error?.message) parts.push(body.error.message);
  for (const [id, ne] of Object.entries(body.node_errors ?? {})) {
    const first = ne.errors?.[0];
    parts.push(
      `${ne.class_type ?? 'node'} ${id}: ${first?.message ?? ''}${first?.details ? ` (${first.details})` : ''}`,
    );
  }
  return (parts.join('; ') || text || 'invalid prompt').slice(0, 500);
}

function executionError(messages: [string, Record<string, unknown>][]): ProviderError {
  const data = messages.find((m) => m[0] === 'execution_error')?.[1] ?? {};
  const text = [data.exception_type, data.exception_message].filter((x) => typeof x === 'string').join(': ');
  if (OOM_RE.test(text)) {
    return new ProviderError('PROVIDER_CAPACITY', `Не хватило видеопамяти: ${text.slice(0, 300)}`, {
      retryAfterMs: 120_000,
    });
  }
  const node = typeof data.node_type === 'string' ? ` (${data.node_type})` : '';
  return new ProviderError(
    'INVALID_INPUT',
    `Ошибка графа ComfyUI${node}: ${(text || 'execution error').slice(0, 400)}`,
  );
}
