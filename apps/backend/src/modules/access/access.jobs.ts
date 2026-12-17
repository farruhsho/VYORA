import { Injectable } from '@nestjs/common';
import { JobHandler, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { EntitlementsService } from './entitlements.service';

const BATCH = 200;

/** Every 5 minutes. Access itself ends at `access_until`, also when this job is late. */
@Injectable()
@JobHandler('access.expire-entitlements')
export class ExpireEntitlementsHandler implements JobHandlerOf<'access.expire-entitlements'> {
  constructor(private readonly entitlements: EntitlementsService) {}

  async handle(): Promise<void> {
    while ((await this.entitlements.expireDue(BATCH)) === BATCH);
  }
}
