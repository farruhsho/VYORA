import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { ContextService } from '../../kernel/context/request-context';
import { GuestMergeContributors } from '../auth/auth.types';
import { CatalogService } from '../catalog/catalog.service';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';
import { UnlocksService } from './unlocks.service';

/** Unlocks, staff grants and plans as personal data, and the grandfather grants of a guest (BR-752). */
@Injectable()
export class AccessData implements UserDataContributor, OnModuleInit {
  readonly key = 'access';

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly catalog: CatalogService,
    private readonly unlocks: UnlocksService,
    private readonly exports: UserDataContributors,
    private readonly merges: GuestMergeContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
    this.merges.register('access', {
      key: 'access',
      preview: (guestSessionId) =>
        this.prisma.guestGrant.count({ where: { guestSessionId, transferredAt: null } }),
      merge: (tx, guestSessionId, userId) => this.transfer(tx, guestSessionId, userId),
    });
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [unlocks, grants, entitlements] = await Promise.all([
      this.prisma.episodeUnlock.findMany({
        where: { userId },
        select: {
          episodeId: true,
          seriesId: true,
          source: true,
          coinsSpent: true,
          createdAt: true,
          revokedAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.accessGrant.findMany({
        where: { userId },
        select: { seriesId: true, episodeId: true, createdAt: true, expiresAt: true, revokedAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.entitlement.findMany({
        where: { userId },
        select: {
          source: true,
          state: true,
          planTier: true,
          startsAt: true,
          periodEnd: true,
          accessUntil: true,
          autoRenew: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    yield jsonFile('access/unlocks.json', unlocks);
    yield jsonFile('access/grants.json', grants);
    yield jsonFile('access/plans.json', entitlements);
  }

  /** Unlocks and plans are evidence of purchases and hold only the id of the anonymous account, so they stay (NFR-RET). */
  async erase(tx: Tx, userId: string): Promise<void> {
    await tx.accessGrant.updateMany({
      where: { userId },
      data: { reasonText: 'Erased with the account' },
    });
  }

  private async transfer(tx: Tx, guestSessionId: string, userId: string): Promise<void> {
    const grants = await tx.guestGrant.findMany({ where: { guestSessionId, transferredAt: null } });
    if (grants.length === 0) return;
    const facts = await this.catalog.episodeFacts(grants.map(({ episodeId }) => episodeId));
    const { isTestAccount } = this.context.user();
    for (const { episodeId } of grants) {
      const episode = facts.get(episodeId);
      if (!episode) continue;
      await this.unlocks.create(tx, {
        userId,
        episodeId,
        seriesId: episode.seriesId,
        source: 'MERGE',
        isTest: isTestAccount,
        coinsSpent: 0,
        priceSnapshot: null,
        operationId: null,
        promoRedemptionId: null,
        grantedById: null,
      });
    }
    await tx.guestGrant.updateMany({
      where: { guestSessionId, transferredAt: null },
      data: { transferredAt: this.clock.now() },
    });
  }
}
