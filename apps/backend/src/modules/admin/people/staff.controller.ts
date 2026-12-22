import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { StaffService } from './staff.service';

const { admin } = routes;

/** A04: staff members and their roles, and the read-only matrix of roles and permissions. */
@Controller()
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Route(admin.listStaff)
  listStaff(@Input() { query }: RouteInput<typeof admin.listStaff>) {
    return this.staff.list(query);
  }

  @Route(admin.listRoles)
  listRoles() {
    return this.staff.matrix();
  }

  @Route(admin.setUserRoles)
  setUserRoles(@Input() { params, body }: RouteInput<typeof admin.setUserRoles>) {
    return this.staff.setRoles(params.userId, body);
  }
}
