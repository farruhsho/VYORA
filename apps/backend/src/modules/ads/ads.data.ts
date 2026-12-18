import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';

/**
 * Rewarded unlocks and ad sessions as personal data (BR-1430, BR-1432). The rows stay as evidence of the daily counter,
 * which the database protects; erasing removes the device and the country where the row allows it.
 */
@Injectable()
export class AdsData implements UserDataContributor, OnModuleInit {
  readonly key = 'ads';

  constructor(
    private readonly prisma: PrismaService,
    private readonly exports: UserDataContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const unlocks = await this.prisma.rewardedUnlock.findMany({
      where: { userId },
      select: {
        scope: true,
        seriesId: true,
        episodeId: true,
        requestedEpisodeId: true,
        status: true,
        failureCode: true,
        platform: true,
        network: true,
        countryCode: true,
        createdAt: true,
        unlockedAt: true,
        accessExpiresAt: true,
        reversedAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    yield jsonFile('ads/rewarded-unlocks.json', unlocks);
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    await tx.rewardedUnlock.updateMany({ where: { userId }, data: { deviceId: null } });
    await tx.adSession.updateMany({ where: { userId }, data: { deviceId: null, countryCode: null } });
  }
}
