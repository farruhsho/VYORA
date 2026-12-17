import { Injectable } from '@nestjs/common';
import { JobHandler, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { DataRequestsService } from './data-requests.service';

@Injectable()
@JobHandler('users.export')
export class ExportHandler implements JobHandlerOf<'users.export'> {
  constructor(private readonly requests: DataRequestsService) {}

  handle({ requestId }: { requestId: string }): Promise<void> {
    return this.requests.runExport(requestId);
  }
}

@Injectable()
@JobHandler('users.erase')
export class EraseHandler implements JobHandlerOf<'users.erase'> {
  constructor(private readonly requests: DataRequestsService) {}

  handle({ requestId }: { requestId: string }): Promise<void> {
    return this.requests.erase(requestId);
  }
}

@Injectable()
@JobHandler('users.delete-due')
export class DeleteDueHandler implements JobHandlerOf<'users.delete-due'> {
  constructor(private readonly requests: DataRequestsService) {}

  handle(): Promise<void> {
    return this.requests.startDueDeletions();
  }
}
