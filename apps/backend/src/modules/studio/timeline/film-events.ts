import { Injectable } from '@nestjs/common';
import type { DomainEvents } from '../../../kernel/events/domain-events';
import { OnDomainEvent } from '../../../kernel/events/outbox.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { FilmsService, isVideoTask } from './films.service';

/**
 * `ai.job.finished` → the first film of an episode, once its last take is there. A job that failed counts too: it may have
 * been the last one that the film waited for. Joining costs nothing and starts no job of a model. Delivery is at least
 * once; an episode that has a film gets no second one this way.
 */
@Injectable()
export class FilmJobEvents {
  constructor(
    private readonly prisma: PrismaService,
    private readonly films: FilmsService,
  ) {}

  @OnDomainEvent('ai.job.finished', { id: 'studio.films.first-film' })
  async onJobFinished({ generationJobId }: DomainEvents['ai.job.finished']): Promise<void> {
    const job = await this.prisma.generationJob.findUnique({
      where: { id: generationJobId },
      select: { taskType: true, shot: { select: { scene: { select: { episodeId: true } } } } },
    });
    if (job?.shot && isVideoTask(job.taskType)) await this.films.startFirst(job.shot.scene.episodeId);
  }
}
