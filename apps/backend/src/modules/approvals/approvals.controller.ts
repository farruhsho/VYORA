import { routes, type AdminApprovalDetail } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { ApprovalsService } from './approvals.service';

const api = routes.admin;

@Controller()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Route(api.listApprovals)
  listApprovals(@Input() { query }: RouteInput<typeof api.listApprovals>) {
    return this.approvals.list(query);
  }

  @Route(api.getApprovalSummary)
  getApprovalSummary() {
    return this.approvals.summary();
  }

  @Route(api.getApproval)
  getApproval(@Input() { params }: RouteInput<typeof api.getApproval>): Promise<AdminApprovalDetail> {
    return this.approvals.details(params.approvalId);
  }

  @Route(api.decideApproval, { keyStore: 'row-state' })
  async decideApproval(
    @Input() { params, body }: RouteInput<typeof api.decideApproval>,
  ): Promise<AdminApprovalDetail> {
    await this.approvals.decide(params.approvalId, body.decision, body.note ?? null);
    return this.approvals.details(params.approvalId);
  }

  @Route(api.cancelApproval)
  async cancelApproval(
    @Input() { params }: RouteInput<typeof api.cancelApproval>,
  ): Promise<AdminApprovalDetail> {
    await this.approvals.cancel(params.approvalId);
    return this.approvals.details(params.approvalId);
  }
}
