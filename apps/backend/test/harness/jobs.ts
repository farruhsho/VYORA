import type { PrismaClient } from '@prisma/client';
import type { Clock } from '../../src/kernel/clock/clock';
import type { QueueName } from '../../src/kernel/jobs/jobs.registry';
import type { BossJob, JobsRunner } from '../../src/kernel/jobs/jobs.runner';
import type { JobsService } from '../../src/kernel/jobs/jobs.service';

export interface DrainResult {
  completed: Record<string, number>;
  failed: { queue: QueueName; message: string }[];
}

/**
 * Runs the waiting jobs in the test process, one after the other, with the real queue tables. Jobs that start later run
 * when the clock of the test has reached their time. A failed job is tried again at once until its retries are used up.
 */
export class JobsTestHarness {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobsService,
    private readonly runner: JobsRunner,
    private readonly clock: Clock,
  ) {}

  /** Until nothing is left, also of what the jobs enqueue. `only` restricts it to some queues. */
  async drain(only: readonly QueueName[] = this.runner.handledQueues()): Promise<DrainResult> {
    const result: DrainResult = { completed: {}, failed: [] };
    for (let steps = 0; ; steps++) {
      if (steps > 5_000) throw new Error('The jobs never end');
      const job = await this.next(only);
      if (!job) return result;
      const queue = job.name as QueueName;
      try {
        await this.runner.execute(queue, job);
        await this.jobs.client.complete(queue, job.id);
        result.completed[queue] = (result.completed[queue] ?? 0) + 1;
      } catch (error) {
        result.failed.push({ queue, message: (error as Error).message });
        await this.jobs.client.fail(queue, job.id, error as Error);
      }
    }
  }

  /** Runs a cron task now. */
  async runCron(queue: QueueName): Promise<DrainResult> {
    await this.jobs.enqueue(queue, {} as never);
    return this.drain([queue]);
  }

  /** Waiting jobs of a queue, with the data they were given. */
  async waiting(queue: QueueName): Promise<unknown[]> {
    const rows = await this.prisma.$queryRaw<{ data: { data: unknown } }[]>`
      SELECT data FROM pgboss.job WHERE name = ${queue} AND state IN ('created', 'retry') ORDER BY created_on, id`;
    return rows.map(({ data }) => data.data);
  }

  /** Same rules as the fetch of pg-boss, with the clock of the test. */
  private async next(queues: readonly QueueName[]): Promise<BossJob | null> {
    // The clock stands still while the database moves on, so "now" is the later of the two.
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      UPDATE pgboss.job SET
        state = 'active', started_on = now(),
        retry_count = CASE WHEN started_on IS NOT NULL THEN retry_count + 1 ELSE retry_count END
      WHERE id = (
        SELECT id FROM pgboss.job
         WHERE name = ANY(${[...queues]}::text[])
           AND (state = 'retry' OR (state = 'created' AND start_after <= greatest(now(), ${this.clock.now()}::timestamptz)))
         ORDER BY priority DESC, created_on, id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, name, data, output, retry_count AS "retryCount", retry_limit AS "retryLimit"`;
    return (rows[0] as unknown as BossJob | undefined) ?? null;
  }
}
