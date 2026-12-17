import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MetricsService } from '../metrics/metrics.service';
import { JobHandler, type JobHandlerOf } from './job-handler';
import type { DeadLetterPayload } from './jobs.registry';

/** Ids in a payload that name the row a job was about, in the order of usefulness. */
const ENTITY_IDS: readonly (readonly [field: string, entityType: string])[] = [
  ['webhookEventId', 'webhook_event'],
  ['emailId', 'email_outbox'],
  ['requestId', 'data_request'],
  ['checkoutSessionId', 'checkout_session'],
  ['subscriptionId', 'subscription'],
  ['adSessionId', 'ad_session'],
  ['generationJobId', 'generation_job'],
  ['renderJobId', 'render_job'],
  ['stageRunId', 'stage_run'],
  ['localizationJobId', 'localization_job'],
  ['assetId', 'media_asset'],
  ['episodeId', 'episode'],
  ['seriesId', 'series'],
];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Keeps a job that used up its retries. A person replays or discards it; nothing is repeated automatically. */
@Injectable()
@JobHandler('system.dead-letter')
export class DeadLetterHandler implements JobHandlerOf<'system.dead-letter'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
  ) {}

  async handle(job: DeadLetterPayload): Promise<void> {
    const data = (job.data ?? {}) as Record<string, unknown>;
    const entity = ENTITY_IDS.find(([field]) => typeof data[field] === 'string' && UUID.test(data[field]));
    const created = await this.prisma.deadLetterJob.createMany({
      data: [
        {
          queue: job.queue,
          bossJobId: job.jobId,
          payload: data as Prisma.InputJsonObject,
          entityType: entity?.[1] ?? null,
          entityId: entity ? (data[entity[0]] as string) : null,
          attempts: Math.max(1, job.attempts),
          errorCode: job.errorCode?.slice(0, 64) ?? null,
          errorMessage: job.errorMessage?.slice(0, 2000) ?? null,
        },
      ],
      skipDuplicates: true,
    });
    if (created.count === 0) return;
    this.metrics.count('jobs.dead_lettered', { queue: job.queue });
    this.metrics.alert('jobs.dead-letter', { queue: job.queue, jobId: job.jobId, code: job.errorCode });
  }
}
