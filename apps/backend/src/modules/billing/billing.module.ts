import { Module, type OnModuleInit } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { UsersModule } from '../users/users.module';
import { WalletModule } from '../wallet/wallet.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { BillingAdminController, BillingController, BillingFinanceController } from './billing.controller';
import {
  CheckoutDueHandler,
  CheckoutPollHandler,
  ReceiptHandler,
  ReconcileHandler,
  RefundHandler,
  SyncHandler,
} from './billing.jobs';
import { BillingData } from './billing.data';
import { BillingMails } from './billing.mails';
import { BillingService } from './billing.service';
import { BillingWallet, FISCAL_RECEIPTS, PaymentAdapters, PlanFulfilments } from './billing.types';
import { CheckoutService } from './checkout.service';
import { DisputesService } from './disputes.service';
import { AwaitingFiscalService, FiscalReceiptsService } from './fiscal-receipts';
import { FreedomPayAdapter } from './freedompay.adapter';
import { GatewayHttp } from './gateway-http';
import { GatewayWebhookHandler } from './gateway-webhook.handler';
import { PaymentProvidersService } from './payment-providers.service';
import { PaymentsService } from './payments.service';
import { ProductsService } from './products.service';
import { PurchaseRules } from './purchase-rules.service';
import { RefundsService } from './refunds.service';
import { WalletBridge } from './wallet-bridge';

/**
 * Coin packs, prices, payment providers, hosted checkout, payments, refunds and disputes (layer 6, W2-3 part a). Plans
 * and renewals live in `subscriptions/`, which registers itself in PlanFulfilments.
 */
@Module({
  imports: [UsersModule, WalletModule, ApprovalsModule, WebhooksModule],
  controllers: [BillingController, BillingAdminController, BillingFinanceController],
  providers: [
    BillingData,
    BillingMails,
    BillingService,
    CheckoutDueHandler,
    CheckoutPollHandler,
    CheckoutService,
    DisputesService,
    FiscalReceiptsService,
    FreedomPayAdapter,
    GatewayHttp,
    GatewayWebhookHandler,
    PaymentAdapters,
    PaymentProvidersService,
    PaymentsService,
    PlanFulfilments,
    ProductsService,
    PurchaseRules,
    ReceiptHandler,
    ReconcileHandler,
    RefundHandler,
    RefundsService,
    SyncHandler,
    { provide: BillingWallet, useClass: WalletBridge },
    { provide: FISCAL_RECEIPTS, useClass: AwaitingFiscalService },
  ],
  exports: [BillingMails, BillingService, BillingWallet, CheckoutService, PaymentAdapters, PaymentProvidersService, PaymentsService, PlanFulfilments, ProductsService, PurchaseRules, RefundsService],
})
export class BillingModule implements OnModuleInit {
  constructor(
    private readonly adapters: PaymentAdapters,
    private readonly freedomPay: FreedomPayAdapter,
  ) {}

  onModuleInit(): void {
    this.adapters.register(this.freedomPay.adapterKey, this.freedomPay);
  }
}
