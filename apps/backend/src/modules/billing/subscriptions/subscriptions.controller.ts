import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser, Ctx, type RequestContext } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { SubscriptionReads } from './subscription-reads.service';
import { SubscriptionsService } from './subscriptions.service';

const { monetization, finance } = routes;

/** Web plans of the buyer (BR-611 to BR-626) and the subscriptions view of finance. */
@Controller()
export class SubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly reads: SubscriptionReads,
  ) {}

  @Route(monetization.getEntitlements)
  getEntitlements(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { query }: RouteInput<typeof monetization.getEntitlements>,
  ) {
    return this.subscriptions.overview(user.userId, query.locale ?? locale);
  }

  @Route(monetization.createSubscriptionCheckout, { keyStore: 'checkout_sessions' })
  createSubscriptionCheckout(
    @CurrentUser() user: UserActor,
    @Ctx() { countryCode, platform }: RequestContext,
    @Input() { body }: RouteInput<typeof monetization.createSubscriptionCheckout>,
  ) {
    return this.subscriptions.checkout(user, { countryCode, platform }, body);
  }

  @Route(monetization.previewPlanChange)
  previewPlanChange(@CurrentUser() user: UserActor, @Input() { params, query }: RouteInput<typeof monetization.previewPlanChange>) {
    return this.subscriptions.previewPlanChange(user, params.subscriptionId, query.planId);
  }

  @Route(monetization.changePlan, { keyStore: 'row-state' })
  changePlan(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { params, body }: RouteInput<typeof monetization.changePlan>,
  ) {
    return this.subscriptions.changePlan(user, params.subscriptionId, body, locale);
  }

  @Route(monetization.cancelSubscription, { keyStore: 'row-state' })
  cancelSubscription(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { params }: RouteInput<typeof monetization.cancelSubscription>,
  ) {
    return this.subscriptions.cancel(user, params.subscriptionId, locale);
  }

  @Route(monetization.resumeSubscription, { keyStore: 'row-state' })
  resumeSubscription(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { params }: RouteInput<typeof monetization.resumeSubscription>,
  ) {
    return this.subscriptions.resume(user, params.subscriptionId, locale);
  }

  @Route(finance.listSubscriptions)
  listSubscriptions(@Input() { query }: RouteInput<typeof finance.listSubscriptions>) {
    return this.reads.list(query);
  }

  @Route(finance.getSubscription)
  getSubscription(@Input() { params }: RouteInput<typeof finance.getSubscription>) {
    return this.reads.get(params.subscriptionId);
  }
}
