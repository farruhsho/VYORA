import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { RiskFlagsService } from './risk-flags.service';
import { RiskService } from './risk.service';
import { SecurityAdminController } from './security-admin.controller';
import { SecurityAdminService } from './security-admin.service';
import { SecurityCenterController } from './security-center.controller';
import { SecurityCenterService } from './security-center.service';
import { SecurityPeople } from './security-refs';
import { SystemHealthService } from './system-health.service';
import { WebhookEventsService } from './webhook-events.service';

/**
 * Reward risk and its review flags (layer 3), and the staff screens of the security center (A45) and system health
 * (A46). The security events, dead letters and webhook intake they read live in the kernel and in `webhooks`.
 */
@Module({
  imports: [AuthModule, WebhooksModule],
  controllers: [SecurityAdminController, SecurityCenterController],
  providers: [
    RiskService,
    RiskFlagsService,
    SecurityAdminService,
    SecurityCenterService,
    SecurityPeople,
    SystemHealthService,
    WebhookEventsService,
  ],
  exports: [RiskService],
})
export class SecurityModule {}
