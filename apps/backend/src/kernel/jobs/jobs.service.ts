import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import PgBoss from 'pg-boss';
import { AppConfig } from '../../config/app-config.service';
import type { Tx } from '../../prisma/prisma.service';
import { ContextService } from '../context/request-context';
import { CryptoService } from '../crypto/crypto.service';
import { MetricsService } from '../metrics/metrics.service';
import { BOSS_SCHEMA, bossConnectionString, ensureQueues } from './boss';
import { QUEUES, QUEUE_NAMES, type JobEnvelope, type QueueName, type QueuePayloads } from './jobs.registry';

export interface EnqueueOptions {
  /** With `tx` the job exists only if the transaction commits. */
  tx?: Tx;
  /** Becomes a deterministic job id, so the same logical job is inserted once. */
  dedupeKey?: string;
  /** 0 = most urgent, 9 = least. Default: the priority of the queue. */
  priority?: number;
  startAfter?: Date;
  /** For queues with a keyed policy: one waiting (`short`) or one running (`singleton`) job per key. */
  singletonKey?: string;
}

/** Lets pg-boss run its insert inside a Prisma transaction. This is what makes the queue an outbox. */
const bossDb = (tx: Tx): PgBoss.Db => ({
  executeSql: async (text: string, values: unknown[]) => ({
    rows: (await tx.$queryRawUnsafe(text, ...values)) as unknown[],
  }),
});

@Injectable()
export class JobsService implements OnModuleInit {
  private readonly logger = new Logger('Jobs');
  private boss: PgBoss | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly metrics: MetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    const databaseUrl = this.config.get('DATABASE_URL');
    const { role } = this.config;
    // A developer should not have to know about a deploy step. Production installs queues before the processes start.
    if (this.config.processRole === 'all' && !this.config.isTest) await ensureQueues(databaseUrl);

    const boss = new PgBoss({
      connectionString: bossConnectionString(databaseUrl),
      schema: BOSS_SCHEMA,
      max: this.config.jobsPoolSize,
      application_name: `jobs-${this.config.processRole}`,
      supervise: role.supervisesJobs && !this.config.isTest,
      schedule: role.runsCron && !this.config.isTest,
      migrate: false,
    });
    boss.on('error', (error) => this.logger.error({ err: error }, 'pg-boss reported an error'));
    try {
      await boss.start();
    } catch (error) {
      throw new Error('The job queues are not installed. Run "npm run jobs:ensure" after the migrations', {
        cause: error,
      });
    }
    const installed = new Set((await boss.getQueues()).map((queue) => queue.name));
    const missing = QUEUE_NAMES.filter((name) => !installed.has(name));
    if (missing.length > 0) {
      await boss.stop({ graceful: false });
      throw new Error(`Queues are missing: ${missing.join(', ')}. Run "npm run jobs:ensure"`);
    }
    this.boss = boss;
  }

  /** For the worker, the cron schedule, the test harness and the readiness check. */
  get client(): PgBoss {
    if (!this.boss) throw new Error('The job client has not started');
    return this.boss;
  }

  /** Returns false for a duplicate. */
  async enqueue<Q extends QueueName>(
    queue: Q,
    data: QueuePayloads[Q],
    opts: EnqueueOptions = {},
  ): Promise<boolean> {
    const spec = QUEUES[queue];
    if (opts.singletonKey !== undefined && spec.policy === 'standard') {
      throw new Error(`${queue} has no keyed policy: use dedupeKey`);
    }
    const priority = opts.priority ?? spec.priority;
    if (!Number.isInteger(priority) || priority < 0 || priority > 9) throw new Error('A priority is 0 to 9');
    const id =
      opts.dedupeKey === undefined
        ? this.crypto.newId()
        : this.crypto.derivedId(`job:${queue}:${opts.dedupeKey}`);
    const envelope: JobEnvelope<QueuePayloads[Q]> = {
      v: 1,
      queue,
      jobId: id,
      requestId: this.context.peek()?.requestId ?? null,
      data,
    };
    const result = await this.client.send(queue, envelope, {
      id,
      // pg-boss takes the highest number first.
      priority: 9 - priority,
      ...(opts.startAfter ? { startAfter: opts.startAfter } : {}),
      ...(opts.singletonKey === undefined ? {} : { singletonKey: opts.singletonKey }),
      ...(opts.tx ? { db: bossDb(opts.tx) } : {}),
    });
    if (result !== null) return true;
    if (opts.dedupeKey !== undefined || spec.policy !== 'standard') return false;
    throw new Error(`Queue ${queue} refused a job`);
  }

  /** pg-boss has a bulk insert, but it does not work through Prisma, so this loops. */
  async enqueueMany<Q extends QueueName>(
    queue: Q,
    items: readonly { data: QueuePayloads[Q]; opts?: Omit<EnqueueOptions, 'tx'> }[],
    tx?: Tx,
  ): Promise<void> {
    for (const { data, opts } of items) await this.enqueue(queue, data, { ...opts, ...(tx ? { tx } : {}) });
  }

  /** Moves a failed job to the dead letter queue at once, without its remaining retries. */
  async deadLetter(
    envelope: JobEnvelope,
    error: { code: string; message: string; attempts: number },
  ): Promise<void> {
    await this.client.send('system.dead-letter', { ...envelope, error }, { priority: 8 });
  }

  /** Waits for running handlers, then closes the connections. */
  async stop(timeoutMs = 25_000): Promise<void> {
    const boss = this.boss;
    if (!boss) return;
    this.boss = null;
    try {
      await boss.stop({ graceful: true, wait: true, timeout: timeoutMs });
    } catch (error) {
      this.logger.error({ err: error }, 'The job client did not stop cleanly');
      this.metrics.error(error);
    }
  }
}
