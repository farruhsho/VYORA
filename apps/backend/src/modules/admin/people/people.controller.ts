import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { GuestsAdminService } from './guests-admin.service';
import { PeopleDirectoryService } from './people-directory.service';
import { SuspensionService } from './suspension.service';
import { UserDetailService } from './user-detail.service';

const { admin } = routes;

/** A02 and A03: the directory of accounts and guests, and the state changes staff make on them. */
@Controller()
export class PeopleController {
  constructor(
    private readonly directory: PeopleDirectoryService,
    private readonly detail: UserDetailService,
    private readonly suspension: SuspensionService,
    private readonly guests: GuestsAdminService,
  ) {}

  @Route(admin.listUsers)
  listUsers(@CurrentUser() actor: UserActor, @Input() { query }: RouteInput<typeof admin.listUsers>) {
    return this.directory.list(actor, query);
  }

  @Route(admin.getUser)
  getUser(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof admin.getUser>) {
    return this.detail.get(actor, params.userId);
  }

  @Route(admin.listUserSessions)
  listUserSessions(@Input() { params }: RouteInput<typeof admin.listUserSessions>) {
    return this.detail.sessions(params.userId);
  }

  @Route(admin.suspendUser)
  suspendUser(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof admin.suspendUser>,
  ) {
    return this.suspension.suspend(actor, params.userId, body);
  }

  @Route(admin.restoreUser)
  restoreUser(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof admin.restoreUser>,
  ) {
    return this.suspension.restore(actor, params.userId, body);
  }

  @Route(admin.sendPasswordReset)
  async sendPasswordReset(@Input() { params }: RouteInput<typeof admin.sendPasswordReset>): Promise<void> {
    await this.suspension.sendPasswordReset(params.userId);
  }

  @Route(admin.markTestAccount)
  markTestAccount(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof admin.markTestAccount>,
  ) {
    return this.suspension.markTest(actor, params.userId, body);
  }

  @Route(admin.getGuestSession)
  getGuestSession(@Input() { params }: RouteInput<typeof admin.getGuestSession>) {
    return this.guests.get(params.guestSessionId);
  }

  @Route(admin.eraseGuestSession)
  async eraseGuestSession(@Input() { params, body }: RouteInput<typeof admin.eraseGuestSession>): Promise<void> {
    await this.guests.erase(params.guestSessionId, body);
  }
}
