import { Module } from '@nestjs/common';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';
import { ApprovalExecutors, ApprovalInboxes } from './approvals.types';

/** Four-eyes requests and their execution (layer 1). */
@Module({
  controllers: [ApprovalsController],
  providers: [ApprovalExecutors, ApprovalInboxes, ApprovalsService],
  exports: [ApprovalExecutors, ApprovalInboxes, ApprovalsService],
})
export class ApprovalsModule {}
