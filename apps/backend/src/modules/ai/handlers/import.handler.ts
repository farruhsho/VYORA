import { Injectable } from '@nestjs/common';
import type { GenerationResultKind, Prisma } from '@prisma/client';
import { isAppError } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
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
/** A paid result is fetched again while the seller still keeps it (24 hours), because it cannot be made again for free. */
const PAID_RETRY_FOR_MS = 23 * 60 * 60_000;
const PAID_RETRY_MS = 5 * 60_000;

/**
 * `ai.import {attemptId}` (spec 9.5): copies every output into our storage through `MediaAssetsService.importGenerated`
 * (the same checks as an upload), then in one transaction the results, a cost line, the settled reservation, SUCCEEDED
 * and `ai.job.finished`. The provider's copy is cleaned up afterwards. Takes are served from our media origin only.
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
  ) {}

  async handle({ attemptId }: QueuePayloads['ai.import'], context: JobContext): Promise<void> {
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

    const imported: {
      file: ProviderFile;
      assetId: string;
      sha256: string | null;
      width: number | null;
      height: number | null;
      durationMs: number | null;
    }[] = [];
    try {
      if (files.length === 0) throw new Error('The provider finished without a file');
      for (const file of files) {
        const bytes = await this.read(adapter, attempt, file, context.signal);
        const view = await this.media.importGenerated({
          bytes,
          allowedHosts: [],
          kind: file.kind,
          projectId: attempt.job.projectId,
          isTest: attempt.job.isTest || attempt.provider.isMock,
        });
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
      const paid = priceOfInput(attempt.job.input) !== null;
      const foreign = error instanceof ForeignHostError ? error : null;
      // The list of hosts can be corrected while the seller still keeps a paid video, so that one is asked for again.
      const final = isAppError(error, 'UPLOAD_REJECTED') || (foreign !== null && !paid);
      // The quick repeats of the queue help against a broken line, not against a foreign host.
      if (!context.isLastAttempt && !final && !foreign) throw error;
      const now = this.clock.now();
      await this.prisma.inTransaction(async (tx) => {
        const locked = await this.attempts.lockWaiting(tx, attemptId);
        if (!locked || isFinal(locked.job.status)) return;
        const age = now.getTime() - (locked.submittedAt ?? locked.createdAt).getTime();
        if (paid && !final && age < PAID_RETRY_FOR_MS) {
          context.logger.warn({ err: error, attemptId }, 'A paid result could not be fetched yet');
          await tx.generationAttempt.update({
            where: { id: attemptId },
            data: { lastStatusCheckAt: now, updatedAt: now },
          });
          // The screen says why a finished take is still not there, and where its file is.
          await tx.generationJob.update({
            where: { id: locked.jobId },
            data: {
              errorCode: foreign ? 'FOREIGN_HOST' : 'IMPORT_FAILED',
              errorMessage: foreign
                ? `${STAGE_TEXT.foreignHostWaiting} (${foreign.host})`.slice(0, 2000)
                : STAGE_TEXT.resultWaiting,
              updatedAt: now,
            },
          });
          await this.jobs.enqueue(
            'ai.import',
            { attemptId },
            { tx, startAfter: new Date(now.getTime() + PAID_RETRY_MS) },
          );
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

  /** The bytes of one output: from the adapter itself, or downloaded from the provider's own host only. */
  private async read(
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

/** The seconds the seller bills, as it told them with the result. Null when it told none. */
function billedMsOf(meta: Record<string, unknown>): { billedMs: number } | null {
  const { billedMs } = meta;
  return typeof billedMs === 'number' && Number.isFinite(billedMs) && billedMs > 0 ? { billedMs } : null;
}
