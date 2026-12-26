import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { UserActor } from '../../../kernel/context/actor';
import { CurrentUser, Ctx, type RequestContext } from '../../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../../kernel/http/route.decorator';
import { StorePurchasesService } from './store-purchases.service';

const { monetization } = routes;

/**
 * Purchases inside the Android and iOS apps (BR-401..407). The store transaction is the idempotency key: the order of
 * each transaction is unique, so a repeat answers with the same payment (`row-state`).
 */
@Controller()
export class StorePurchasesController {
  constructor(private readonly purchases: StorePurchasesService) {}

  @Route(monetization.submitApplePurchase, { keyStore: 'row-state' })
  submitApplePurchase(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { body }: RouteInput<typeof monetization.submitApplePurchase>,
  ) {
    return this.purchases.submitApple(user, body.signedTransaction, locale);
  }

  @Route(monetization.submitGooglePurchase, { keyStore: 'row-state' })
  submitGooglePurchase(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { body }: RouteInput<typeof monetization.submitGooglePurchase>,
  ) {
    return this.purchases.submitGoogle(user, body, locale);
  }
}
