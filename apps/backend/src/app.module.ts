import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfig } from './config/app-config.service';
import { AppConfigModule } from './config/config.module';
import { loggerOptions } from './config/logging';
import { KernelModule } from './kernel/kernel.module';
import { AccessModule } from './modules/access/access.module';
import { AdminModule } from './modules/admin/admin.module';
import { AdsModule } from './modules/ads/ads.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { RefundRequestsModule } from './modules/billing/refund-requests/refund-requests.module';
import { SubscriptionsModule } from './modules/billing/subscriptions/subscriptions.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { EngagementModule } from './modules/engagement/engagement.module';
import { FinanceModule } from './modules/finance/finance.module';
import { MediaModule } from './modules/media/media.module';
import { ModerationModule } from './modules/moderation/moderation.module';
import { PlaybackModule } from './modules/playback/playback.module';
import { RightsModule } from './modules/rights/rights.module';
import { SecurityModule } from './modules/security/security.module';
import { PublicationModule } from './modules/studio/publication/publication.module';
import { StudioCoreModule } from './modules/studio-core/studio-core.module';
import { AiModule } from './modules/ai/ai.module';
import { StudioStoryModule } from './modules/studio/story/studio-story.module';
import { StudioCharactersModule } from './modules/studio/characters/studio-characters.module';
import { StudioShootModule } from './modules/studio/shoot/studio-shoot.module';
import { StudioShotsModule } from './modules/studio/shots/studio-shots.module';
import { StudioTimelineModule } from './modules/studio/timeline/studio-timeline.module';
import { UsersModule } from './modules/users/users.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { PrismaModule } from './prisma/prisma.module';

/**
 * Root module. Only the orchestrator edits it (see CLAUDE.md). Feature modules are listed by layer: a module may import
 * only modules of a lower layer (ARCHITECTURE section 3.3, `module-layers.json`).
 */
@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({ inject: [AppConfig], useFactory: loggerOptions }),
    PrismaModule,
    KernelModule,

    // Layer 1
    ApprovalsModule,
    AuthModule,
    WebhooksModule,
    AnalyticsModule,
    // Layer 2
    UsersModule,
    MediaModule,
    // Layer 3
    CatalogModule,
    RightsModule,
    SecurityModule,
    // Layer 4
    AccessModule,
    EngagementModule,
    StudioCoreModule,
    AiModule,
    StudioStoryModule,
    StudioShootModule,
    StudioShotsModule,
    StudioCharactersModule,
    StudioTimelineModule,
    // Layer 5
    WalletModule,
    ModerationModule,
    // Layer 6
    PlaybackModule,
    BillingModule,
    SubscriptionsModule,
    RefundRequestsModule,
    // Layer 7
    DiscoveryModule,
    AdsModule,
    PublicationModule,
    // Layer 8
    FinanceModule,
    // Layer 9
    AdminModule,
  ],
})
export class AppModule {}
