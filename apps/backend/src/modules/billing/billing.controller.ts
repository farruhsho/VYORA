import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import type { Actor, UserActor } from '../../kernel/context/actor';
import { CurrentActor, CurrentUser, Ctx, type RequestContext } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { CheckoutService } from './checkout.service';
import { DisputesService } from './disputes.service';
import { PaymentProvidersService } from './payment-providers.service';
import { PaymentsService } from './payments.service';
import { ProductsService } from './products.service';
import { RefundsService } from './refunds.service';

const { monetization, admin, finance } = routes;

/** Shop, checkout and purchase history of the buyer (monetization). */
@Controller()
export class BillingController {
  constructor(
    private readonly products: ProductsService,
    private readonly checkouts: CheckoutService,
    private readonly payments: PaymentsService,
  ) {}

  @Route(monetization.listCoinPacks)
  listCoinPacks(@CurrentActor() actor: Actor, @Ctx() { countryCode, platform }: RequestContext) {
    return this.products.coinPacks(actor, { countryCode, platform });
  }

  @Route(monetization.listPlans)
  listPlans(
    @CurrentActor() actor: Actor,
    @Ctx() { countryCode, platform, locale }: RequestContext,
    @Input() { query }: RouteInput<typeof monetization.listPlans>,
  ) {
    return this.products.plans(actor, { countryCode, platform }, query.locale ?? locale);
  }

  @Route(monetization.createCoinCheckout, { keyStore: 'checkout_sessions' })
  createCoinCheckout(
    @CurrentUser() user: UserActor,
    @Ctx() { countryCode, platform }: RequestContext,
    @Input() { body }: RouteInput<typeof monetization.createCoinCheckout>,
  ) {
    return this.checkouts.coinCheckout(user, { countryCode, platform }, body);
  }

  @Route(monetization.getCheckout)
  getCheckout(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { params, query }: RouteInput<typeof monetization.getCheckout>,
  ) {
    return this.checkouts.state(user, params.checkoutId, query.locale ?? locale, (paymentId, language) =>
      this.payments.purchaseById(paymentId, language),
    );
  }

  @Route(monetization.listPayments)
  listPayments(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { query }: RouteInput<typeof monetization.listPayments>,
  ) {
    return this.payments.listMine(user.userId, query, locale);
  }

  @Route(monetization.getPayment)
  getPayment(
    @CurrentUser() user: UserActor,
    @Ctx() { locale }: RequestContext,
    @Input() { params, query }: RouteInput<typeof monetization.getPayment>,
  ) {
    return this.payments.getMine(user.userId, params.paymentId, query.locale ?? locale);
  }
}

/** Catalogue, prices, plans and payment providers of the owner (admin). */
@Controller()
export class BillingAdminController {
  constructor(
    private readonly products: ProductsService,
    private readonly providers: PaymentProvidersService,
  ) {}

  @Route(admin.listProducts)
  listProducts(@Input() { query }: RouteInput<typeof admin.listProducts>) {
    return this.products.adminProducts(query);
  }

  @Route(admin.createProduct)
  createProduct(@Input() { body }: RouteInput<typeof admin.createProduct>) {
    return this.products.createProduct(body);
  }

  @Route(admin.updateProduct)
  updateProduct(@Input() { params, body }: RouteInput<typeof admin.updateProduct>) {
    return this.products.updateProduct(params.productId, body);
  }

  @Route(admin.setProductStoreSkus)
  setProductStoreSkus(@Input() { params, body }: RouteInput<typeof admin.setProductStoreSkus>) {
    return this.products.setStoreSkus(params.productId, body);
  }

  @Route(admin.createProductPrice)
  createProductPrice(@Input() { params, body }: RouteInput<typeof admin.createProductPrice>) {
    return this.products.createPrice(params.productId, body);
  }

  @Route(admin.endProductPrice)
  endProductPrice(@Input() { params }: RouteInput<typeof admin.endProductPrice>) {
    return this.products.endPrice(params.productId, params.priceId);
  }

  @Route(admin.listPlans)
  listPlans() {
    return this.products.adminPlans();
  }

  @Route(admin.createPlan)
  createPlan(@Input() { body }: RouteInput<typeof admin.createPlan>) {
    return this.products.createPlan(body);
  }

  @Route(admin.updatePlan)
  updatePlan(@Input() { params, body }: RouteInput<typeof admin.updatePlan>) {
    return this.products.updatePlan(params.planId, body);
  }

  @Route(admin.listPaymentProviders)
  listPaymentProviders() {
    return this.providers.list();
  }

  @Route(admin.updatePaymentProvider)
  updatePaymentProvider(@Input() { params, body }: RouteInput<typeof admin.updatePaymentProvider>) {
    return this.providers.update(params.paymentProviderId, body);
  }

  @Route(admin.setPaymentRoutes)
  setPaymentRoutes(@Input() { params, body }: RouteInput<typeof admin.setPaymentRoutes>) {
    return this.providers.setRoutes(params.paymentProviderId, body);
  }
}

/** Payments, refunds and disputes for finance (A22, A23). */
@Controller()
export class BillingFinanceController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly refunds: RefundsService,
    private readonly disputes: DisputesService,
  ) {}

  @Route(finance.listPayments)
  listPayments(@Input() { query }: RouteInput<typeof finance.listPayments>) {
    return this.payments.list(query);
  }

  @Route(finance.getPayment)
  getPayment(@Input() { params }: RouteInput<typeof finance.getPayment>) {
    return this.payments.detail(params.paymentId);
  }

  @Route(finance.verifyPayment, { keyStore: 'row-state' })
  verifyPayment(@Input() { params }: RouteInput<typeof finance.verifyPayment>) {
    return this.payments.verify(params.paymentId);
  }

  @Route(finance.getRefundPreview)
  getRefundPreview(@Input() { params }: RouteInput<typeof finance.getRefundPreview>) {
    return this.refunds.preview(params.paymentId);
  }

  @Route(finance.refundPayment, { keyStore: 'staff_operations' })
  refundPayment(@Input() { params, body }: RouteInput<typeof finance.refundPayment>) {
    return this.refunds.refund(params.paymentId, body);
  }

  @Route(finance.listRefunds)
  listRefunds(@Input() { query }: RouteInput<typeof finance.listRefunds>) {
    return this.refunds.list(query);
  }

  @Route(finance.getRefund)
  getRefund(@Input() { params }: RouteInput<typeof finance.getRefund>) {
    return this.refunds.get(params.refundId);
  }

  @Route(finance.listDisputes)
  listDisputes(@Input() { query }: RouteInput<typeof finance.listDisputes>) {
    return this.disputes.list(query);
  }

  @Route(finance.recordDispute, { keyStore: 'staff_operations' })
  recordDispute(@Input() { params, body }: RouteInput<typeof finance.recordDispute>) {
    return this.disputes.record(params.paymentId, body);
  }

  @Route(finance.closeDispute, { keyStore: 'staff_operations' })
  closeDispute(@Input() { params, body }: RouteInput<typeof finance.closeDispute>) {
    return this.disputes.close(params.disputeId, body);
  }
}
