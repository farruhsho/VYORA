import { Module } from '@nestjs/common';
import { AccessModule } from '../../access/access.module';
import { UsersModule } from '../../users/users.module';
import { WebhooksModule } from '../../webhooks/webhooks.module';
import { BillingModule } from '../billing.module';
import { AppleRoots, AppleStoreClient } from '../stores/apple-store.client';
import { GooglePlayClient } from '../stores/google-play.client';
import { AppleStoreAdapter, GooglePlayAdapter, StoreAdaptersRegistration } from '../stores/store-adapters';
import { StorePurchasesController } from '../stores/store-purchases.controller';
import { StorePurchasesService } from '../stores/store-purchases.service';
import { AppStoreNotificationsHandler, GooglePlayNotificationsHandler } from '../stores/store-webhooks';
import { RenewalsService } from './renewals.service';
import { SubscriptionReads } from './subscription-reads.service';
import { SubscriptionsData } from './subscriptions.data';
import { SubscriptionsController } from './subscriptions.controller';
import { RenewDueHandler, RenewHandler } from './subscriptions.jobs';
import { SubscriptionsService } from './subscriptions.service';

/**
 * Web plans on a bank gateway: purchase, renewal, dunning, change of plan and cancellation (W2-3 part b). Also the
 * in-app purchases of the stores (../stores), which answer with the premium overview of this module.
 */
@Module({
  imports: [BillingModule, AccessModule, UsersModule, WebhooksModule],
  controllers: [SubscriptionsController, StorePurchasesController],
  providers: [
    RenewDueHandler,
    RenewHandler,
    RenewalsService,
    SubscriptionReads,
    SubscriptionsData,
    SubscriptionsService,
    // stores
    AppleRoots,
    AppleStoreClient,
    AppleStoreAdapter,
    GooglePlayClient,
    GooglePlayAdapter,
    StoreAdaptersRegistration,
    StorePurchasesService,
    AppStoreNotificationsHandler,
    GooglePlayNotificationsHandler,
  ],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
