import {
  permissionScope,
  type AiBlocker,
  type AiEstimate,
  type AiEstimatePricing,
  type AiJobItem,
  type AiRun,
  type PermissionName,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { AiCostClass, BudgetScope, GenerationJob, MediaAsset, PriceUnit, Prisma } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { OutboxService } from '../../kernel/events/outbox.service';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { SettingsService } from '../../kernel/settings/settings.service';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { StorageService } from '../../kernel/storage/storage.service';
import { contentHash } from '../../kernel/util/canonical-json';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { objectOf } from '../media/upload/intake.service';
import {
  isPaidSeller,
  type AdapterImageInput,
  type AdapterJobInput,
  type CloudVideoAsk,
  type ModelRecipe,
  type PaidSeller,
} from './adapters/adapter.types';
import { AiAdapterRegistry } from './ai-adapter.registry';
import { AiBudgetsService, isPlatformScope } from './ai-budgets.service';
import { STAGE_TEXT } from './ai-errors';
import {
  amountOf,
  billingOf,
  holdOf,
  priceOfInput,
  rowFor,
  snapshotOf,
  type ModelBilling,
  type PriceSnapshot,
} from './ai-prices';
import { AiRegistryService, isOwner } from './ai-registry.service';
import {
  EXCLUSIONS,
  etaFromTimings,
  framesFor,
  isPaid,
  parseResolution,
  type Candidate,
  type GatewayCommand,
  type StoredCapabilities,
} from './ai.types';
import { JOB_INCLUDE, failureIsRetryable, isFinal, jobSummaryOf, type JobRow } from './ai.views';
import { EstimateTokens, type PricedUntil } from './estimate-token';
import { PromptSafetyService } from './prompt-safety.service';

/** Who may start jobs (contract `JOB_STARTERS`). */
export const JOB_STARTERS: readonly PermissionName[] = [
  'studio.generate',
  'brand.production.manage',
  'marketing.campaign.edit',
];
/** BR-1228: manual retries of one job. */
const MAX_MANUAL_RETRIES = 5;
const MAX_TAKES_PER_ACTION = 50;
/** Under this name `staff_operations` keeps the hashes of the paid confirmations that were used. */
const CONFIRMATIONS = 'ai.paid-confirmation';

/** Body of `POST /ai/jobs/:jobId/retry`, as far as the gateway reads it. */
interface RetryBody {
  modelId?: string | undefined;
  estimateToken?: string | undefined;
  costCapMicrosUsd?: number | undefined;
}

type BlockerCode = AiBlocker['code'];
interface Blocker extends AiBlocker {
  error: AppError;
}

/** The resolved size of one take. */
interface Shape {
  width: number;
  height: number;
  frames: number | null;
  fps: number | null;
}

/** One job as it will be created: one take of one item (spec 9.2, «one GenerationJob per take»). */
interface PlannedJob {
  itemIndex: number;
  take: number;
  takes: number;
  item: AiJobItem;
  candidate: Candidate;
  shape: Shape;
  estimateMicros: bigint | null;
  units: { unit: PriceUnit; quantity: number; amountMicrosUsd: number }[];
  etaSec: number | null;
  /** The exact price of a take of a paid cloud model (D-045). Null on every other job. */
  price: PriceSnapshot | null;
  /** End of that price, when one is announced. */
  priceEnds: Date | null;
}

interface Plan {
  jobs: PlannedJob[];
  items: AiEstimate['items'];
  blockers: Blocker[];
  warnings: string[];
  projectId: string | null;
  etaSec: number | null;
}

/**
 * The estimate with its ETA (spec 3.1: «~3–4 мин»). Returned as is: the response contract strips `etaSec` until
 * AiEstimateSchema has the field (asked of the orchestrator), and passes it through after.
 */
export type GatewayEstimate = AiEstimate & { etaSec: number | null };

/** Not sent to a provider yet. */
const isWaiting = (status: GenerationJob['status']): boolean =>
  status === 'PENDING_APPROVAL' || status === 'BLOCKED_BUDGET' || status === 'QUEUED';

/**
 * The only way to start AI work (spec 9.4). Two steps even at $0: without a token it prices, with the token of that
 * price it starts exactly that. One job per take; jobs, reservations and the dispatch jobs commit together.
 */
@Injectable()
export class AiGatewayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly jobs: JobsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly registry: AiRegistryService,
    private readonly adapters: AiAdapterRegistry,
    private readonly budgets: AiBudgetsService,
    private readonly safety: PromptSafetyService,
    private readonly tokens: EstimateTokens,
    private readonly operations: StaffOperationsService,
  ) {}

  // ---- estimate --------------------------------------------------------------------------------

  /** Prices the action. Starts nothing; a blocked action has no token. */
  async estimate(actor: UserActor, cmd: GatewayCommand): Promise<GatewayEstimate> {
    await this.requireSwitchOn();
    const plan = await this.prisma.inTransaction((tx) => this.plan(tx, actor, cmd));
    return this.estimateOf(actor, cmd, plan, await this.budgetImpact(actor, plan));
  }

  /**
   * `POST /ai/jobs` and every studio action that spends: without a token the estimate, with it the started jobs. A
   * repeated key answers with the jobs it started, even when its token has expired since.
   */
  async run(actor: UserActor, cmd: GatewayCommand, requestKey: string): Promise<AiRun> {
    if (!cmd.estimateToken) return { outcome: 'ESTIMATE', estimate: await this.estimate(actor, cmd) };
    return this.prisma.inTransaction((tx) => this.submit(tx, actor, cmd, requestKey), { timeoutMs: 30_000 });
  }

  /**
   * The yes to a list of takes that are bought one after another (D-048): every check of `submit`, and nothing starts. It
   * uses the confirmation up and answers with the agreed price of each item. The caller then starts every take with an
   * estimate of its own and with this price as its cap, so a take never costs more than the person has seen.
   */
  async confirm(tx: Tx, actor: UserActor, cmd: GatewayCommand): Promise<bigint[]> {
    if (!cmd.estimateToken) throw new Error('confirm() needs the estimate token; call estimate() first');
    const confirmed = this.tokens.verify(cmd.estimateToken, actor.userId, tokenBody(cmd));
    await this.requireSwitchOn(tx);
    const plan = await this.plan(tx, actor, cmd);
    if (plan.blockers.length > 0) throw plan.blockers[0]!.error;
    EstimateTokens.samePrice(confirmed, pricedUntil(plan.jobs));
    await this.useConfirmation(tx, actor, plan, cmd.estimateToken);
    return cmd.items.map((_, index) =>
      plan.jobs
        .filter(({ itemIndex }) => itemIndex === index)
        .reduce((sum, { estimateMicros }) => sum + (estimateMicros ?? 0n), 0n),
    );
  }

  /**
   * Creates the jobs in the caller's transaction: QUEUED (or PENDING_APPROVAL above the approval threshold), reserved
   * on every budget scope, with `ai.dispatch` enqueued in the same transaction. The studio calls it after its own gate
   * checks, so a gate and the start of its job commit together.
   */
  async submit(tx: Tx, actor: UserActor, cmd: GatewayCommand, requestKey: string): Promise<AiRun> {
    if (!cmd.estimateToken) throw new Error('submit() needs the estimate token; call estimate() first');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-request:${requestKey}`}, 0))`;
    const replay = await this.replay(tx, actor, cmd, requestKey);
    if (replay) return replay;

    const confirmed = this.tokens.verify(cmd.estimateToken, actor.userId, tokenBody(cmd));
    await this.requireSwitchOn(tx);
    const plan = await this.plan(tx, actor, cmd);
    if (plan.blockers.length > 0) throw plan.blockers[0]!.error;
    EstimateTokens.samePrice(confirmed, pricedUntil(plan.jobs));
    await this.useConfirmation(tx, actor, plan, cmd.estimateToken);

    const now = this.clock.now();
    const factor = await this.settings.get('ai.reservation_factor');
    const threshold = microsOfUsd(await this.settings.get('ai.job_approval_threshold_usd'));
    const capFactor = await this.settings.get('ai.job_cost_cap_factor');
    const retries = {
      CHEAP: await this.settings.get('ai.retries.cheap'),
      EXPENSIVE: await this.settings.get('ai.retries.expensive'),
    } satisfies Record<AiCostClass, number>;
    const scopes = this.budgets.scopesFor(actor.userId, plan.projectId, hasPaid(plan.jobs));
    // `plan()` blocks an unknown price; this keeps an unknown one from ever counting as $0 here. A paid cloud take has an
    // exact price that the owner has just confirmed: that confirmation is the approval (BR-1204).
    const toStart = plan.jobs.filter(
      (job) => job.price !== null || (job.estimateMicros !== null && job.estimateMicros <= threshold),
    );
    const reservePerJob = (job: PlannedJob) => reservationOf(job, factor);
    const budgets = await this.budgets.reserve(
      tx,
      scopes,
      toStart.reduce((sum, job) => sum + reservePerJob(job), 0n),
      plan.jobs.length,
    );

    const created: JobRow[] = [];
    for (const [index, planned] of plan.jobs.entries()) {
      const { item, candidate } = planned;
      const unpriced = storedInput(planned, baseSeed(item, requestKey, planned.itemIndex), requestHash(cmd));
      const input: StoredInput = planned.price
        ? { ...unpriced, price: { ...planned.price, confirmedAt: now.toISOString() } }
        : unpriced;
      const needsApproval = !toStart.includes(planned);
      const estimate = planned.estimateMicros ?? 0n;
      const configurationId = await this.configurationId(tx, item, plan.projectId);
      const job = await tx.generationJob.create({
        data: {
          idempotencyKey: `${requestKey}:${index}`,
          taskType: item.taskType,
          status: needsApproval ? 'PENDING_APPROVAL' : 'QUEUED',
          priority: 5,
          projectId: item.target.projectId ?? null,
          episodeId: item.target.episodeId ?? null,
          sceneId: item.target.sceneId ?? null,
          shotId: item.target.shotId ?? null,
          characterId: item.target.characterId ?? null,
          campaignId: item.target.campaignId ?? null,
          configurationId,
          routingMode: item.routingMode ?? 'QUALITY',
          selectedModelId: candidate.model.id,
          input: input as unknown as Prisma.InputJsonValue,
          // Without the price: the same take asked for on another day has the same input.
          inputHash: contentHash(unpriced),
          forPublication: cmd.forPublication,
          qualityStage: item.qualityStage ?? 'DRAFT',
          // A paid take is never sent a second time by itself: every generation needs its own confirmation (D-045).
          maxAttempts: planned.price ? 1 : Math.min(5, retries[candidate.model.costClass]),
          maxFallbacks: 0,
          estimateMicrosUsd: estimate,
          costCapMicrosUsd: BigInt(Math.floor(Number(estimate) * capFactor)),
          reservedMicrosUsd: needsApproval ? 0n : reservePerJob(planned),
          ...(planned.price ? { budgetApprovalById: actor.userId, budgetApprovedAt: now } : {}),
          requestedById: actor.userId,
          isTest: candidate.model.provider.isMock,
          queuedAt: now,
          createdAt: now,
        },
        include: JOB_INCLUDE,
      });
      if (!needsApproval) {
        for (const budget of budgets) {
          await tx.aiBudgetReservation.create({
            data: {
              budgetId: budget.id,
              jobId: job.id,
              attemptNo: 1,
              amountMicrosUsd: reservePerJob(planned),
            },
          });
        }
        await this.enqueueDispatch(tx, job);
      }
      if (planned.price) this.recordPaidStart(tx, 'ai.paid_job.start', job.id, planned);
      created.push(job);
    }
    const people = await this.people([actor.userId]);
    const jobs = created.map((job) => jobSummaryOf(job, people));
    const pending = created.some((job) => job.status === 'PENDING_APPROVAL');
    return pending
      ? { outcome: 'PENDING_APPROVAL', jobs, result: null }
      : { outcome: 'STARTED', jobs, result: null };
  }

  // ---- cancel and retry ------------------------------------------------------------------------

  /**
   * Stops a job. A waiting job ends at once; one that is at the provider gets `cancel_requested_at`, which the trigger
   * enforces (no new attempt), and the poll asks the provider to stop. Audited.
   */
  async cancel(actor: UserActor, jobId: string, reason: string | undefined): Promise<GenerationJob> {
    const cancelled = await this.prisma.inTransaction(async (tx) => {
      const job = await this.lockJob(tx, jobId);
      await this.requireJobAccess(actor, job, ['ai.queue.manage', ...JOB_STARTERS]);
      if (isFinal(job.status) || job.cancelRequestedAt !== null) {
        throw new AppError('INVALID_STATE', { currentState: job.status });
      }
      return this.cancelLocked(tx, actor, job, reason);
    });
    // A job at the provider: ask it to stop now, the poll confirms. A failure here changes nothing.
    if (cancelled.status !== 'CANCELLED' && cancelled.currentProviderRequestId && cancelled.selectedModelId) {
      const model = await this.prisma.aiModel.findUnique({
        where: { id: cancelled.selectedModelId },
        include: { provider: true },
      });
      const adapter = model ? this.adapters.get(model.provider.adapterKey) : null;
      // A paid seller answers whether it was still in time, and the money depends on it: only `ai.poll` asks.
      if (!isPaidSeller(adapter))
        await adapter?.cancel(cancelled.currentProviderRequestId).catch(() => undefined);
    }
    return cancelled;
  }

  /**
   * Inside the transaction of a caller that has checked the person: ends a job that was not sent yet, so nothing is paid.
   * False: it is at the seller already, or it is over, and stays as it is.
   */
  async cancelWaiting(tx: Tx, actor: UserActor, jobId: string, reason: string): Promise<boolean> {
    const job = await this.lockJob(tx, jobId);
    if (!isWaiting(job.status)) return false;
    await this.cancelLocked(tx, actor, job, reason);
    return true;
  }

  private async cancelLocked(
    tx: Tx,
    actor: UserActor,
    job: GenerationJob,
    reason: string | undefined,
  ): Promise<GenerationJob> {
    const now = this.clock.now();
    const waiting = isWaiting(job.status);
    const updated = await tx.generationJob.update({
      where: { id: job.id },
      data: {
        cancelRequestedAt: now,
        cancelRequestedById: actor.userId,
        cancelReason: reason ?? null,
        ...(waiting
          ? {
              status: 'CANCELLED',
              finishedAt: now,
              reservedMicrosUsd: 0n,
              errorClass: 'CANCELLED',
              errorMessage: STAGE_TEXT.cancelled,
            }
          : {}),
        updatedAt: now,
      },
    });
    if (waiting) {
      await this.budgets.release(tx, job.id);
      await this.finished(tx, updated);
    } else if (priceOfInput(job.input)) {
      await this.askSellerToStop(tx, job.id);
    }
    this.audit.record(tx, {
      action: 'ai.job.cancel',
      entityType: 'generation_job',
      entityId: job.id,
      before: { status: job.status },
      after: { status: updated.status, cancelRequestedAt: now.toISOString() },
      ...(reason ? { reasonText: reason } : {}),
    });
    return updated;
  }

  /**
   * A paid seller gives the money back only until it begins, and the next status check can be 30 s away. So it is asked
   * now, by a job of its own. Nothing to do while the take has no id at the seller: `recordSubmitted` comes here then.
   */
  async askSellerToStop(tx: Tx, jobId: string): Promise<void> {
    const attempt = await tx.generationAttempt.findFirst({
      where: { jobId, status: { in: ['SUBMITTED', 'RUNNING'] }, providerRequestId: { not: null } },
      orderBy: { attemptNo: 'desc' },
      select: { id: true },
    });
    if (!attempt) return;
    await this.jobs.enqueue('ai.poll', { attemptId: attempt.id, poll: 1, cancel: true }, { tx, priority: 0 });
  }

  /**
   * Manual retry after FAILED_NEEDS_REVIEW (BR-1228). Priced like a new job (two steps). Refused after a content
   * rejection and while the state at the provider is unknown: never a blind resubmission (BR-1226).
   *
   * The second step runs once per key: a repeat of it answers with the job as it is now, also when the take of the first
   * call has failed again since. The job row alone cannot tell such a repeat from a new wish.
   */
  async retry(actor: UserActor, jobId: string, body: RetryBody): Promise<AiRun> {
    const job = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!job) throw notFound('job');
    await this.requireJobAccess(actor, job, ['ai.queue.manage', ...JOB_STARTERS]);
    const cmd = this.retryCommand(job, body);
    if (!body.estimateToken) {
      this.requireRetryable(job);
      const estimate = await this.estimate(actor, cmd);
      await this.prisma.inTransaction(async (tx) => {
        this.audit.record(tx, {
          action: 'ai.job.retry_priced',
          entityType: 'generation_job',
          entityId: job.id,
          after: { modelId: body.modelId ?? job.selectedModelId, blocked: estimate.estimateToken === null },
        });
      });
      return { outcome: 'ESTIMATE', estimate };
    }
    return this.prisma.inTransaction(async (tx) => {
      await this.operations.once(tx, async () => {
        await this.startRetry(tx, actor, jobId, cmd, body.estimateToken!);
        return { jobId };
      });
      return { outcome: 'STARTED', jobs: [await this.summary(tx, jobId)], result: null };
    });
  }

  /** The second step of a retry: the job goes back into the queue with the price that was just confirmed. */
  private async startRetry(
    tx: Tx,
    actor: UserActor,
    jobId: string,
    cmd: GatewayCommand,
    estimateToken: string,
  ): Promise<void> {
    const locked = await this.lockJob(tx, jobId);
    // Somebody else has just started it again: the answer is the job as it is.
    if (locked.status !== 'FAILED_NEEDS_REVIEW' && locked.manualRetryCount > 0 && !isFinal(locked.status)) {
      this.audit.record(tx, {
        action: 'ai.job.retry',
        entityType: 'generation_job',
        entityId: locked.id,
        after: { repeated: true, status: locked.status },
      });
      return;
    }
    this.requireRetryable(locked);
    const confirmed = this.tokens.verify(estimateToken, actor.userId, tokenBody(cmd));
    await this.requireSwitchOn(tx);
    const plan = await this.plan(tx, actor, cmd);
    if (plan.blockers.length > 0) throw plan.blockers[0]!.error;
    EstimateTokens.samePrice(confirmed, pricedUntil(plan.jobs));
    await this.useConfirmation(tx, actor, plan, estimateToken);
    const planned = plan.jobs[0]!;
    const now = this.clock.now();
    const amount = planned.estimateMicros ?? 0n;
    const held = roomOf(planned);
    const budgets = await this.budgets.reserve(
      tx,
      this.budgets.scopesFor(actor.userId, locked.projectId, planned.price !== null),
      held,
      1,
    );
    const { price: _earlier, ...input } = locked.input as unknown as StoredInput;
    const updated = await tx.generationJob.update({
      where: { id: locked.id },
      data: {
        status: 'QUEUED',
        manualRetryCount: { increment: 1 },
        input: {
          ...input,
          // Another model can mean another size, and the price is the one that was just confirmed.
          shape: planned.shape,
          ...(planned.price ? { price: { ...planned.price, confirmedAt: now.toISOString() } } : {}),
          // The attempt this retry starts at, so dispatch marks it and the ones after it as manual.
          manualRetryFrom: locked.attemptCount + 1,
        } as unknown as Prisma.InputJsonValue,
        selectedModelId: planned.candidate.model.id,
        estimateMicrosUsd: amount,
        costCapMicrosUsd: amount,
        reservedMicrosUsd: held,
        budgetApprovalById: planned.price ? actor.userId : null,
        budgetApprovedAt: planned.price ? now : null,
        errorClass: null,
        errorCode: null,
        errorMessage: null,
        finishedAt: null,
        nextAttemptAt: null,
        currentProviderRequestId: null,
        updatedAt: now,
      },
    });
    // A new reservation row per retry: the number after every earlier one (a job may never have reached a provider).
    const last = await tx.aiBudgetReservation.aggregate({
      where: { jobId: locked.id },
      _max: { attemptNo: true },
    });
    const attemptNo = Math.max(locked.attemptCount, last._max.attemptNo ?? 0) + 1;
    for (const budget of budgets) {
      await tx.aiBudgetReservation.create({
        data: {
          budgetId: budget.id,
          jobId: locked.id,
          attemptNo,
          amountMicrosUsd: held,
        },
      });
    }
    await this.enqueueDispatch(tx, updated);
    if (planned.price) this.recordPaidStart(tx, 'ai.paid_job.retry', locked.id, planned);
    this.audit.record(tx, {
      action: 'ai.job.retry',
      entityType: 'generation_job',
      entityId: locked.id,
      before: { status: locked.status },
      after: { status: 'QUEUED', manualRetryCount: updated.manualRetryCount },
    });
  }

  /** The command of `POST /ai/estimates` and `POST /ai/jobs`: publishable when the project is (BR-1337). */
  async commandOf(
    items: AiJobItem[],
    spend: { estimateToken?: string | undefined; costCapMicrosUsd?: number | undefined },
  ): Promise<GatewayCommand> {
    const projectId = items.find(({ target }) => target.projectId)?.target.projectId;
    const project = projectId
      ? await this.prisma.productionProject.findUnique({
          where: { id: projectId },
          select: { publishable: true },
        })
      : null;
    return {
      items,
      forPublication: project?.publishable ?? false,
      action: 'ai.createJobs',
      estimateToken: spend.estimateToken,
      costCapMicrosUsd: spend.costCapMicrosUsd,
    };
  }

  // ---- shared with the job handlers --------------------------------------------------------------

  async enqueueDispatch(
    tx: Tx,
    job: Pick<GenerationJob, 'id' | 'priority'>,
    startAfter?: Date,
  ): Promise<void> {
    await this.jobs.enqueue(
      'ai.dispatch',
      { generationJobId: job.id },
      {
        tx,
        singletonKey: job.id,
        priority: Math.max(0, Math.min(9, job.priority)),
        ...(startAfter ? { startAfter } : {}),
      },
    );
  }

  /** `ai.job.finished` for the studio and the pipeline, in the transaction of the final status. */
  async finished(
    tx: Tx,
    job: Pick<GenerationJob, 'id' | 'status' | 'stageRunId' | 'localizationJobId'>,
  ): Promise<void> {
    await this.outbox.publish(tx, 'ai.job.finished', {
      generationJobId: job.id,
      status: job.status,
      stageRunId: job.stageRunId,
      localizationJobId: job.localizationJobId,
    });
  }

  /** Lazy bytes of an input picture, from our own storage. */
  imageInput(
    asset: Pick<MediaAsset, 'id' | 'bucket' | 'objectKey' | 'contentSha256' | 'width' | 'height'>,
  ): AdapterImageInput {
    return {
      assetId: asset.id,
      sha256: asset.contentSha256 ?? '',
      width: asset.width,
      height: asset.height,
      bytes: async () => {
        const { body } = await this.storage.get(objectOf(asset));
        const chunks: Buffer[] = [];
        for await (const chunk of body)
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
        return Buffer.concat(chunks);
      },
    };
  }

  /** What an adapter receives for a stored job. */
  async adapterInput(
    job: Pick<GenerationJob, 'taskType' | 'input'>,
    modelKey: string,
    recipe: ModelRecipe,
  ): Promise<AdapterJobInput> {
    const input = job.input as unknown as StoredInput;
    const refs = input.references ?? [];
    const assets = await this.prisma.mediaAsset.findMany({
      where: { id: { in: refs.map(({ assetId }) => assetId) } },
    });
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const first = refs.find(({ kind }) => kind === 'FIRST_FRAME');
    const last = refs.find(({ kind }) => kind === 'LAST_FRAME');
    const others = refs.filter((ref) => ref !== first && ref.kind !== 'LAST_FRAME');
    const image = (assetId: string) => {
      const asset = byId.get(assetId);
      if (!asset) throw new Error(`Reference ${assetId} is gone`);
      return this.imageInput(asset);
    };
    return {
      taskType: job.taskType,
      modelKey,
      recipe,
      prompt: input.prompt ?? '',
      negativePrompt: input.negativePrompt ?? null,
      startImage: first ? image(first.assetId) : null,
      endImage: last ? image(last.assetId) : null,
      refs: others.map(({ assetId }) => image(assetId)),
      ...(job.taskType === 'VIDEO_GENERATION'
        ? { cloud: cloudAskOf(input.settings, input.price?.region ?? null) }
        : {}),
      width: input.shape.width,
      height: input.shape.height,
      frames: input.shape.frames,
      seed: input.settings.seed,
      ...(typeof recipe.steps === 'number' ? { steps: recipe.steps } : {}),
    };
  }

  async summary(db: Tx | PrismaService, jobId: string) {
    const job = await db.generationJob.findUniqueOrThrow({ where: { id: jobId }, include: JOB_INCLUDE });
    return jobSummaryOf(job, await this.people(job.requestedById ? [job.requestedById] : []));
  }

  async people(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.profile.findMany({
      where: { userId: { in: wanted } },
      select: { userId: true, displayName: true },
    });
    return new Map(rows.map(({ userId, displayName }) => [userId, displayName]));
  }

  /** Own-scoped staff reach the jobs of their projects and their own requests; NOT_FOUND otherwise. */
  async requireJobAccess(
    actor: UserActor,
    job: Pick<GenerationJob, 'projectId' | 'requestedById'>,
    permissions: readonly PermissionName[],
  ): Promise<void> {
    if (permissions.some((name) => permissionScope(actor.permissions, name) === 'any')) return;
    if (!permissions.some((name) => permissionScope(actor.permissions, name) === 'own')) {
      throw new AppError('FORBIDDEN');
    }
    if (job.requestedById === actor.userId) return;
    if (job.projectId && (await this.isMember(actor.userId, job.projectId))) return;
    throw notFound('job');
  }

  async isMember(userId: string, projectId: string): Promise<boolean> {
    return (
      (await this.prisma.productionProject.count({
        where: { id: projectId, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      })) > 0
    );
  }

  // ---- planning ----------------------------------------------------------------------------------

  private async plan(tx: Tx, actor: UserActor, cmd: GatewayCommand): Promise<Plan> {
    const blockers: Blocker[] = [];
    const warnings: string[] = [];
    const jobs: PlannedJob[] = [];
    const items: AiEstimate['items'] = [];
    const projectIds = new Set(cmd.items.map(({ target }) => target.projectId ?? null));
    if (projectIds.size > 1) {
      throw new AppError('VALIDATION_FAILED', [
        { path: 'body.items', code: 'custom', message: 'All jobs of one action belong to one project' },
      ]);
    }
    const projectId = [...projectIds][0] ?? null;
    if (!cmd.targetChecked) await this.checkTargets(tx, actor, cmd.items, projectId);
    const takes = cmd.items.reduce((sum, item) => sum + (item.input.settings?.count ?? 1), 0);
    if (takes > MAX_TAKES_PER_ACTION) {
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'body.items',
          code: 'custom',
          message: `One action starts at most ${MAX_TAKES_PER_ACTION} jobs`,
        },
      ]);
    }

    for (const [itemIndex, item] of cmd.items.entries()) {
      const prompt = item.input.prompt;
      const block = (code: BlockerCode, message: string, error: AppError, found?: AiBlocker['found']) =>
        blockers.push({ code, message, itemIndex, error, ...(found ? { found } : {}) });
      if (needsPrompt(item.taskType) && !prompt) {
        throw new AppError('VALIDATION_FAILED', [
          { path: `body.items.${itemIndex}.input.prompt`, code: 'custom', message: 'A prompt is required' },
        ]);
      }
      const verdict = await this.safety.checkInput(item.input);
      if (!verdict.ok) {
        block(
          'PROMPT_BLOCKED',
          `Prompt blocked: ${verdict.rule}`,
          new AppError('PROMPT_BLOCKED', { rule: verdict.rule, word: verdict.word }),
          { rule: verdict.rule, word: verdict.word },
        );
      }
      const refs = await this.checkReferences(tx, actor, item, projectId);
      const route = item.modelId
        ? { modelId: item.modelId, routingMode: null }
        : await this.registry.defaultRoute(item.taskType, projectId, tx);
      const preferred = route.modelId;
      const list = await this.registry.candidates(
        item.taskType,
        {
          projectId,
          publishable: cmd.forPublication,
          ownerAsks: isOwner(actor),
          ...(item.modelId ? { modelId: item.modelId } : {}),
        },
        tx,
      );
      const candidate = this.registry.pick(list, preferred, route.routingMode, item.modelId !== undefined);
      const count = item.input.settings?.count ?? 1;
      if (!candidate) {
        // The model that should have taken the work explains why nothing does: the asked or the default one.
        const wanted = preferred ? list.excluded.filter(({ modelId }) => modelId === preferred) : [];
        const explained = wanted.length > 0 ? wanted : list.excluded;
        const onlyPaid = wanted.length === 0 && list.eligible.some(isPaid);
        const reasons = onlyPaid
          ? ['Бесплатной модели для этой задачи сейчас нет. Платную модель выбирают в списке сами']
          : explained.flatMap(({ modelKey, reasons }) =>
              reasons.map((reason) => `${modelKey}: ${EXCLUSIONS[reason].label}`),
            );
        if (item.modelId && list.excluded.length === 0) throw notFound('model');
        const awaiting =
          wanted.length > 0 &&
          wanted.every(({ reasons }) =>
            reasons.every(
              (reason) =>
                reason === 'PROVIDER_NOT_CONFIGURED' ||
                reason === 'NO_ADAPTER' ||
                reason === 'NO_MODEL_FILES',
            ),
          );
        if (awaiting) {
          const key = wanted[0]!.modelKey;
          block(
            'INTEGRATION_AWAITING_CONFIGURATION',
            reasons.join('; '),
            new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: integrationOf(key) }),
          );
        } else {
          block(
            'MODEL_NOT_ELIGIBLE',
            reasons.length > 0 ? reasons.join('; ') : `No model can do ${item.taskType}`,
            new AppError('MODEL_NOT_ELIGIBLE', { reasons: reasons.length > 0 ? reasons : ['no model'] }),
          );
        }
        items.push(estimateItem(item, null, null, [], null));
        continue;
      }
      const adapter = this.adapters.forTask(
        candidate.model.provider.adapterKey,
        item.taskType,
        candidate.model.key,
      );
      const seller: PaidSeller | null = isPaidSeller(adapter) ? adapter : null;
      const cloud = cloudAskOf(item.input.settings ?? {}, seller ? await seller.priceRegion() : null);
      const shape = seller ? cloudShapeOf(seller, cloud) : shapeOf(item, candidate);
      const recipe = recipeOf(candidate);
      const probe: AdapterJobInput = {
        taskType: item.taskType,
        modelKey: candidate.model.key,
        recipe,
        prompt: prompt ?? '',
        negativePrompt: item.input.negativePrompt ?? null,
        startImage: refs.first ? this.imageInput(refs.first) : null,
        endImage: refs.last ? this.imageInput(refs.last) : null,
        refs: refs.others.map((asset) => this.imageInput(asset)),
        ...(item.taskType === 'VIDEO_GENERATION' ? { cloud } : {}),
        width: shape.width,
        height: shape.height,
        frames: shape.frames,
        seed: item.input.settings?.seed ?? 0,
      };
      const adapterEstimate = adapter?.estimate(probe) ?? null;
      for (const finding of adapterEstimate?.warnings ?? []) {
        warnings.push(finding.message ?? finding.messageKey);
      }
      for (const finding of adapterEstimate?.errors ?? []) {
        block(
          'MODEL_NOT_ELIGIBLE',
          finding.message ?? finding.messageKey,
          new AppError('MODEL_NOT_ELIGIBLE', {
            reasons: [`${finding.ruleId}: ${finding.message ?? finding.messageKey}`],
          }),
        );
      }
      const price = seller ? sellerPriceOf(candidate, cloud) : priceOf(candidate, shape);
      // What the adapter refused has no price yet: its own message says what to change.
      const refused = (adapterEstimate?.errors.length ?? 0) > 0;
      if (price.estimate === null && !(seller && refused)) {
        // A price the gateway cannot count (per token, per character) is never zero (BR-1202): nothing can be
        // reserved for it, so it cannot start.
        block(
          'MODEL_NOT_ELIGIBLE',
          `${candidate.model.key}: ${EXCLUSIONS.NO_PRICE.label}`,
          new AppError('MODEL_NOT_ELIGIBLE', {
            reasons: [`${candidate.model.key}: ${EXCLUSIONS.NO_PRICE.label}`],
          }),
        );
      }
      const perTakeEta =
        adapterEstimate?.etaSec ??
        etaFromTimings(candidate.model.capabilities, {
          width: shape.width,
          height: shape.height,
          frames: shape.frames,
          refs: refs.others.length,
        });
      items.push(estimateItem(item, candidate, price.estimate, price.units, count, price));
      for (let take = 0; take < count; take++) {
        jobs.push({
          itemIndex,
          take,
          takes: count,
          item,
          candidate,
          shape,
          estimateMicros: price.estimate,
          units: price.units,
          etaSec: perTakeEta,
          price: price.snapshot ?? null,
          priceEnds: price.ends ?? null,
        });
      }
    }

    // Quota: the jobs of today plus these (brief 3 section 2).
    const scopes = this.budgets.scopesFor(actor.userId, projectId, hasPaid(jobs));
    const current = await this.budgets.peek(tx, scopes);
    for (const ref of scopes) {
      const row = current.get(ref.scopeKey)!;
      if (row.maxJobs !== null && row.jobCount + jobs.length > row.maxJobs) {
        blockers.push({
          code: 'GENERATION_LIMIT_REACHED',
          message: `Лимит заданий: ${row.maxJobs}`,
          itemIndex: null,
          error: new AppError('GENERATION_LIMIT_REACHED', { limit: row.maxJobs }),
        });
      }
    }
    const total = jobs.some(({ estimateMicros }) => estimateMicros === null)
      ? null
      : jobs.reduce((sum, job) => sum + (job.estimateMicros ?? 0n), 0n);
    if (total !== null && cmd.costCapMicrosUsd !== undefined && total > BigInt(cmd.costCapMicrosUsd)) {
      // The caller said how much this action may cost at most. Never start above it.
      const message = `Цена ${usdText(total)} выше предела этого действия ${usdText(BigInt(cmd.costCapMicrosUsd))}`;
      blockers.push({
        code: 'MODEL_NOT_ELIGIBLE',
        message,
        itemIndex: null,
        error: new AppError('MODEL_NOT_ELIGIBLE', { reasons: [`cost-cap: ${message}`] }),
      });
    }
    if (total !== null && total > 0n) {
      // Paid work needs the limits the owner set (BR-1201). Both start at 0, so nothing paid starts before that.
      for (const { scope, code } of this.budgets.shortOf(current, roomFor(jobs))) {
        blockers.push({
          code,
          message: `${SCOPE_LABEL[scope] ?? scope}: ${code === 'BUDGET_NOT_SET' ? 'владелец ещё не задал' : 'не хватает'}`,
          itemIndex: null,
          error: new AppError(code, { scope }),
        });
      }
    }
    const etaSec = await this.etaWithQueue(tx, jobs);
    return { jobs, items, blockers, warnings, projectId, etaSec };
  }

  private async estimateOf(
    actor: UserActor,
    cmd: GatewayCommand,
    plan: Plan,
    budgets: AiEstimate['budgets'],
  ): Promise<GatewayEstimate> {
    const factor = await this.settings.get('ai.reservation_factor');
    const thresholdMicros = microsOfUsd(await this.settings.get('ai.job_approval_threshold_usd'));
    const unknown = plan.jobs.some(({ estimateMicros }) => estimateMicros === null) || plan.jobs.length === 0;
    const total = unknown ? null : plan.jobs.reduce((sum, job) => sum + (job.estimateMicros ?? 0n), 0n);
    // The owner confirms an exact price himself, so there is nobody left to ask.
    const overThreshold = plan.jobs.some(
      (job) => job.price === null && (job.estimateMicros ?? 0n) > thresholdMicros,
    );
    const blocked = plan.blockers.length > 0;
    const issued = blocked ? null : this.tokens.issue(actor.userId, tokenBody(cmd), pricedUntil(plan.jobs));
    return {
      estimateToken: issued?.token ?? null,
      expiresAt: (issued?.expiresAt ?? this.clock.now()).toISOString(),
      items: plan.items,
      totalMicrosUsd: total === null ? null : Number(total),
      reserveMicrosUsd:
        total === null ? null : Number(plan.jobs.reduce((sum, job) => sum + reservationOf(job, factor), 0n)),
      budgets,
      approval: {
        required: overThreshold || unknown,
        reasons: [
          ...(overThreshold ? (['OVER_JOB_THRESHOLD'] as const) : []),
          ...(unknown ? (['PRICE_UNKNOWN'] as const) : []),
        ],
        thresholdMicrosUsd: Number(thresholdMicros),
      },
      blockers: plan.blockers.map(({ code, message, itemIndex, found }) => ({
        code,
        message,
        itemIndex,
        ...(found ? { found } : {}),
      })),
      warnings: plan.warnings,
      etaSec: plan.etaSec,
    };
  }

  private async budgetImpact(actor: UserActor, plan: Plan): Promise<AiEstimate['budgets']> {
    const paid = hasPaid(plan.jobs);
    const room = roomFor(plan.jobs);
    const all = this.budgets.scopesFor(actor.userId, plan.projectId, paid);
    const rows = await this.prisma.inTransaction((tx) => this.budgets.peek(tx, all));
    // For money only the limits somebody set, and always the two of the owner.
    const scopes = all.filter(
      ({ scope, scopeKey }) => !paid || isPlatformScope(scope) || rows.get(scopeKey)!.limitMicrosUsd > 0n,
    );
    return scopes.map((ref) => {
      const row = rows.get(ref.scopeKey)!;
      const remaining = row.limitMicrosUsd - row.reservedMicrosUsd - row.spentMicrosUsd;
      return {
        scope: ref.scope,
        label: SCOPE_LABEL[ref.scope] ?? ref.scope,
        limitMicrosUsd: Number(row.limitMicrosUsd),
        remainingMicrosUsd: Number(remaining),
        remainingAfterMicrosUsd: Number(remaining - room),
      };
    });
  }

  /** Money is about to leave: who confirmed what, at which price, belongs into the audit log. */
  private recordPaidStart(tx: Tx, action: string, jobId: string, planned: PlannedJob): void {
    const { price, candidate } = planned;
    this.audit.record(tx, {
      action,
      entityType: 'generation_job',
      entityId: jobId,
      after: {
        seller: price!.seller,
        model: candidate.model.key,
        region: price!.region,
        resolution: price!.resolution,
        seconds: price!.seconds,
        priceVersion: price!.priceVersion,
        taxPercent: price!.taxPercent,
        priceMicrosUsd: price!.totalMicrosUsd,
        reservedMicrosUsd: Number(roomOf(planned)),
      },
    });
  }

  /**
   * One confirmation starts one paid action (D-045). A repeat of the same request never comes here: its key answers it.
   * Another request with a used confirmation gets GONE, so the screen asks for a new price and a new yes.
   */
  private async useConfirmation(tx: Tx, actor: UserActor, plan: Plan, token: string): Promise<void> {
    if (!hasPaid(plan.jobs)) return;
    const hash = EstimateTokens.tokenHash(token);
    if (!(await this.operations.useOnce(tx, actor.userId, CONFIRMATIONS, hash))) throw new AppError('GONE');
  }

  /** Seconds until the last take of this action is done: the queue ahead on the same models, then these takes. */
  private async etaWithQueue(tx: Tx, jobs: readonly PlannedJob[]): Promise<number | null> {
    if (jobs.length === 0 || jobs.some(({ etaSec }) => etaSec === null)) return null;
    const modelIds = [...new Set(jobs.map(({ candidate }) => candidate.model.id))];
    const ahead = await tx.generationJob.groupBy({
      by: ['selectedModelId'],
      where: { selectedModelId: { in: modelIds }, status: { in: ['QUEUED', 'SUBMITTING', 'RUNNING'] } },
      _count: { _all: true },
    });
    const perModel = new Map(jobs.map(({ candidate, etaSec }) => [candidate.model.id, etaSec!]));
    const queued = ahead.reduce(
      (sum, row) => sum + row._count._all * (perModel.get(row.selectedModelId ?? '') ?? 0),
      0,
    );
    return queued + jobs.reduce((sum, { etaSec }) => sum + etaSec!, 0);
  }

  /** The project must be the actor's own unless he reaches every project; scenes and shots must belong to it. */
  private async checkTargets(
    tx: Tx,
    actor: UserActor,
    items: readonly AiJobItem[],
    projectId: string | null,
  ) {
    const reachesAll = JOB_STARTERS.some((name) => permissionScope(actor.permissions, name) === 'any');
    if (projectId === null) {
      if (!reachesAll) throw new AppError('FORBIDDEN', { permission: 'studio.generate' });
    } else {
      const project = await tx.productionProject.findUnique({
        where: { id: projectId },
        select: { id: true },
      });
      if (!project || (!reachesAll && !(await this.isMember(actor.userId, projectId))))
        throw notFound('project');
    }
    for (const { target } of items) {
      if (target.sceneId) {
        const scene = await tx.scene.findFirst({
          where: { id: target.sceneId, projectId: projectId ?? undefined },
        });
        if (!scene || (target.episodeId && scene.episodeId !== target.episodeId)) throw notFound('scene');
      }
      if (target.shotId) {
        const shot = await tx.shot.findFirst({
          where: { id: target.shotId, scene: { projectId: projectId ?? undefined } },
          select: { sceneId: true },
        });
        if (!shot || (target.sceneId && shot.sceneId !== target.sceneId)) throw notFound('shot');
      }
      if (target.characterId) {
        const found = await tx.character.count({
          where: { id: target.characterId, projectId: projectId ?? undefined },
        });
        if (found === 0) throw notFound('character');
      }
      if (target.episodeId) {
        const found = await tx.episode.count({
          where: {
            id: target.episodeId,
            ...(projectId ? { series: { productionProject: { id: projectId } } } : {}),
          },
        });
        if (found === 0) throw notFound('episode');
      }
    }
  }

  /** References are READY pictures the actor may reach: of the project, or his own uploads. */
  private async checkReferences(
    tx: Tx,
    actor: UserActor,
    item: AiJobItem,
    projectId: string | null,
  ): Promise<{ first: MediaAsset | null; last: MediaAsset | null; others: MediaAsset[] }> {
    const refs = item.input.references ?? [];
    if (refs.length === 0) return { first: null, last: null, others: [] };
    const reachesAll = JOB_STARTERS.some((name) => permissionScope(actor.permissions, name) === 'any');
    const assets = await tx.mediaAsset.findMany({
      where: {
        id: { in: refs.map(({ assetId }) => assetId) },
        deletedAt: null,
        ...(reachesAll
          ? {}
          : { OR: [{ uploadedById: actor.userId }, ...(projectId ? [{ projectId }] : [])] }),
      },
    });
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    for (const ref of refs) {
      const asset = byId.get(ref.assetId);
      if (!asset) throw notFound('asset');
      if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
      if (asset.kind !== 'IMAGE') {
        throw new AppError('VALIDATION_FAILED', [
          { path: 'body.items.input.references', code: 'custom', message: 'A reference is a picture' },
        ]);
      }
    }
    const firstRef = refs.find(({ kind }) => kind === 'FIRST_FRAME');
    const lastRef = refs.find(({ kind }) => kind === 'LAST_FRAME');
    return {
      first: firstRef ? byId.get(firstRef.assetId)! : null,
      last: lastRef ? byId.get(lastRef.assetId)! : null,
      others: refs
        .filter((ref) => ref !== firstRef && ref.kind !== 'LAST_FRAME')
        .map(({ assetId }) => byId.get(assetId)!),
    };
  }

  private async replay(
    tx: Tx,
    actor: UserActor,
    cmd: GatewayCommand,
    requestKey: string,
  ): Promise<AiRun | null> {
    const existing = await tx.generationJob.findMany({
      where: { idempotencyKey: { startsWith: `${requestKey}:` } },
      include: JOB_INCLUDE,
    });
    if (existing.length === 0) return null;
    const expected = cmd.items.reduce((sum, item) => sum + (item.input.settings?.count ?? 1), 0);
    const sameRequest =
      existing.every((job) => job.requestedById === actor.userId) &&
      existing.length === expected &&
      existing.every((job) => (job.input as unknown as StoredInput).request === requestHash(cmd));
    if (!sameRequest) throw new AppError('IDEMPOTENCY_CONFLICT');
    existing.sort((a, b) => indexOf(a.idempotencyKey) - indexOf(b.idempotencyKey));
    const people = await this.people([actor.userId]);
    const jobs = existing.map((job) => jobSummaryOf(job, people));
    return existing.some((job) => job.status === 'PENDING_APPROVAL')
      ? { outcome: 'PENDING_APPROVAL', jobs, result: null }
      : { outcome: 'STARTED', jobs, result: null };
  }

  private retryCommand(job: GenerationJob, body: RetryBody): GatewayCommand {
    const input = job.input as unknown as StoredInput;
    // Every take gets a seed of our own. A paid model knows none, so the price must not warn about a seed nobody typed.
    const { seed, ...chosen } = input.settings;
    const settings = priceOfInput(input) ? chosen : { ...chosen, seed };
    const item: AiJobItem = {
      taskType: job.taskType,
      target: compact({
        projectId: job.projectId,
        episodeId: job.episodeId,
        sceneId: job.sceneId,
        shotId: job.shotId,
        characterId: job.characterId,
        campaignId: job.campaignId,
      }),
      input: compact({
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
        references: input.references,
        settings: { ...settings, count: 1 },
      }) as AiJobItem['input'],
      ...((body.modelId ?? job.selectedModelId) ? { modelId: (body.modelId ?? job.selectedModelId)! } : {}),
    };
    return {
      items: [item],
      forPublication: job.forPublication,
      action: `ai.retryJob:${job.id}`,
      estimateToken: body.estimateToken,
      costCapMicrosUsd: body.costCapMicrosUsd,
      targetChecked: true,
    };
  }

  private requireRetryable(job: GenerationJob): void {
    if (job.status !== 'FAILED_NEEDS_REVIEW' || !failureIsRetryable(job)) {
      throw new AppError('INVALID_STATE', { currentState: job.status });
    }
    if (job.manualRetryCount >= MAX_MANUAL_RETRIES) {
      throw new AppError('GENERATION_LIMIT_REACHED', { limit: MAX_MANUAL_RETRIES });
    }
  }

  private async lockJob(tx: Tx, jobId: string): Promise<GenerationJob> {
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM generation_jobs WHERE id = ${jobId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw notFound('job');
    return tx.generationJob.findUniqueOrThrow({ where: { id: jobId } });
  }

  private async configurationId(tx: Tx, item: AiJobItem, projectId: string | null): Promise<string | null> {
    const row =
      (projectId
        ? await tx.aiConfiguration.findFirst({
            where: { taskType: item.taskType, scope: 'PROJECT', projectId, isActive: true },
            select: { id: true },
          })
        : null) ??
      (await tx.aiConfiguration.findFirst({
        where: { taskType: item.taskType, scope: 'PLATFORM', isActive: true },
        select: { id: true },
      }));
    return row?.id ?? null;
  }

  private async requireSwitchOn(tx?: Tx): Promise<void> {
    const on = tx
      ? await this.settings.flagInTx(tx, 'ai_generation')
      : await this.settings.flag('ai_generation');
    if (!on) throw new AppError('FEATURE_DISABLED', { feature: 'ai_generation' });
  }
}

// ---- helpers -------------------------------------------------------------------------------------

/** The job input as stored: what was asked, the size it resolved to, and its seed. Never a secret. */
export interface StoredInput {
  prompt?: string;
  negativePrompt?: string;
  text?: string;
  references?: { assetId: string; kind: string }[];
  settings: Record<string, unknown> & { seed: number; count: 1 };
  shape: Shape;
  take: { index: number; of: number; baseSeed: number };
  /** Hash of the whole action, so a repeated key is recognized (BR-1227). */
  request: string;
  /** Set by a manual retry: the number of its first attempt. */
  manualRetryFrom?: number;
  /** The confirmed price of a paid take (D-045). A job without it is free. */
  price?: PriceSnapshot;
}

/** The words of the screen for the scopes that this build enforces. */
export const SCOPE_LABEL: Partial<Record<BudgetScope, string>> = {
  PLATFORM_DAILY: 'Лимит расходов на платные модели за день',
  PLATFORM_MONTHLY: 'Лимит расходов на платные модели за месяц',
  USER_DAILY: 'Мои задания за день',
  PROJECT: 'Бюджет проекта',
};

const hasPaid = (jobs: readonly PlannedJob[]): boolean => jobs.some(({ price }) => price !== null);

/** The room a job needs in the budgets: for a paid take its price and the margin of the seller's meter (`holdOf`). */
const roomOf = (job: PlannedJob): bigint => (job.price ? holdOf(job.price) : (job.estimateMicros ?? 0n));
const roomFor = (jobs: readonly PlannedJob[]): bigint => jobs.reduce((sum, job) => sum + roomOf(job), 0n);

/** What the budgets hold for a job: the room of a paid take, or the estimate with the reserve of BR-1203. */
const reservationOf = (job: PlannedJob, factor: number): bigint =>
  job.price ? roomOf(job) : BigInt(Math.ceil(Number(job.estimateMicros ?? 0n) * factor));

/** The paid prices of an action, for its token. Null when the action costs nothing. */
function pricedUntil(jobs: readonly PlannedJob[]): PricedUntil | null {
  const paid = jobs.filter(({ price }) => price !== null);
  if (paid.length === 0) return null;
  const ends = paid.flatMap(({ priceEnds }) => (priceEnds ? [priceEnds.getTime()] : []));
  return {
    fingerprint: contentHash(paid.map(({ price }) => price)).slice(0, 32),
    validUntil: ends.length > 0 ? new Date(Math.min(...ends)) : null,
  };
}

/** The key of A32 where the owner connects the provider of a model. */
const integrationOf = (modelKey: string): string => {
  const provider = modelKey.split('.')[0] ?? modelKey;
  return provider === 'alibaba' ? 'alibaba-model-studio' : provider;
};

/** What the settings ask of a cloud model, as it was chosen: nothing is rounded or replaced here. */
function cloudAskOf(settings: Record<string, unknown>, region: string | null): CloudVideoAsk {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const number = (value: unknown) => (typeof value === 'number' ? value : null);
  return {
    resolution: text(settings.resolution),
    durationSec: number(settings.durationSec),
    aspectRatio: text(settings.aspectRatio),
    fps: number(settings.fps),
    audio: settings.nativeAudio === true,
    seedAsked: typeof settings.seed === 'number',
    region,
  };
}

const CLOUD_FPS = 24;
const cloudShapeOf = (seller: PaidSeller, ask: CloudVideoAsk): Shape => ({
  ...seller.sizeOf(ask),
  frames: ask.durationSec === null ? null : Math.round(ask.durationSec * CLOUD_FPS),
  fps: CLOUD_FPS,
});

const tokenBody = (cmd: GatewayCommand) => ({
  action: cmd.action,
  forPublication: cmd.forPublication,
  items: cmd.items,
  costCapMicrosUsd: cmd.costCapMicrosUsd ?? null,
});
const requestHash = (cmd: GatewayCommand): string => contentHash(tokenBody(cmd));

const indexOf = (key: string): number => Number(key.slice(key.lastIndexOf(':') + 1));

function storedInput(job: PlannedJob, base: number, request: string): StoredInput {
  const { item, shape, take, takes } = job;
  const settings = { ...(item.input.settings ?? {}), seed: base + take, count: 1 as const };
  return compact({
    prompt: item.input.prompt,
    negativePrompt: item.input.negativePrompt,
    text: item.input.text,
    references: item.input.references,
    settings,
    shape,
    take: { index: take, of: takes, baseSeed: base },
    request,
  }) as StoredInput;
}

/** The given seed, or one derived from the request key, so a repeated request gets the same seeds. */
function baseSeed(item: AiJobItem, requestKey: string, itemIndex: number): number {
  if (item.input.settings?.seed !== undefined) return item.input.settings.seed;
  return parseInt(contentHash(`${requestKey}:${itemIndex}`).slice(0, 8), 16) % 2_000_000_000;
}

function shapeOf(item: AiJobItem, candidate: Candidate): Shape {
  const recipe = recipeOf(candidate);
  const settings = item.input.settings ?? {};
  const size = parseResolution(settings.resolution);
  if (item.taskType === 'VIDEO_GENERATION') {
    const fps = settings.fps ?? recipe.fps ?? 24;
    const frames = settings.durationSec ? framesFor(settings.durationSec, fps) : (recipe.frames ?? 73);
    return {
      width: size?.width ?? recipe.width ?? 704,
      height: size?.height ?? recipe.height ?? 1280,
      frames,
      fps,
    };
  }
  return {
    width: size?.width ?? recipe.width ?? 1088,
    height: size?.height ?? recipe.height ?? 1920,
    frames: null,
    fps: null,
  };
}

const recipeOf = (candidate: Candidate): ModelRecipe =>
  ((candidate.model.capabilities as StoredCapabilities | null)?.recipe ?? {}) as ModelRecipe;

interface TakePrice {
  estimate: bigint | null;
  units: PlannedJob['units'];
  snapshot?: PriceSnapshot;
  billing?: ModelBilling;
  ends?: Date | null;
}

/** Price of one take at a paid seller: seconds x the row of its region and resolution, with tax. Unclear = unknown. */
function sellerPriceOf(candidate: Candidate, ask: CloudVideoAsk): TakePrice {
  const billing = billingOf(candidate.model.capabilities);
  const row = rowFor(candidate.prices, ask.region, ask.resolution);
  if (!billing || !row || !ask.durationSec || !(ask.durationSec > 0)) return { estimate: null, units: [] };
  const snapshot = snapshotOf(row, billing, {
    region: ask.region!,
    resolution: ask.resolution!,
    seconds: ask.durationSec,
  });
  return {
    estimate: BigInt(snapshot.totalMicrosUsd),
    units: [
      { unit: 'PER_OUTPUT_SECOND', quantity: snapshot.seconds, amountMicrosUsd: snapshot.totalMicrosUsd },
    ],
    snapshot,
    billing,
    ends: row.effectiveTo,
  };
}

/** Price of one take from the open price rows. Null when a unit cannot be counted before the job runs. */
function priceOf(candidate: Candidate, shape: Shape): TakePrice {
  if (candidate.prices.length === 0) return { estimate: null, units: [] };
  const units: PlannedJob['units'] = [];
  let total = 0n;
  for (const price of candidate.prices.filter(
    (row) => row.conditionsKey === '' || candidate.prices.length === 1,
  )) {
    const quantity = quantityOf(price.unit, shape);
    if (quantity === null) return { estimate: null, units: [] };
    const amount = BigInt(Math.ceil(Number(price.amountMicrosUsd) * quantity));
    units.push({ unit: price.unit, quantity, amountMicrosUsd: Number(amount) });
    total += amount;
  }
  return units.length === 0 ? { estimate: null, units } : { estimate: total, units };
}

function quantityOf(unit: PriceUnit, shape: Shape): number | null {
  switch (unit) {
    case 'PER_VIDEO':
    case 'PER_IMAGE':
    case 'PER_REQUEST':
      return 1;
    case 'PER_OUTPUT_SECOND':
      return shape.frames && shape.fps ? shape.frames / shape.fps : null;
    default:
      return null;
  }
}

function estimateItem(
  item: AiJobItem,
  candidate: Candidate | null,
  estimate: bigint | null,
  units: PlannedJob['units'],
  count: number | null,
  price: TakePrice | null = null,
): AiEstimate['items'][number] {
  const takes = count ?? item.input.settings?.count ?? 1;
  return {
    taskType: item.taskType,
    label: `${item.taskType === 'VIDEO_GENERATION' ? 'Дублей' : item.taskType === 'IMAGE_GENERATION' ? 'Кадров' : item.taskType}: ${takes}`,
    sceneId: item.target.sceneId ?? null,
    shotId: item.target.shotId ?? null,
    characterId: item.target.characterId ?? null,
    languageCode: item.input.languageCode ?? null,
    modelId: candidate?.model.id ?? null,
    modelKey: candidate?.model.key ?? null,
    priceVersion: candidate?.priceVersion ?? null,
    units: units.map((unit) => ({
      ...unit,
      quantity: unit.quantity * takes,
      amountMicrosUsd: unit.amountMicrosUsd * takes,
    })),
    estimateMicrosUsd: estimate === null ? null : Number(estimate) * takes,
    ...(price?.snapshot && price.billing
      ? { pricing: pricingOf(price.snapshot, price.billing, price.ends ?? null, takes) }
      : {}),
  };
}

function pricingOf(
  price: PriceSnapshot,
  billing: ModelBilling,
  ends: Date | null,
  takes: number,
): AiEstimatePricing {
  const net = Number(amountOf(BigInt(price.perSecondMicrosUsd), price.seconds * 1000)) * takes;
  return {
    seller: price.seller,
    region: price.region,
    resolution: price.resolution,
    seconds: price.seconds,
    perSecondMicrosUsd: price.perSecondMicrosUsd,
    netMicrosUsd: net,
    taxMicrosUsd: price.totalMicrosUsd * takes - net,
    tax: billing.tax,
    validUntil: ends?.toISOString() ?? null,
    note: billing.note,
  };
}

const needsPrompt = (taskType: string): boolean =>
  taskType === 'VIDEO_GENERATION' || taskType === 'IMAGE_GENERATION';
const microsOfUsd = (usd: number): bigint => BigInt(Math.round(usd * 1_000_000));
/** «0,125 $» for a Russian message. */
const usdText = (micros: bigint): string => `${String(Number(micros) / 1_000_000).replace('.', ',')} $`;

function compact<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]: Exclude<T[K], null | undefined> } {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== null && item !== undefined),
  ) as never;
}
