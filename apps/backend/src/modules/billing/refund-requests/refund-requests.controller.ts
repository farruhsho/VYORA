import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { RefundRequestsService } from './refund-requests.service';

const finance = routes.finance;

/** Refund requests for finance (A23, BR-723). */
@Controller()
export class RefundRequestsController {
  constructor(private readonly requests: RefundRequestsService) {}

  @Route(finance.listRefundRequests)
  listRefundRequests(@Input() { query }: RouteInput<typeof finance.listRefundRequests>) {
    return this.requests.list(query);
  }

  @Route(finance.declineRefundRequest)
  declineRefundRequest(
    @CurrentUser() actor: UserActor,
    @Input() { params, body }: RouteInput<typeof finance.declineRefundRequest>,
  ) {
    return this.requests.decline(actor, params.ticketId, body);
  }
}
