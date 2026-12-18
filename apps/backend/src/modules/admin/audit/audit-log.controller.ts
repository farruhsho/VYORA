import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { AuditLogService } from './audit-log.service';

const { admin } = routes;

@Controller()
export class AuditLogController {
  constructor(private readonly audit: AuditLogService) {}

  @Route(admin.listAuditLogs)
  listAuditLogs(@Input() { query }: RouteInput<typeof admin.listAuditLogs>) {
    return this.audit.list(query);
  }

  @Route(admin.getAuditLog)
  getAuditLog(@Input() { params }: RouteInput<typeof admin.getAuditLog>) {
    return this.audit.get(params.auditLogId);
  }

  @Route(admin.getAuditChain)
  getAuditChain() {
    return this.audit.lastCheck();
  }

  @Route(admin.verifyAuditChain)
  verifyAuditChain() {
    return this.audit.verify();
  }
}
