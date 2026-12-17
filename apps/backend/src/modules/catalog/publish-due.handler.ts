import { Injectable } from '@nestjs/common';
import { Clock } from '../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { MetricsService } from '../../kernel/metrics/metrics.service';
import { PrismaService } from '../../prisma/prisma.service';
import { lockEpisode } from './catalog.locks';
import { CatalogService } from './catalog.service';

const BATCH = 100;

/** Releases scheduled episodes at their moment, or says why one cannot go live (BR-1009). */
@Injectable()
@JobHandler('catalog.publish-due')
export class PublishDueHandler implements JobHandlerOf<'catalog.publish-due'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
    private readonly catalog: CatalogService,
  ) {}

  async handle(_data: object, { signal, logger }: JobContext): Promise<void> {
    const due = await this.prisma.episode.findMany({
      where: { status: 'SCHEDULED', publishAt: { lte: this.clock.now() }, deletedAt: null },
      select: { id: true },
      orderBy: [{ publishAt: 'asc' }, { id: 'asc' }],
      take: BATCH,
    });
    const failures: unknown[] = [];
    for (const { id } of due) {
      if (signal.aborted) break;
      try {
        await this.release(id);
      } catch (error) {
        // One broken episode must not hold back the others. The retry of the job tries it again.
        logger.error({ err: error, episodeId: id }, 'A scheduled episode could not be released');
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  private async release(episodeId: string): Promise<void> {
    const failed = await this.prisma.inTransaction(async (tx) => {
      const episode = await lockEpisode(tx, episodeId);
      // Another run, or a person who moved or cancelled it, was faster.
      if (episode?.status !== 'SCHEDULED' || !episode.publishAt || episode.publishAt > this.clock.now())
        return false;
      const blockers = await this.catalog.publicationBlockers(tx, episodeId);
      if (blockers.length === 0) {
        await this.catalog.transitionEpisode(tx, episodeId, 'PUBLISHED');
        return false;
      }
      await this.catalog.transitionEpisode(tx, episodeId, 'SCHEDULE_FAILED', {
        reason: blockers.map(({ message }) => message).join(' '),
        reasons: [...new Set(blockers.map(({ code }) => code))],
      });
      return true;
    });
    if (failed) this.metrics.alert('catalog.schedule-failed', { episodeId });
  }
}
