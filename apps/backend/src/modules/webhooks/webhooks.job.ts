import { Injectable } from '@nestjs/common';
import { JobHandler, type JobContext, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { WebhooksService } from './webhooks.service';

@Injectable()
@JobHandler('webhooks.process')
export class WebhookProcessHandler implements JobHandlerOf<'webhooks.process'> {
  constructor(private readonly webhooks: WebhooksService) {}

  handle({ webhookEventId }: { webhookEventId: string }, job: JobContext): Promise<void> {
    return this.webhooks.process(webhookEventId, job);
  }
}
