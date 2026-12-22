import { Injectable } from '@nestjs/common';
import type { GenerationJob } from '@prisma/client';
import { Clock } from '../../../kernel/clock/clock';
import type { DomainEvents } from '../../../kernel/events/domain-events';
import { OnDomainEvent } from '../../../kernel/events/outbox.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { lockScene, lockShot } from './shot-access';
import { UNFINISHED, statusAfterJob } from './shot-rules';

/**
 * `ai.job.finished` → the status of the shot (spec 9.7): GENERATED once its takes are in, SELECTED when one is chosen,
 * FAILED when nothing came out of a failed job. Delivery is at least once; the status is computed from the rows, so a
 * repeated event changes nothing. A stale scene whose shots were all shot again is no longer stale.
 */
@Injectable()
export class ShotsJobEvents {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  @OnDomainEvent('ai.job.finished', { id: 'studio.shots.job-finished' })
  async onJobFinished({ generationJobId }: DomainEvents['ai.job.finished']): Promise<void> {
    const job = await this.prisma.generationJob.findUnique({
      where: { id: generationJobId },
      select: { shotId: true, sceneId: true, status: true },
    });
    if (!job?.shotId) return;
    const shotId = job.shotId;
    await this.prisma.inTransaction(async (tx) => {
      const owner = await tx.shot.findUnique({ where: { id: shotId }, select: { sceneId: true } });
      if (!owner) return;
      const scene = await lockScene(tx, owner.sceneId);
      const shot = await lockShot(tx, shotId);
      const [unfinishedJobs, videoTakes] = await Promise.all([
        tx.generationJob.count({ where: { shotId, status: { in: [...UNFINISHED] } } }),
        tx.generationResult.count({
          where: { kind: 'VIDEO', safetyStatus: { not: 'BLOCKED' }, job: { shotId, status: 'SUCCEEDED' } },
        }),
      ]);
      const status = statusAfterJob({
        current: shot.status,
        hasPrompt: Boolean(shot.prompt),
        selectedResultId: shot.selectedResultId,
        unfinishedJobs,
        videoTakes,
        finished: job.status as GenerationJob['status'],
      });
      if (status === shot.status) return;
      const now = this.clock.now();
      await tx.shot.update({ where: { id: shotId }, data: { status, updatedAt: now } });
      if (scene.status === 'STALE') {
        const stillStale = await tx.shot.count({ where: { sceneId: scene.id, status: 'STALE' } });
        if (stillStale === 0)
          await tx.scene.update({ where: { id: scene.id }, data: { status: 'GENERATED', updatedAt: now } });
      }
    });
  }
}
