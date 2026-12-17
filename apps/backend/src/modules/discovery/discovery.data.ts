import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { GuestMergeContributors } from '../auth/auth.types';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';
import { FeedFeedbackService } from './feed/feed-feedback.service';

/** Hidden titles and the taste profile as personal data (BR-1430, BR-1432). */
@Injectable()
export class DiscoveryData implements UserDataContributor, OnModuleInit {
  readonly key = 'discovery';

  constructor(
    private readonly prisma: PrismaService,
    private readonly feedback: FeedFeedbackService,
    private readonly exports: UserDataContributors,
    private readonly merges: GuestMergeContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
    this.merges.register(this.key, {
      key: this.key,
      // Moves with the rest, but is no reason to ask somebody about a merge (BR-750).
      preview: () => Promise.resolve(0),
      merge: (tx, guestSessionId, userId) => this.feedback.merge(tx, guestSessionId, userId),
    });
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [feedback, taste] = await Promise.all([
      this.prisma.feedFeedback.findMany({
        where: { userId },
        select: { seriesId: true, kind: true, createdAt: true, expiresAt: true, removedAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.userGenreAffinity.findMany({
        where: { userId },
        select: {
          genre: { select: { slug: true } },
          watchSeconds30d: true,
          adjustment: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    yield jsonFile('discovery/feed-feedback.json', feedback);
    yield jsonFile(
      'discovery/genre-affinities.json',
      taste.map(({ genre, adjustment, ...row }) => ({
        genre: genre.slug,
        ...row,
        adjustment: adjustment.toNumber(),
      })),
    );
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    await tx.feedFeedback.deleteMany({ where: { userId } });
    await tx.userGenreAffinity.deleteMany({ where: { userId } });
  }
}
