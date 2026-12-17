import { routes, type LinkedAccount, type SecurityOverview, type SessionList } from '@platform/contracts';
import { Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AccountSecurityService } from './account-security.service';
import { SessionResponder, toSessionSummary } from './session.responder';
import { SessionsService } from './sessions.service';
import { SignInService } from './sign-in.service';

const api = routes.users;

/** The part of `/me` that is about sign-in. The rest belongs to the users module. */
@Controller()
export class AccountSecurityController {
  constructor(
    private readonly account: AccountSecurityService,
    private readonly sessions: SessionsService,
    private readonly signIn: SignInService,
    private readonly responder: SessionResponder,
  ) {}

  @Route(api.listSessions)
  async listSessions(@CurrentUser() actor: UserActor): Promise<SessionList> {
    const sessions = await this.sessions.list(actor.userId);
    return {
      items: sessions.map((session) => toSessionSummary(session, actor.sessionId)),
      limit: await this.signIn.maxDevices(actor.userId),
    };
  }

  @Route(api.revokeSession)
  async revokeSession(
    @CurrentUser() actor: UserActor,
    @Input() { params }: RouteInput<typeof api.revokeSession>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.account.endSession(actor, params.sessionId);
    if (params.sessionId === actor.sessionId) await this.responder.clear(req, res);
  }

  @Route(api.getSecurity)
  getSecurity(@CurrentUser() actor: UserActor): Promise<SecurityOverview> {
    return this.account.overview(actor);
  }

  @Route(api.listSecurityEvents)
  listSecurityEvents(
    @CurrentUser() actor: UserActor,
    @Input() { query }: RouteInput<typeof api.listSecurityEvents>,
  ) {
    return this.account.events(actor, query);
  }

  @Route(api.changePassword)
  async changePassword(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.changePassword>,
  ): Promise<void> {
    await this.account.changePassword(actor, body.newPassword);
  }

  @Route(api.requestEmailChange)
  async requestEmailChange(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.requestEmailChange>,
  ): Promise<void> {
    await this.account.requestEmailChange(actor, body.newEmail);
  }

  @Route(api.confirmEmailChange)
  async confirmEmailChange(@Input() { body }: RouteInput<typeof api.confirmEmailChange>): Promise<void> {
    await this.account.confirmEmailChange(body.token);
  }

  @Route(api.linkAccount)
  linkAccount(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.linkAccount>,
  ): Promise<LinkedAccount> {
    return this.account.link(actor, body.provider, body.credential);
  }

  @Route(api.unlinkAccount)
  async unlinkAccount(
    @CurrentUser() actor: UserActor,
    @Input() { params }: RouteInput<typeof api.unlinkAccount>,
  ): Promise<void> {
    await this.account.unlink(actor, params.provider);
  }
}
