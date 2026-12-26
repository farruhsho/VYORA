import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { RiskFlagsService } from './risk-flags.service';
import { SecurityCenterService } from './security-center.service';
import { SystemHealthService } from './system-health.service';
import { WebhookEventsService } from './webhook-events.service';

const { security } = routes;

/**
 * A45 security center and A46 system health. Permissions, fresh sign-in and idempotency keys are checked by the route
 * guards from the contract; every change writes its audit record in the transaction of the change.
 */
@Controller()
export class SecurityCenterController {
  constructor(
    private readonly center: SecurityCenterService,
    private readonly risk: RiskFlagsService,
    private readonly webhooks: WebhookEventsService,
    private readonly health: SystemHealthService,
  ) {}

  @Route(security.getOverview)
  getOverview() {
    return this.center.overview();
  }

  @Route(security.listEvents)
  listEvents(@Input() { query }: RouteInput<typeof security.listEvents>) {
    return this.center.listEvents(query);
  }

  @Route(security.listRiskFlags)
  listRiskFlags(@Input() { query }: RouteInput<typeof security.listRiskFlags>) {
    return this.risk.list(query);
  }

  @Route(security.getRiskFlag)
  getRiskFlag(@Input() { params }: RouteInput<typeof security.getRiskFlag>) {
    return this.risk.get(params.flagId);
  }

  @Route(security.decideRiskFlag, { keyStore: 'row-state' })
  decideRiskFlag(@Input() { params, body }: RouteInput<typeof security.decideRiskFlag>) {
    return this.risk.decide(params.flagId, body);
  }

  @Route(security.setRewardHold)
  setRewardHold(@Input() { params, body }: RouteInput<typeof security.setRewardHold>) {
    return this.risk.setRewardHold(params.flagId, body);
  }

  @Route(security.listWebhookSources)
  listWebhookSources() {
    return this.webhooks.sources();
  }

  @Route(security.listWebhookEvents)
  listWebhookEvents(@Input() { query }: RouteInput<typeof security.listWebhookEvents>) {
    return this.webhooks.events(query);
  }

  @Route(security.replayWebhookEvent, { keyStore: 'row-state' })
  replayWebhookEvent(@Input() { params }: RouteInput<typeof security.replayWebhookEvent>) {
    return this.webhooks.replay(params.eventId);
  }

  @Route(security.getSystemHealth)
  getSystemHealth() {
    return this.health.report();
  }

  @Route(security.getQueues)
  getQueues() {
    return this.health.queues();
  }

  @Route(security.listDeadLetters)
  listDeadLetters(@Input() { query }: RouteInput<typeof security.listDeadLetters>) {
    return this.health.deadLetters(query);
  }

  @Route(security.replayDeadLetter, { keyStore: 'row-state' })
  replayDeadLetter(@Input() { params, body }: RouteInput<typeof security.replayDeadLetter>) {
    return this.health.replay(params.deadLetterId, body.note);
  }

  @Route(security.discardDeadLetter)
  discardDeadLetter(@Input() { params, body }: RouteInput<typeof security.discardDeadLetter>) {
    return this.health.discard(params.deadLetterId, body.note);
  }
}
