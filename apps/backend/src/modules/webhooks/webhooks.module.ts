import { Module } from '@nestjs/common';
import { WebhooksController } from './webhooks.controller';
import { WebhookProcessHandler } from './webhooks.job';
import { WebhooksService } from './webhooks.service';
import { WebhookHandlers } from './webhooks.types';

/** Intake of provider callbacks (layer 1). The module that owns the data registers the handler. */
@Module({
  controllers: [WebhooksController],
  providers: [WebhookHandlers, WebhookProcessHandler, WebhooksService],
  exports: [WebhookHandlers, WebhooksService],
})
export class WebhooksModule {}
