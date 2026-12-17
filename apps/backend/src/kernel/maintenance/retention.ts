import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { JobHandler, type JobHandlerOf } from '../jobs/job-handler';
import { MetricsService } from '../metrics/metrics.service';
import { Registry } from '../registry/registry';

/** Deletes one batch in the given transaction and returns how many rows it deleted. */
export type RetentionTask = (tx: Tx, batch: number) => Promise<number>;

/** What the nightly purge deletes, one task per table (NFR-RET). Register in `onModuleInit`; the key is the table. */
@Injectable()
export class RetentionTasks extends Registry<RetentionTask> implements OnModuleInit {
  constructor() {
    super('RetentionTasks');
  }

  onModuleInit(): void {
    for (const [table, column, age] of PROTECTED) {
      const [name, time] = [Prisma.raw(table), Prisma.raw(column)];
      this.register(table, async (tx, batch) => {
        // The trigger of the table checks the age again (DATABASE section 3.4).
        await tx.$executeRaw`SET LOCAL app.allow_purge = 'on'`;
        return tx.$executeRaw`
          DELETE FROM ${name} WHERE ctid IN (
            SELECT ctid FROM ${name} WHERE ${time} < now() - ${age}::interval LIMIT ${batch})`;
      });
    }
  }
}

/** Tables with an append-only trigger that lets old rows go, and the age in that trigger. */
const PROTECTED = [
  ['audit_logs', 'occurred_at', '7 years'],
  ['webhook_events', 'received_at', '7 years'],
  ['attribution_conversions', 'occurred_at', '7 years'],
  ['analytics_events', 'occurred_at', '13 months'],
  ['advertising_events', 'occurred_at', '13 months'],
  ['attribution_touches', 'occurred_at', '13 months'],
  ['security_events', 'occurred_at', '90 days'],
  ['metric_samples', 'sampled_at', '90 days'],
  ['staff_operations', 'created_at', '30 days'],
] as const;

const BATCH = 5_000;

@Injectable()
@JobHandler('retention.purge')
export class RetentionHandler implements JobHandlerOf<'retention.purge'> {
  private readonly logger = new Logger('Retention');

  constructor(
    private readonly prisma: PrismaService,
    private readonly tasks: RetentionTasks,
    private readonly metrics: MetricsService,
  ) {}

  /** Small transactions, so the purge never blocks the tables. A table that fails does not stop the others. */
  async handle(_data: object, { signal }: { signal: AbortSignal }): Promise<void> {
    const failed: string[] = [];
    for (const table of this.tasks.keys()) {
      try {
        let total = 0;
        let deleted: number;
        do {
          signal.throwIfAborted();
          deleted = await this.prisma.inTransaction((tx) => this.tasks.get(table)!(tx, BATCH), {
            timeoutMs: 60_000,
          });
          total += deleted;
        } while (deleted === BATCH);
        if (total > 0) this.logger.log({ table, rows: total }, 'Old rows were deleted');
      } catch (error) {
        failed.push(table);
        this.logger.error({ err: error, table }, 'The purge of a table failed');
        this.metrics.error(error, { table });
      }
    }
    if (failed.length > 0) throw new Error(`Not purged: ${failed.join(', ')}`);
  }
}
