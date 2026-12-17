import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfig } from './config/app-config.service';
import { AppConfigModule } from './config/config.module';
import { loggerOptions } from './config/logging';
import { KernelModule } from './kernel/kernel.module';
import { AccessModule } from './modules/access/access.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { EngagementModule } from './modules/engagement/engagement.module';
import { MediaModule } from './modules/media/media.module';
import { PlaybackModule } from './modules/playback/playback.module';
import { RightsModule } from './modules/rights/rights.module';
import { PublicationModule } from './modules/studio/publication/publication.module';
import { StudioCoreModule } from './modules/studio-core/studio-core.module';
import { UsersModule } from './modules/users/users.module';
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
    // Layer 4
    AccessModule,
    EngagementModule,
    StudioCoreModule,
    // Layer 6
    PlaybackModule,
    // Layer 7
    DiscoveryModule,
    PublicationModule,
  ],
})
export class AppModule {}
