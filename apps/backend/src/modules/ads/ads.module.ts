import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { SecurityModule } from '../security/security.module';
import { UsersModule } from '../users/users.module';
import { WalletModule } from '../wallet/wallet.module';
import { REWARDED_UNLOCK_LIST } from '../wallet/wallet.types';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { AdFreePlans } from './ad-free-plans';
import { AdOffers } from './ad-offers';
import { AdProvidersService } from './ad-providers.service';
import { AdmobSsvHandler } from './admob-ssv.handler';
import { AdmobKeys, AdmobVerifier } from './admob';
import { AdmobReporting } from './admob-reporting';
import { AdsAdminService } from './ads-admin.service';
import { AdsAdminController, AdsController } from './ads.controller';
import { AdsData } from './ads.data';
import { CounterCheckHandler, ExpireAttemptsHandler, RevenueImportHandler } from './ads.jobs';
import { AdsService } from './ads.service';
import { GuestRewardedUnlocks } from './guest-rewarded-unlocks.service';
import { RewardCountries } from './reward-countries';
import { RewardPoliciesService } from './reward-policies.service';
import { RewardedUnlockList } from './rewarded-unlock-list';
import { RewardedUnlocksAdmin } from './rewarded-unlocks.admin';
import { RewardedUnlocksService } from './rewarded-unlocks.service';
import { TestAdNetwork } from './test-ad-network';

/** Rewarded ads: one verified ad opens one episode, film or season, 10 a day per account by default (D-036, layer 7). */
@Module({
  imports: [
    AccessModule,
    AnalyticsModule,
    ApprovalsModule,
    AuthModule,
    CatalogModule,
    SecurityModule,
    UsersModule,
    WalletModule,
    WebhooksModule,
  ],
  controllers: [AdsController, AdsAdminController],
  providers: [
    AdFreePlans,
    AdOffers,
    AdProvidersService,
    AdmobKeys,
    AdmobReporting,
    AdmobSsvHandler,
    AdmobVerifier,
    AdsAdminService,
    AdsData,
    AdsService,
    CounterCheckHandler,
    ExpireAttemptsHandler,
    GuestRewardedUnlocks,
    RevenueImportHandler,
    RewardCountries,
    RewardPoliciesService,
    RewardedUnlockList,
    RewardedUnlocksAdmin,
    RewardedUnlocksService,
    TestAdNetwork,
    { provide: REWARDED_UNLOCK_LIST, useExisting: RewardedUnlockList },
  ],
  exports: [RewardPoliciesService, RewardedUnlocksService],
})
export class AdsModule {}
