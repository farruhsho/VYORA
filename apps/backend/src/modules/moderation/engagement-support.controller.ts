import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import type { Actor, GuestActor, UserActor } from '../../kernel/context/actor';
import { CurrentActor, CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { NoticesService } from './notices.service';
import { ReportsService } from './reports.service';
import { TicketsService } from './tickets.service';

const api = routes.engagement;
const moderation = routes.moderation;

/** The viewer's side: reports from the player menu, support tickets and the copyright form (V28). */
@Controller()
export class EngagementSupportController {
  constructor(
    private readonly reports: ReportsService,
    private readonly tickets: TicketsService,
    private readonly notices: NoticesService,
  ) {}

  @Route(api.createReport)
  createReport(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof api.createReport>) {
    return this.reports.create(reporter(actor), body);
  }

  @Route(api.listReports)
  listReports(@CurrentActor() actor: Actor, @Input() { query }: RouteInput<typeof api.listReports>) {
    return this.reports.listMine(reporter(actor), query);
  }

  @Route(api.createTicket)
  createTicket(@CurrentActor() actor: Actor, @Input() { body }: RouteInput<typeof api.createTicket>) {
    return this.tickets.create(actor, body);
  }

  @Route(api.listTickets)
  listTickets(@CurrentUser() user: UserActor, @Input() { query }: RouteInput<typeof api.listTickets>) {
    return this.tickets.listMine(user, query);
  }

  @Route(api.getTicket)
  getTicket(@CurrentUser() user: UserActor, @Input() { params }: RouteInput<typeof api.getTicket>) {
    return this.tickets.getMine(user, params.ticketId);
  }

  @Route(api.replyToTicket)
  replyToTicket(@CurrentUser() user: UserActor, @Input() { params, body }: RouteInput<typeof api.replyToTicket>) {
    return this.tickets.replyMine(user, params.ticketId, body);
  }

  @Route(moderation.submitNotice)
  submitNotice(@Input() { body }: RouteInput<typeof moderation.submitNotice>) {
    return this.notices.submit(body);
  }
}

function reporter(actor: Actor): UserActor | GuestActor {
  if (actor.kind !== 'user' && actor.kind !== 'guest') throw new AppError('UNAUTHORIZED');
  return actor;
}
