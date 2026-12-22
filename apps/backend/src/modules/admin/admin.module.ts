import { Module } from '@nestjs/common';
import { AUDIT_CHAIN_CHECK, OWNER_ALERTS } from '../../kernel/ports/ports';
import { AiModule } from '../ai/ai.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { OwnerAlerts } from './alerts/owner-alerts';
import { AuditLogController } from './audit/audit-log.controller';
import { AuditLogService } from './audit/audit-log.service';
import { FlagsController } from './flags/flags.controller';
import { FlagsService } from './flags/flags.service';
import { IntegrationsController } from './integrations/integrations.controller';
import { IntegrationsService } from './integrations/integrations.service';
import { PeopleModule } from './people/people.module';
import { StaffController } from './people/staff.controller';
import { StaffService } from './people/staff.service';
import { AdminSettingsController } from './settings/admin-settings.controller';
import { AdminSettingsService } from './settings/admin-settings.service';

/**
 * Owner control (layer 9, W2-5): platform settings, feature flags and kill switches, credentials of integrations, the
 * audit log, the immediate alerts to every owner (BR-858), and staff with their roles (A04). The top layer: it exports
 * nothing.
 */
@Module({
  imports: [AiModule, ApprovalsModule, AuthModule, BillingModule, PeopleModule],
  controllers: [
    AdminSettingsController,
    AuditLogController,
    FlagsController,
    IntegrationsController,
    StaffController,
  ],
  providers: [
    AdminSettingsService,
    AuditLogService,
    FlagsService,
    IntegrationsService,
    OwnerAlerts,
    StaffService,
    { provide: OWNER_ALERTS, useExisting: OwnerAlerts },
    { provide: AUDIT_CHAIN_CHECK, useExisting: AuditLogService },
  ],
})
export class AdminModule {}
