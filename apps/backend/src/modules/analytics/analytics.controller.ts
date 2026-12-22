import { routes, type ClientEventBatchResult } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor } from '../../kernel/context/actor';
import { CurrentActor } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { AnalyticsService } from './analytics.service';
import { AttributionService } from './attribution.service';

const api = routes.analytics;
const { recordLanding } = routes.marketing;

@Controller()
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly attribution: AttributionService,
  ) {}

  @Route(api.ingestEvents)
  ingestEvents(
    @CurrentActor() actor: Actor,
    @Input() { body }: RouteInput<typeof api.ingestEvents>,
  ): Promise<ClientEventBatchResult> {
    return this.analytics.ingest(actor, body);
  }

  /** The first page of a visit (UR-08). It lives here and not in marketing: sign-up and the funnel need it. */
  @Route(recordLanding)
  recordLanding(
    @CurrentActor() actor: Actor,
    @Input() { body }: RouteInput<typeof recordLanding>,
  ): Promise<void> {
    return this.attribution.recordLanding(actor, body);
  }
}
