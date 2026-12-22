import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { CasesService } from './cases.service';
import { EngagementSupportController } from './engagement-support.controller';
import { ModerationController } from './moderation.controller';
import { ModerationMails } from './moderation.mails';
import { ModerationTargets } from './moderation.targets';
import { NoticesService } from './notices.service';
import { ReportsService } from './reports.service';
import { TicketsService } from './tickets.service';

/**
 * Reports, the moderation queue, support tickets and copyright notices (W3-6, layer 5). Measures that change paid access
 * or accounts, evidence, child safety, appeals and strikes wait for decisions (docs/KNOWN_ISSUES.md).
 */
@Module({
  imports: [AuthModule, UsersModule],
  controllers: [EngagementSupportController, ModerationController],
  providers: [CasesService, ModerationMails, ModerationTargets, NoticesService, ReportsService, TicketsService],
  exports: [TicketsService],
})
export class ModerationModule {}
