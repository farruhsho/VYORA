import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { GuestMergeContributors } from '../auth/auth.types';
import { CatalogReadService } from '../catalog/catalog-read.service';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';

/** Saved and liked titles as personal data: they follow a guest into the account, into the export and into the bin. */
@Injectable()
export class EngagementData implements UserDataContributor, OnModuleInit {
  readonly key = 'engagement';

  constructor(
    private readonly prisma: PrismaService,
    private readonly titles: CatalogReadService,
    private readonly exports: UserDataContributors,
    private readonly merges: GuestMergeContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
    // The keys are the names the person reads in the question "Keep what you did as a guest?".
    this.merges.register('favorites', {
      key: 'favorites',
      preview: (guestSessionId) => this.prisma.favorite.count({ where: { guestSessionId } }),
      merge: mergeFavorites,
    });
    this.merges.register('likes', {
      key: 'likes',
      preview: (guestSessionId) => this.prisma.like.count({ where: { guestSessionId } }),
      merge: mergeLikes,
    });
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [favorites, likes, follows] = await Promise.all([
      this.prisma.favorite.findMany({
        where: { userId },
        select: { seriesId: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.like.findMany({
        where: { userId },
        select: { seriesId: true, episodeId: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.follow.findMany({
        where: { userId },
        select: { seriesId: true, notifyNewEpisodes: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const ids = new Set([...favorites, ...likes, ...follows].map(({ seriesId }) => seriesId));
    const series = await this.titles.seriesByIds([...ids], 'en-US');
    // Null for a title that is offline now.
    const named = <T extends { seriesId: string }>(rows: readonly T[]) =>
      rows.map((row) => ({ title: series.get(row.seriesId)?.title ?? null, ...row }));
    yield jsonFile('engagement/favorites.json', named(favorites));
    yield jsonFile('engagement/likes.json', named(likes));
    yield jsonFile('engagement/follows.json', named(follows));
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    await tx.favorite.deleteMany({ where: { userId } });
    await tx.like.deleteMany({ where: { userId } });
    await tx.follow.deleteMany({ where: { userId } });
  }
}

/** Union (BR-752): what the account already has stays as it is, the rest keeps its date. */
async function mergeFavorites(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
  const rows = await tx.favorite.findMany({ where: { guestSessionId } });
  await tx.favorite.deleteMany({ where: { guestSessionId } });
  await tx.favorite.createMany({
    data: rows.map((row) => ({ ...row, guestSessionId: null, userId })),
    skipDuplicates: true,
  });
}

async function mergeLikes(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
  const rows = await tx.like.findMany({ where: { guestSessionId } });
  await tx.like.deleteMany({ where: { guestSessionId } });
  await tx.like.createMany({
    data: rows.map((row) => ({ ...row, guestSessionId: null, userId })),
    skipDuplicates: true,
  });
}
