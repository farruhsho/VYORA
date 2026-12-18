import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { CoinOfferPolicy, type OfferOf, type OfferPolicy } from '../access/access.types';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import { jsonFile } from '../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../users/users.types';
import { WalletService } from './wallet.service';

/**
 * The coin offer of the locked sheet (BR-204, BR-210). The resolver asks only about episodes that are coin-unlockable
 * for this viewer. `approximateMoney` stays null until billing can name the price of the 100-coin pack (BR-412).
 */
@Injectable()
export class WalletOffers implements OfferPolicy<'COINS'>, OnModuleInit {
  constructor(private readonly registry: CoinOfferPolicy) {}

  onModuleInit(): void {
    this.registry.register('wallet', this);
  }

  async offers(
    _viewer: unknown,
    episodes: readonly EpisodeAccessFacts[],
  ): Promise<ReadonlyMap<string, OfferOf<'COINS'>>> {
    return new Map(
      episodes.map(({ episodeId, price }) => [
        episodeId,
        { type: 'COINS', price, approximateMoney: null } as const,
      ]),
    );
  }
}

/** The ledger as personal data; at hard deletion the coins are forfeited and the wallet closes (BR-325, BR-1430). */
@Injectable()
export class WalletData implements UserDataContributor, OnModuleInit {
  readonly key = 'wallet';

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallet: WalletService,
    private readonly exports: UserDataContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const [ledger, lots] = await Promise.all([
      this.prisma.coinTransaction.findMany({
        where: { userId },
        select: {
          seq: true,
          type: true,
          bucket: true,
          amount: true,
          balanceAfter: true,
          currency: true,
          source: true,
          sourceRef: true,
          createdAt: true,
        },
        orderBy: { seq: 'asc' },
      }),
      this.prisma.coinLot.findMany({
        where: { userId },
        select: {
          bucket: true,
          source: true,
          originalAmount: true,
          remaining: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    yield jsonFile('wallet/ledger.json', ledger);
    yield jsonFile('wallet/lots.json', lots);
  }

  erase(tx: Tx, userId: string): Promise<void> {
    return this.wallet.forfeit(tx, userId);
  }
}
