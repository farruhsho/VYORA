import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import type { RewardedUnlockCover, RewardedUnlockListPort } from '../wallet/wallet.types';

/**
 * The port REWARDED_UNLOCK_LIST of `wallet`: episodes that live rewarded unlocks open now. A film has one episode, which
 * is the requested one; a season opens every episode of the season of the requested one, as the resolver does. Bundles
 * need the titles of the catalogue and are left out until it offers them; no bundle unlock can start yet either.
 */
@Injectable()
export class RewardedUnlockList implements RewardedUnlockListPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  async liveCovers(userId: string, at: Date): Promise<RewardedUnlockCover[]> {
    const rows = await this.prisma.rewardedUnlock.findMany({
      where: {
        userId,
        status: 'UNLOCKED',
        scope: { in: ['EPISODE', 'FILM', 'SEASON'] },
        OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: at } }],
      },
      select: { scope: true, requestedEpisodeId: true, seriesId: true, unlockedAt: true, accessExpiresAt: true },
      orderBy: { unlockedAt: 'desc' },
    });
    const seasonsOf = await this.seasonEpisodes(rows.filter((row) => row.scope === 'SEASON'));
    return rows.flatMap((row) => {
      if (!row.requestedEpisodeId || !row.seriesId || !row.unlockedAt) return [];
      const cover = { seriesId: row.seriesId, unlockedAt: row.unlockedAt, accessUntil: row.accessExpiresAt };
      const episodeIds =
        row.scope === 'SEASON' ? (seasonsOf.get(row.requestedEpisodeId) ?? []) : [row.requestedEpisodeId];
      return episodeIds.map((episodeId) => ({ ...cover, episodeId }));
    });
  }

  /**
   * Per requested episode, the episodes of its season. The catalogue keeps one season per number in a series, so the
   * number of the requested episode names the season that the unlock holds.
   */
  private async seasonEpisodes(
    rows: readonly { requestedEpisodeId: string | null; seriesId: string | null }[],
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    for (const seriesId of new Set(rows.flatMap((row) => (row.seriesId ? [row.seriesId] : [])))) {
      const episodes = [...(await this.catalog.details(this.prisma, { seriesId })).entries()].filter(
        ([, details]) => details.kind === 'EPISODE',
      );
      for (const row of rows) {
        if (row.seriesId !== seriesId || !row.requestedEpisodeId) continue;
        const season = episodes.find(([id]) => id === row.requestedEpisodeId)?.[1].seasonNumber;
        if (season === undefined) continue;
        result.set(
          row.requestedEpisodeId,
          episodes.filter(([, details]) => details.seasonNumber === season).map(([id]) => id),
        );
      }
    }
    return result;
  }
}
