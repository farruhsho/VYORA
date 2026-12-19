import { Module } from '@nestjs/common';
import {
  AUDIT_CHAIN_CHECK,
  OWNER_ALERTS,
  type AuditChainCheckPort,
  type OwnerAlertsPort,
} from '../../kernel/ports/ports';
import { ApprovalsModule } from '../approvals/approvals.module';
import { BillingModule } from '../billing/billing.module';
import { OwnerAlerts } from './alerts/owner-alerts';
import { AuditLogController } from './audit/audit-log.controller';
import { AuditLogService } from './audit/audit-log.service';
import { FlagsController } from './flags/flags.controller';
import { FlagsService } from './flags/flags.service';
import { IntegrationsController } from './integrations/integrations.controller';
import { IntegrationsService } from './integrations/integrations.service';
import { AdminSettingsController } from './settings/admin-settings.controller';
import { AdminSettingsService } from './settings/admin-settings.service';

/**
 * Owner control (layer 9, W2-5): platform settings, feature flags and kill switches, credentials of integrations, the
 * audit log, and the immediate alerts to every owner (BR-858). The top layer: it exports nothing.
 */
@Module({
  imports: [ApprovalsModule, BillingModule],
  controllers: [AdminSettingsController, AuditLogController, FlagsController, IntegrationsController],
  providers: [
    AdminSettingsService,
    AuditLogService,
    FlagsService,
    IntegrationsService,
    OwnerAlerts,
    // Kernel ports (ARCHITECTURE 4.10): lower modules and the nightly audit job reach these without importing AdminModule.
    { provide: AUDIT_CHAIN_CHECK, useExisting: AuditLogService },
    { provide: OWNER_ALERTS, useExisting: OwnerAlerts },
  ],
})
export class AdminModule {}

// The providers above must keep fitting their ports.
type Fits<T, Port> = T extends Port ? true : never;
const portsFit: [Fits<AuditLogService, AuditChainCheckPort>, Fits<OwnerAlerts, OwnerAlertsPort>] = [
  true,
  true,
];
void portsFit;
