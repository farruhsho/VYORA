import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { WALLET_STATE } from '../access/access.types';
import { AnalyticsModule } from '../analytics/analytics.module';
import { CatalogModule } from '../catalog/catalog.module';
import { UsersModule } from '../users/users.module';
import { WalletReads } from './wallet-reads.service';
import { WalletController } from './wallet.controller';
import {
  ExpireLotsHandler,
  ReconcileFullHandler,
  ReconcileHandler,
  RemovalRefundHandler,
  RemovalRefundTrigger,
  WalletReconciler,
} from './wallet.jobs';
import { WalletData, WalletOffers } from './wallet.ports';
import { WalletService } from './wallet.service';
import { WalletStore } from './wallet.store';

/** Coins: lots, the append-only ledger, unlocks with coins, expiry, clawbacks and reconciliation (layer 5). */
@Module({
  imports: [UsersModule, AccessModule, CatalogModule, AnalyticsModule],
  controllers: [WalletController],
  providers: [
    ExpireLotsHandler,
    ReconcileFullHandler,
    ReconcileHandler,
    RemovalRefundHandler,
    RemovalRefundTrigger,
    WalletData,
    WalletOffers,
    WalletReads,
    WalletReconciler,
    WalletService,
    WalletStore,
    { provide: WALLET_STATE, useExisting: WalletService },
  ],
  // WalletStore: its `lock` is the row lock of every coin movement of a person, which a rewarded unlock also takes (BR-219).
  exports: [WalletService, WalletStore],
})
export class WalletModule {}
