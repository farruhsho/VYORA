import { Injectable } from '@nestjs/common';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { AiBudgetsService } from '../ai-budgets.service';
import { FINAL_STATUSES } from '../ai.views';

/** An attempt without a status check for this long has lost its poll job. */
const STALE_MS = 10 * 60_000;

/**
 * `ai.sweep` (every 5 minutes, spec 9.5): attempts that nobody checked for 10 minutes go to `ai.reconcile` (never to a
 * resend), and reservations of jobs that ended are released.
 */
@Injectable()
@JobHandler('ai.sweep')
export class AiSweepHandler implements JobHandlerOf<'ai.sweep'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly jobs: JobsService,
    private readonly budgets: AiBudgetsService,
  ) {}

  async handle(_: QueuePayloads['ai.sweep'], context: JobContext): Promise<void> {
    const before = new Date(this.clock.now().getTime() - STALE_MS);
    const stale = await this.prisma.generationAttempt.findMany({
      where: {
        status: { in: ['SUBMITTING', 'SUBMITTED', 'RUNNING', 'UNKNOWN'] },
        OR: [{ lastStatusCheckAt: { lt: before } }, { lastStatusCheckAt: null, createdAt: { lt: before } }],
        job: { status: { notIn: [...FINAL_STATUSES] } },
      },
      select: { id: true },
      take: 200,
    });
    for (const { id } of stale) {
      await this.jobs.enqueue('ai.reconcile', { attemptId: id }, { singletonKey: id });
    }
    const leftovers = await this.prisma.aiBudgetReservation.findMany({
      where: { status: 'RESERVED', job: { status: { in: [...FINAL_STATUSES] } } },
      select: { jobId: true },
      distinct: ['jobId'],
      take: 500,
    });
    for (const { jobId } of leftovers) {
      await this.prisma.inTransaction((tx) => this.budgets.release(tx, jobId));
    }
    if (stale.length + leftovers.length > 0) {
      context.logger.log({ reconcile: stale.length, released: leftovers.length }, 'AI sweep');
    }
  }
}
