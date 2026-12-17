import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfig } from './config/app-config.service';
import { AppConfigModule } from './config/config.module';
import { loggerOptions } from './config/logging';
import { KernelModule } from './kernel/kernel.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { AuthModule } from './modules/auth/auth.module';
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
  ],
})
export class AppModule {}
