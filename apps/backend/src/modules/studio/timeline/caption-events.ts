import { Injectable } from '@nestjs/common';
import type { DomainEvents } from '../../../kernel/events/domain-events';
import { OnDomainEvent } from '../../../kernel/events/outbox.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { CaptionsService } from './captions.service';

/**
 * The subtitles that were saved before this film became the video of the episode: `render.finished` of its package, or
 * `video.returned` when it was the video before. Delivery is at least once; the same file never makes a second track.
 */
@Injectable()
export class CaptionVideoEvents {
  constructor(
    private readonly prisma: PrismaService,
    private readonly captions: CaptionsService,
  ) {}

  @OnDomainEvent('render.finished', { id: 'studio.captions.follow-video' })
  async onRenderFinished({ renderJobId, status }: DomainEvents['render.finished']): Promise<void> {
    if (status !== 'SUCCEEDED') return;
    const job = await this.prisma.renderJob.findUnique({
      where: { id: renderJobId },
      select: { kind: true, videoAssetId: true },
    });
    if (job?.kind === 'HLS_VIDEO_PACKAGE' && job.videoAssetId)
      await this.captions.followVideo(job.videoAssetId);
  }

  @OnDomainEvent('video.returned', { id: 'studio.captions.follow-returned-video' })
  async onVideoReturned({ videoAssetId }: DomainEvents['video.returned']): Promise<void> {
    await this.captions.followVideo(videoAssetId);
  }
}
