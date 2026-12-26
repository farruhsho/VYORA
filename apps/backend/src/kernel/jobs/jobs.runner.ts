import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type PgBoss from 'pg-boss';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { ContextService, systemContext } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';
import { MetricsService } from '../metrics/metrics.service';
import { syncSchedules } from './boss';
import { JOB_HANDLER_METADATA, PermanentJobError, type JobHandlerOf } from './job-handler';
import {
  DEAD_LETTER_QUEUE,
  QUEUES,
  type DeadLetterPayload,
  type JobEnvelope,
  type QueueName,
} from './jobs.registry';
import { JobsService } from './jobs.service';

type AnyHandler = JobHandlerOf<QueueName>;
export type BossJob = PgBoss.JobWithMetadata<JobEnvelope>;

/** Finds the handlers and runs jobs in the context of their queue. */
@Injectable()
export class JobsRunner implements OnApplicationBootstrap {
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<QueueName, AnyHandler>();
  private readonly running = new Set<AbortController>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly config: AppConfig,
    private readonly jobs: JobsService,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly metrics: MetricsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.collect();
    // Tests run jobs themselves (JobsTestHarness.drain), so that nothing happens between two assertions.
    if (this.config.isTest) return;
    const { consumes, runsCron } = this.config.role;
    if (runsCron) await syncSchedules(this.jobs.client);
    const waiting: QueueName[] = [];
    for (const name of Object.keys(QUEUES) as QueueName[]) {
      const spec = QUEUES[name];
      if (!consumes.includes(spec.role)) continue;
      if (!this.handlers.has(name)) {
        waiting.push(name);
        continue;
      }
      for (let i = 0; i < spec.concurrency; i++) {
        await this.jobs.client.work<JobEnvelope>(
          name,
          { batchSize: 1, includeMetadata: true, pollingIntervalSeconds: spec.pollSeconds },
          async ([job]) => {
            if (job) await this.execute(name, job as BossJob);
          },
        );
      }
    }
    if (waiting.length > 0)
      this.logger.warn({ queues: waiting }, 'These queues have no handler yet; their jobs wait');
  }

  handledQueues(): QueueName[] {
    return [...this.handlers.keys()];
  }

  /** The last step of a shutdown: a job that did not end in time stops, with every program it has started. */
  abortRunning(): void {
    for (const controller of this.running) controller.abort(new Error('The process ends'));
  }

  /** Runs one job. Rejects when the queue should try again. */
  async execute(name: QueueName, job: BossJob): Promise<void> {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`Queue ${name} has no handler`);
    const spec = QUEUES[name];
    const envelope: JobEnvelope = job.data ?? { v: 1, queue: name, jobId: null, requestId: null, data: {} };
    const jobId = envelope.jobId ?? job.id;
    const attempt = job.retryCount + 1;
    const requestId = envelope.requestId ?? this.crypto.newId();
    const logger = new Logger(name);
    const startedAt = process.hrtime.bigint();
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('The job ran too long')),
      spec.timeoutSeconds * 950,
    );
    timer.unref();
    this.running.add(controller);
    try {
      const data = name === DEAD_LETTER_QUEUE ? deadLetterPayload(job, envelope) : envelope.data;
      await this.context.run(systemContext(name, requestId), () =>
        handler.handle(data as never, {
          jobId,
          attempt,
          isLastAttempt: job.retryCount >= job.retryLimit,
          signal: controller.signal,
          logger,
        }),
      );
      this.metrics.count('jobs.completed', { queue: name });
    } catch (error) {
      this.metrics.count('jobs.failed', { queue: name });
      logger.error({ err: error, jobId, attempt, requestId }, 'A job failed');
      const failure = describe(error);
      if (error instanceof PermanentJobError && name !== DEAD_LETTER_QUEUE) {
        await this.jobs.deadLetter({ ...envelope, jobId }, { ...failure, attempts: attempt });
        return;
      }
      // pg-boss stores the error with the job. Only code and message: an error object may carry the data of a person.
      throw Object.assign(new Error(failure.message), { code: failure.code });
    } finally {
      clearTimeout(timer);
      this.running.delete(controller);
      this.metrics.observe('jobs.duration_ms', Number(process.hrtime.bigint() - startedAt) / 1e6, {
        queue: name,
      });
    }
  }

  private collect(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const { metatype, instance } = wrapper;
      if (typeof metatype !== 'function' || !instance) continue;
      const queue = Reflect.getMetadata(JOB_HANDLER_METADATA, metatype) as QueueName | undefined;
      if (queue === undefined) continue;
      if (!(queue in QUEUES)) throw new Error(`${metatype.name}: ${queue} is not a queue`);
      if (this.handlers.has(queue)) throw new Error(`Queue ${queue} has two handlers`);
      if (typeof (instance as AnyHandler).handle !== 'function')
        throw new Error(`${metatype.name} has no handle()`);
      this.handlers.set(queue, instance as AnyHandler);
    }
  }
}

function describe(error: unknown): { code: string; message: string } {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
  if (error instanceof AppError || error instanceof PermanentJobError) return { code: error.code, message };
  return { code: error instanceof Error ? error.name.slice(0, 64) : 'ERROR', message };
}

function deadLetterPayload(job: BossJob, envelope: JobEnvelope): DeadLetterPayload {
  const output = (job.output ?? {}) as { code?: unknown; message?: unknown };
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const spec = (QUEUES as Record<string, (typeof QUEUES)[QueueName] | undefined>)[envelope.queue];
  return {
    queue: envelope.queue,
    jobId: envelope.jobId ?? job.id,
    data: envelope.data,
    attempts: envelope.error?.attempts ?? (spec ? spec.retries + 1 : 1),
    errorCode: envelope.error?.code ?? text(output.code),
    errorMessage: envelope.error?.message ?? text(output.message),
  };
}
