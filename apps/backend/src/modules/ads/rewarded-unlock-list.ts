import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { RewardedUnlockCover, RewardedUnlockListPort } from '../wallet/wallet.types';

/**
 * The port REWARDED_UNLOCK_LIST of `wallet`: episodes that live rewarded unlocks open now. A film has one episode, which
 * is the requested one. Seasons and bundles need the episodes of the catalogue and are left out until it offers them.
 */
@Injectable()
export class RewardedUnlockList implements RewardedUnlockListPort {
  constructor(private readonly prisma: PrismaService) {}

  async liveCovers(userId: string, at: Date): Promise<RewardedUnlockCover[]> {
    const rows = await this.prisma.rewardedUnlock.findMany({
      where: {
        userId,
        status: 'UNLOCKED',
        scope: { in: ['EPISODE', 'FILM'] },
        OR: [{ accessExpiresAt: null }, { accessExpiresAt: { gt: at } }],
      },
      select: { requestedEpisodeId: true, seriesId: true, unlockedAt: true, accessExpiresAt: true },
      orderBy: { unlockedAt: 'desc' },
    });
    return rows.flatMap((row) =>
      row.requestedEpisodeId && row.seriesId && row.unlockedAt
        ? [
            {
              episodeId: row.requestedEpisodeId,
              seriesId: row.seriesId,
              unlockedAt: row.unlockedAt,
              accessUntil: row.accessExpiresAt,
            },
          ]
        : [],
    );
  }
}
