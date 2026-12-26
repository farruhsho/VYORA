import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../kernel/context/actor';
import { CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { CasesService } from './cases.service';
import { NoticesService } from './notices.service';
import { ReportsService } from './reports.service';
import { TicketsService } from './tickets.service';

const api = routes.moderation;
const admin = routes.admin;

/** Staff: the moderation queue (A16), copyright notices (A17) and support tickets (A02). */
@Controller()
export class ModerationController {
  constructor(
    private readonly cases: CasesService,
    private readonly reports: ReportsService,
    private readonly notices: NoticesService,
    private readonly tickets: TicketsService,
  ) {}

  @Route(api.listCases)
  listCases(@CurrentUser() actor: UserActor, @Input() { query }: RouteInput<typeof api.listCases>) {
    return this.cases.list(actor, query);
  }

  @Route(api.getCase)
  getCase(@CurrentUser() actor: UserActor, @Input() { params }: RouteInput<typeof api.getCase>) {
    return this.cases.get(actor, params.caseId);
  }

  @Route(api.assignCase)
  assignCase(@CurrentUser() actor: UserActor, @Input() { params, body }: RouteInput<typeof api.assignCase>) {
    return this.cases.assign(actor, params.caseId, body);
  }

  /** The locked case row shows the decision; a repeat answers INVALID_STATE. */
  @Route(api.decideCase, { keyStore: 'row-state' })
  decideCase(@CurrentUser() actor: UserActor, @Input() { params, body }: RouteInput<typeof api.decideCase>) {
    return this.cases.decide(actor, params.caseId, body);
  }

  @Route(api.reverseAction, { keyStore: 'row-state' })
  reverseAction(@CurrentUser() actor: UserActor, @Input() { params, body }: RouteInput<typeof api.reverseAction>) {
    return this.cases.reverse(actor, params.caseId, body);
  }

  @Route(api.listReports)
  listReports(@Input() { query }: RouteInput<typeof api.listReports>) {
    return this.reports.listForStaff(query);
  }

  @Route(api.listNotices)
  listNotices(@Input() { query }: RouteInput<typeof api.listNotices>) {
    return this.notices.list(query);
  }

  @Route(api.getNotice)
  getNotice(@Input() { params }: RouteInput<typeof api.getNotice>) {
    return this.notices.get(params.noticeId);
  }

  @Route(admin.listTickets)
  listTickets(@CurrentUser() actor: UserActor, @Input() { query }: RouteInput<typeof admin.listTickets>) {
    return this.tickets.list(actor, query);
  }

  @Route(admin.getTicket)
  getTicket(@Input() { params }: RouteInput<typeof admin.getTicket>) {
    return this.tickets.get(params.ticketId);
  }

  @Route(admin.updateTicket)
  updateTicket(@Input() { params, body }: RouteInput<typeof admin.updateTicket>) {
    return this.tickets.update(params.ticketId, body);
  }

  @Route(admin.replyTicket)
  replyTicket(@CurrentUser() actor: UserActor, @Input() { params, body }: RouteInput<typeof admin.replyTicket>) {
    return this.tickets.reply(actor, params.ticketId, body);
  }
}
