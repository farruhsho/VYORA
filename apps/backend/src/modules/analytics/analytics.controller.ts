import { routes, type ClientEventBatchResult } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor } from '../../kernel/context/actor';
import { CurrentActor } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AnalyticsService } from './analytics.service';

const api = routes.analytics;

@Controller()
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Route(api.ingestEvents)
  ingestEvents(
    @CurrentActor() actor: Actor,
    @Input() { body }: RouteInput<typeof api.ingestEvents>,
  ): Promise<ClientEventBatchResult> {
    return this.analytics.ingest(actor, body);
  }
}
