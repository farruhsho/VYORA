import { Injectable, Logger } from '@nestjs/common';
import type { MediaAsset } from '@prisma/client';
import { isAppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { StorageService } from '../../../kernel/storage/storage.service';
import { HOUR, addMs } from '../../../kernel/util/time';
import { filesOf } from '../render/hls-package';
import { RenderService } from '../render.service';
import { IntakeService, objectOf, pictureObject } from '../upload/intake.service';
import { UploadsService } from '../upload/uploads.service';
import { readReport } from '../upload/validation';
import { removeAbandonedWork } from '../work-directory';

@Injectable()
@JobHandler('media.scan')
export class ScanJob implements JobHandlerOf<'media.scan'> {
  constructor(private readonly intake: IntakeService) {}

  handle({ assetId }: { assetId: string }, { isLastAttempt, signal }: JobContext): Promise<void> {
    return this.intake.process(assetId, { isLastAttempt, signal });
  }
}

@Injectable()
@JobHandler('media.render')
export class RenderJobRunner implements JobHandlerOf<'media.render'> {
  constructor(private readonly renders: RenderService) {}

  handle({ renderJobId }: { renderJobId: string }, { signal }: JobContext): Promise<void> {
    return this.renders.run(renderJobId, signal);
  }
}

/** Every five minutes: ends abandoned uploads and continues what a dead worker left behind. */
@Injectable()
@JobHandler('media.sweep')
export class SweepJob implements JobHandlerOf<'media.sweep'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly jobs: JobsService,
    private readonly uploads: UploadsService,
    private readonly renders: RenderService,
  ) {}

  async handle(): Promise<void> {
    await this.uploads.expire();
    await this.renders.recover();
    await removeAbandonedWork();
    await this.continueScans();
  }

  /** A check whose worker was killed in its last attempt has no job any more. */
  private async continueScans(): Promise<void> {
    const now = this.clock.now();
    const stuck = await this.prisma.mediaAsset.findMany({
      where: { status: { in: ['UPLOADED', 'VALIDATING'] }, updatedAt: { lt: addMs(now, -HOUR) } },
      select: { id: true },
      take: 100,
    });
    const hour = Math.floor(now.getTime() / HOUR);
    for (const { id } of stuck) {
      await this.jobs.enqueue('media.scan', { assetId: id }, { dedupeKey: `${id}:again:${hour}` });
    }
  }
}

/** Deletes the objects of a removed file, and of every package made from it (ARCHITECTURE section 10.1). */
@Injectable()
@JobHandler('media.purge')
export class PurgeJob implements JobHandlerOf<'media.purge'> {
  private readonly logger = new Logger(PurgeJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async handle({ assetId }: { assetId: string }): Promise<void> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (asset?.status !== 'DELETED') return;
    if (asset.multipartUploadId) {
      await this.storage.abortMultipart(objectOf(asset), asset.multipartUploadId);
    }
    for (const playlist of await this.packagesOf(asset)) await this.deletePackage(playlist);
    for (const { width } of readReport(asset.validationReport).facts.pictures ?? []) {
      await this.storage.delete(pictureObject('public', asset.id, width));
      await this.storage.delete(pictureObject('private', asset.id, width));
    }
    await this.storage.delete(objectOf(asset));
    this.logger.log({ assetId }, 'The objects of a file were deleted');
  }

  private async packagesOf({ id }: MediaAsset): Promise<string[]> {
    const [renditions, audio, subtitles] = await Promise.all([
      this.prisma.videoRendition.findMany({
        where: { videoAsset: { sourceAssetId: id } },
        select: { playlistPath: true },
      }),
      this.prisma.audioTrack.findMany({ where: { sourceAssetId: id }, select: { playlistPath: true } }),
      this.prisma.subtitleTrack.findMany({ where: { assetId: id }, select: { playlistPath: true } }),
    ]);
    return [...renditions, ...audio, ...subtitles]
      .map(({ playlistPath }) => playlistPath)
      .filter((playlistPath) => playlistPath !== null);
  }

  /** The playlist names the files, so it goes last: an interrupted run finds the rest again. */
  private async deletePackage(playlistPath: string): Promise<void> {
    const playlist = { bucket: 'media' as const, key: playlistPath };
    const folder = playlistPath.slice(0, playlistPath.lastIndexOf('/') + 1);
    let content: string;
    try {
      const { body } = await this.storage.get(playlist);
      content = Buffer.concat((await body.toArray()) as Buffer[]).toString('utf8');
    } catch (error) {
      if (isAppError(error, 'NOT_FOUND')) return;
      throw error;
    }
    for (const name of filesOf(content))
      await this.storage.delete({ bucket: 'media', key: `${folder}${name}` });
    await this.storage.delete(playlist);
  }
}
