import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { SecurityAdminService } from './security-admin.service';

const { security } = routes;

/** A45: the second factor and the sessions of staff. Fresh sign-in and the audit come from the contract of each route. */
@Controller()
export class SecurityAdminController {
  constructor(private readonly admin: SecurityAdminService) {}

  @Route(security.resetMfa)
  resetMfa(@Input() { params, body }: RouteInput<typeof security.resetMfa>) {
    return this.admin.resetMfa(params.userId, body);
  }

  @Route(security.revokeStaffSessions)
  revokeStaffSessions(@Input() { body }: RouteInput<typeof security.revokeStaffSessions>) {
    return this.admin.revokeStaffSessions(body);
  }
}
