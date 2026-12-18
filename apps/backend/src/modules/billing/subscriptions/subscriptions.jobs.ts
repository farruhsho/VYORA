import { Injectable } from '@nestjs/common';
import { JobHandler, type JobHandlerOf } from '../../../kernel/jobs/job-handler';
import { RenewalsService } from './renewals.service';

const BATCH = 200;

/** Every few minutes: due charges of gateway plans, and plans whose period, grace or hold ran out. */
@Injectable()
@JobHandler('billing.renew-due')
export class RenewDueHandler implements JobHandlerOf<'billing.renew-due'> {
  constructor(private readonly renewals: RenewalsService) {}

  async handle(): Promise<void> {
    await this.renewals.due(BATCH);
  }
}

@Injectable()
@JobHandler('billing.renew')
export class RenewHandler implements JobHandlerOf<'billing.renew'> {
  constructor(private readonly renewals: RenewalsService) {}

  handle({ subscriptionId }: { subscriptionId: string }): Promise<void> {
    return this.renewals.renew(subscriptionId);
  }
}
