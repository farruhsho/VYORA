import { Injectable } from '@nestjs/common';
import type { GenerationResultKind, Prisma } from '@prisma/client';
import { isAppError } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { Clock } from '../../../kernel/clock/clock';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { isDiskFull, isOutOfMemory } from '../../media/ffmpeg/media-tools';
import { MediaAssetsService } from '../../media/media-assets.service';
import { ForeignHostError, readsOutputs, type AiAdapter, type ProviderFile } from '../adapters/adapter.types';
import { AiBudgetsService } from '../ai-budgets.service';
import { STAGE_TEXT } from '../ai-errors';
import { AiGatewayService, type StoredInput } from '../ai-gateway.service';
import { inForce, priceOfInput } from '../ai-prices';
import type { StoredCapabilities } from '../ai.types';
import { isFinal } from '../ai.views';
import { AiAttemptsService, type AttemptRow } from './ai-attempts.service';

/** A generated file is never larger than this (media accepts 5 GB, a local take is a few MB). */
const MAX_OUTPUT_BYTES = 512 * 1024 ** 2;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
/** A paid result is brought in while the seller still keeps it (24 hours), because it cannot be made again for free. */
const PAID_RETRY_FOR_MS = 23 * 60 * 60_000;
/** Pauses between the tries; the last one repeats. `ai.sweep` takes an attempt for lost after 10 minutes of silence. */
const PAID_PAUSES_MS = [30_000, 60_000, 2 * 60_000, 4 * 60_000, 5 * 60_000] as const;

/** The seller or the line did not give the file. Whatever else goes wrong with an import goes wrong on our side. */
class NotFetched extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'NotFetched';
  }
}

/**
 * `ai.import {attemptId}` (spec 9.5): copies every output into our storage through `MediaAssetsService.importGenerated`
 * (the same checks as an upload), then in one transaction the results, a cost line, the settled reservation, SUCCEEDED
 * and `ai.job.finished`. The provider's copy is cleaned up afterwards. Takes are served from our media origin only.
 *
 * A paid take is lost only when its file is broken or the seller keeps it no longer. While this computer has no memory or
 * no disk, or the line is down, the take says so and is tried again. A free one uses up the repeats of the queue.
 */
@Injectable()
@JobHandler('ai.import')
export class AiImportHandler implements JobHandlerOf<'ai.import'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly media: MediaAssetsService,
    private readonly gateway: AiGatewayService,
    private readonly budgets: AiBudgetsService,
    private readonly attempts: AiAttemptsService,
    private readonly jobs: JobsService,
    private readonly crypto: CryptoService,
  ) {}

  async handle({ attemptId, tries = 0 }: QueuePayloads['ai.import'], context: JobContext): Promise<void> {
    const attempt = await this.attempts.load(attemptId);
    if (!attempt || attempt.status !== 'RUNNING' || isFinal(attempt.job.status)) return;
    const adapter = this.attempts.adapterOf(attempt);
    const files = ((attempt.responseMeta as { files?: ProviderFile[] } | null)?.files ??
      []) as ProviderFile[];
    const meta = ((attempt.responseMeta as { meta?: Record<string, unknown> } | null)?.meta ?? {}) as Record<
      string,
      unknown
    >;
    if (!adapter) return;
    const paid = priceOfInput(attempt.job.input) !== null;
    const now = this.clock.now();
    const age = now.getTime() - (attempt.submittedAt ?? attempt.createdAt).getTime();
    const isLastAttempt = paid ? age >= PAID_RETRY_FOR_MS : context.isLastAttempt;
    // A slow computer needs minutes for the checks. Meanwhile `ai.sweep` should not start a second import.
    await this.prisma.generationAttempt.update({
      where: { id: attemptId },
      data: { lastStatusCheckAt: now },
    });

    const imported: {
      file: ProviderFile;
      assetId: string;
      sha256: string | null;
      width: number | null;
      height: number | null;
      durationMs: number | null;
    }[] = [];
    try {
      if (files.length === 0) throw new NotFetched('The provider finished without a file');
      for (const [index, file] of files.entries()) {
        const view = await this.media.importGenerated(
          {
            id: this.crypto.derivedId(`ai.import:${attemptId}:${index}`),
            bytes: () => this.read(adapter, attempt, file, context.signal),
            allowedHosts: [],
            kind: file.kind,
            projectId: attempt.job.projectId,
            isTest: attempt.job.isTest || attempt.provider.isMock,
          },
          { isLastAttempt, signal: context.signal },
        );
        imported.push({
          file,
          assetId: view.id,
          sha256: view.sha256,
          // 0 means that the provider did not tell the size.
          width: view.width ?? (file.width || null),
          height: view.height ?? (file.height || null),
          durationMs: view.durationMs ?? file.durationMs,
        });
      }
    } catch (error) {
      const foreign = error instanceof ForeignHostError ? error : null;
      // The list of hosts can be corrected while the seller still keeps a paid video, so that one is asked for again.
      const final = isLastAttempt || isAppError(error, 'UPLOAD_REJECTED') || (foreign !== null && !paid);
      if (!final && !paid) throw error;
      await this.prisma.inTransaction(async (tx) => {
        const locked = await this.attempts.lockWaiting(tx, attemptId);
        if (!locked || isFinal(locked.job.status)) return;
        if (!final) {
          context.logger.warn({ err: error, attemptId, tries }, 'A paid result could not be brought in yet');
          await this.tryLater(tx, locked, tries, error);
          return;
        }
        await this.attempts.fail(tx, locked.job, attemptId, {
          errorClass: 'INVALID_INPUT',
          code: foreign
            ? 'FOREIGN_HOST'
            : isAppError(error, 'UPLOAD_REJECTED')
              ? error.code
              : 'IMPORT_FAILED',
          message: error instanceof Error ? error.message : String(error),
          stageText: paid
            ? foreign
              ? `${STAGE_TEXT.foreignHost} (${foreign.host})`
              : STAGE_TEXT.resultLost
            : STAGE_TEXT.importFailed,
          // The seller made the video, so its seconds are spent although we have no file.
          ...(paid ? { charge: billedMsOf(meta) ?? 'FULL' } : {}),
        });
      });
      return;
    }

    const done = await this.prisma.inTransaction(async (tx) => {
      const locked = await this.attempts.lockWaiting(tx, attemptId);
      if (!locked || locked.status !== 'RUNNING' || isFinal(locked.job.status)) return false;
      await this.record(tx, locked, imported, meta);
      return true;
    });
    if (done)
      await adapter
        .cleanup?.(files)
        .catch((error: unknown) => context.logger.warn({ err: error }, 'Cleanup failed'));
  }

  /** The screen says why a finished take is still not there. The seller is asked for nothing but its file again. */
  private async tryLater(
    tx: Prisma.TransactionClient,
    { id: attemptId, jobId }: AttemptRow,
    tries: number,
    error: unknown,
  ): Promise<void> {
    const now = this.clock.now();
    const { code, text } = waitingOf(error);
    await tx.generationAttempt.update({
      where: { id: attemptId },
      data: { lastStatusCheckAt: now, updatedAt: now },
    });
    await tx.generationJob.update({
      where: { id: jobId },
      data: {
        errorCode: code,
        errorMessage: text.slice(0, 2000),
        updatedAt: now,
      },
    });
    const pause = PAID_PAUSES_MS[tries] ?? PAID_PAUSES_MS.at(-1)!;
    await this.jobs.enqueue(
      'ai.import',
      { attemptId, tries: tries + 1 },
      { tx, startAfter: new Date(now.getTime() + pause) },
    );
  }

  private async record(
    tx: Prisma.TransactionClient,
    attempt: AttemptRow,
    imported: {
      file: ProviderFile;
      assetId: string;
      sha256: string | null;
      width: number | null;
      height: number | null;
      durationMs: number | null;
    }[],
    meta: Record<string, unknown>,
  ): Promise<void> {
    const now = this.clock.now();
    const job = attempt.job;
    const input = job.input as unknown as StoredInput;
    const recipe = (attempt.model.capabilities as StoredCapabilities | null)?.recipe ?? {};
    for (const item of imported) {
      await tx.generationResult.create({
        data: {
          jobId: job.id,
          attemptId: attempt.id,
          kind: item.file.kind as GenerationResultKind,
          assetId: item.assetId,
          width: item.width,
          height: item.height,
          durationMs: item.durationMs,
          // A paid seller takes no seed, so the one that was asked for made nothing and is not claimed here.
          seed: String(item.file.seed ?? (priceOfInput(job.input) ? '' : (input.settings?.seed ?? ''))),
          contentHash: item.sha256,
          json: {
            graphHash: meta.graphHash ?? null,
            modelKeys: meta.modelKeys ?? [attempt.model.key],
            loras: meta.loras ?? recipe.loras ?? [],
            steps: meta.steps ?? recipe.steps ?? null,
            cfg: meta.cfg ?? recipe.cfg ?? null,
            shift: meta.shift ?? recipe.shift ?? null,
            frames: input.shape?.frames ?? null,
            promptVersion: meta.promptVersion ?? null,
          } as Prisma.InputJsonValue,
          createdAt: now,
        },
      });
    }
    const actual = priceOfInput(job.input)
      ? await this.attempts.charge(tx, job, attempt.id, billedMsOf(meta) ?? 'FULL')
      : await this.freeCostLine(tx, attempt, imported.length);
    await tx.generationAttempt.update({
      where: { id: attempt.id },
      data: {
        status: 'SUCCEEDED',
        completedAt: now,
        latencyMs: attempt.submittedAt ? now.getTime() - attempt.submittedAt.getTime() : null,
        updatedAt: now,
      },
    });
    const updated = await tx.generationJob.update({
      where: { id: job.id },
      data: {
        status: 'SUCCEEDED',
        finishedAt: now,
        // A job that a person started again after a failure the seller billed has cost both.
        actualCostMicrosUsd: { increment: actual },
        reservedMicrosUsd: 0n,
        errorClass: null,
        errorCode: null,
        errorMessage: null,
        updatedAt: now,
      },
    });
    await this.attempts.circuit(tx, attempt.modelId, true, null);
    await this.gateway.finished(tx, updated);
  }

  /** The cost line of a job without a price per second, and its settled reservation. */
  private async freeCostLine(
    tx: Prisma.TransactionClient,
    attempt: AttemptRow,
    files: number,
  ): Promise<bigint> {
    const job = attempt.job;
    const now = this.clock.now();
    const price = await tx.aiModelPrice.findFirst({
      where: { modelId: attempt.modelId, ...inForce(now) },
      orderBy: { priceVersion: 'desc' },
    });
    const actual = job.estimateMicrosUsd ?? 0n;
    await tx.generationCostLine.create({
      data: {
        jobId: job.id,
        attemptId: attempt.id,
        attemptNo: attempt.attemptNo,
        providerId: attempt.providerId,
        modelId: attempt.modelId,
        priceVersion: price?.priceVersion ?? attempt.priceVersion,
        unit: price?.unit ?? (job.taskType === 'VIDEO_GENERATION' ? 'PER_VIDEO' : 'PER_IMAGE'),
        units: files,
        estimatedMicrosUsd: job.estimateMicrosUsd ?? 0n,
        actualMicrosUsd: actual,
        source: 'METERED',
        projectId: job.projectId,
        episodeId: job.episodeId,
        sceneId: job.sceneId,
        isTest: job.isTest,
        createdAt: now,
      },
    });
    await this.budgets.settle(tx, job.id, actual);
    return actual;
  }

  private async read(...args: Parameters<AiImportHandler['fetch']>): Promise<Buffer> {
    try {
      return await this.fetch(...args);
    } catch (error) {
      throw error instanceof ForeignHostError ? error : new NotFetched(error);
    }
  }

  /** The bytes of one output: from the adapter itself, or downloaded from the provider's own host only. */
  private async fetch(
    adapter: AiAdapter,
    attempt: AttemptRow,
    file: ProviderFile,
    signal: AbortSignal,
  ): Promise<Buffer> {
    if (readsOutputs(adapter)) return adapter.readOutput(file);
    const allowed = this.allowedHosts(attempt);
    let url: URL;
    try {
      url = new URL(file.url);
    } catch {
      throw new Error('The provider gave no valid address for its file');
    }
    if (!['http:', 'https:'].includes(url.protocol) || !allowed.includes(url.host)) {
      throw new Error(`The file is not on the provider's host (${url.host})`);
    }
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]),
    });
    if (!response.ok || !response.body)
      throw new Error(`The provider answered ${response.status} for its file`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_OUTPUT_BYTES) throw new Error('The generated file is too large');
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  /**
   * `host:port` the outputs may come from. ComfyUI is a local process on COMFYUI_URL; SafeHttpClient refuses http and
   * private addresses by design, so this one host is read directly and nothing else.
   */
  private allowedHosts(attempt: AttemptRow): string[] {
    const base =
      attempt.provider.adapterKey === 'comfyui' ? this.config.get('COMFYUI_URL') : attempt.provider.baseUrl;
    if (!base) return [];
    try {
      return [new URL(base).host];
    } catch {
      return [];
    }
  }
}

/** Why a finished take is not here yet. The screens say it by the code in every language, the text is for Russian readers. */
function waitingOf(error: unknown): { code: string; text: string } {
  if (error instanceof ForeignHostError)
    return { code: 'FOREIGN_HOST', text: `${STAGE_TEXT.foreignHostWaiting} (${error.host})` };
  if (error instanceof NotFetched) return { code: 'IMPORT_FAILED', text: STAGE_TEXT.resultWaiting };
  if (isOutOfMemory(error)) return { code: 'NO_MEMORY', text: STAGE_TEXT.memoryWaiting };
  if (isDiskFull(error)) return { code: 'NO_DISK_SPACE', text: STAGE_TEXT.diskWaiting };
  return { code: 'NOT_STORED', text: STAGE_TEXT.storageWaiting };
}

/** The seconds the seller bills, as it told them with the result. Null when it told none. */
function billedMsOf(meta: Record<string, unknown>): { billedMs: number } | null {
  const { billedMs } = meta;
  return typeof billedMs === 'number' && Number.isFinite(billedMs) && billedMs > 0 ? { billedMs } : null;
}
