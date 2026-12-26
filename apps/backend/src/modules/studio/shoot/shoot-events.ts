import { Injectable } from '@nestjs/common';
import type { DomainEvents } from '../../../kernel/events/domain-events';
import { OnDomainEvent } from '../../../kernel/events/outbox.service';
import {
  JobHandler,
  PermanentJobError,
  type JobContext,
  type JobHandlerOf,
} from '../../../kernel/jobs/job-handler';
import type { QueuePayloads } from '../../../kernel/jobs/jobs.registry';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { isShoot } from './shoot-plan';
import { ShootRunner } from './shoot-runner.service';

/** `ai.job.finished` → the next step of the run that ordered the take. Cutting a frame is work for a worker, not for here. */
@Injectable()
export class ShootJobEvents {
  constructor(private readonly jobs: JobsService) {}

  @OnDomainEvent('ai.job.finished', { id: 'studio.shoot.next-scene' })
  async onJobFinished({ stageRunId }: DomainEvents['ai.job.finished']): Promise<void> {
    if (stageRunId) await this.jobs.enqueue('studio.stage', { stageRunId }, { singletonKey: stageRunId });
  }
}

/** The steps of production that run by themselves. So far one: an episode shot scene after scene. */
@JobHandler('studio.stage')
@Injectable()
export class StudioStageHandler implements JobHandlerOf<'studio.stage'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: ShootRunner,
  ) {}

  async handle({ stageRunId }: QueuePayloads['studio.stage'], job: JobContext): Promise<void> {
    const run = await this.prisma.productionStageRun.findUnique({ where: { id: stageRunId } });
    // The project was deleted, and its runs with it.
    if (!run) return;
    if (!isShoot(run)) throw new PermanentJobError('UNKNOWN_STAGE', `Nothing runs ${run.stage} yet`);
    await this.runner.advance(run.id, { signal: job.signal, isLast: job.isLastAttempt });
  }
}
