import { Injectable } from '@nestjs/common';
import { notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import type { EpisodeDirectoryPort, EpisodeMediaFacts } from '../media/media.types';
import { lockEpisode } from './catalog.locks';
import { CatalogService } from './catalog.service';

/** What media needs to know and change about the episode a file belongs to. */
@Injectable()
export class EpisodeDirectory implements EpisodeDirectoryPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  async find(episodeId: string, tx?: Tx): Promise<EpisodeMediaFacts | null> {
    if (tx && !(await lockEpisode(tx, episodeId))) return null;
    const episode = await (tx ?? this.prisma).episode.findFirst({
      where: { id: episodeId, deletedAt: null },
      include: {
        series: { select: { ownerUserId: true, productionProject: { select: { id: true } } } },
      },
    });
    return (
      episode && {
        episodeId,
        seriesId: episode.seriesId,
        projectId: episode.series.productionProject?.id ?? null,
        ownerUserId: episode.series.ownerUserId,
        originalLanguageCode: episode.originalLanguageCode,
        status: episode.status,
        currentVideoAssetId: episode.currentVideoAssetId,
      }
    );
  }

  async setCurrentVideo(
    tx: Tx,
    episodeId: string,
    cut: { videoAssetId: string; contentHash: string; durationMs: number; isSameCut: boolean },
  ): Promise<void> {
    const episode = await this.lock(tx, episodeId);
    const { videoAssetId, contentHash, durationMs, isSameCut } = cut;
    await tx.episode.update({
      where: { id: episodeId },
      data: {
        currentVideoAssetId: videoAssetId,
        durationMs,
        // A marker behind the end of the new cut would never be reached.
        ...(episode.creditsStartMs !== null && episode.creditsStartMs > durationMs
          ? { creditsStartMs: null }
          : {}),
      },
    });
    if (!isSameCut) await this.catalog.contentChanged(tx, { episodeId, kind: 'CUT', cutHash: contentHash });
    this.catalog.forget(tx, episode.seriesId);
  }

  async setPoster(tx: Tx, episodeId: string, assetId: string | null): Promise<void> {
    const { seriesId } = await this.lock(tx, episodeId);
    await tx.episode.update({ where: { id: episodeId }, data: { posterAssetId: assetId } });
    this.catalog.forget(tx, seriesId);
  }

  private async lock(tx: Tx, episodeId: string) {
    const episode = await lockEpisode(tx, episodeId);
    if (!episode) throw notFound('episode');
    return episode;
  }
}
