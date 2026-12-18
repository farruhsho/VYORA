import { Module } from '@nestjs/common';
import { AccessModule } from '../../access/access.module';
import { UsersModule } from '../../users/users.module';
import { BillingModule } from '../billing.module';
import { RenewalsService } from './renewals.service';
import { SubscriptionReads } from './subscription-reads.service';
import { SubscriptionsData } from './subscriptions.data';
import { SubscriptionsController } from './subscriptions.controller';
import { RenewDueHandler, RenewHandler } from './subscriptions.jobs';
import { SubscriptionsService } from './subscriptions.service';

/** Web plans on a bank gateway: purchase, renewal, dunning, change of plan and cancellation (W2-3 part b). */
@Module({
  imports: [BillingModule, AccessModule, UsersModule],
  controllers: [SubscriptionsController],
  providers: [RenewDueHandler, RenewHandler, RenewalsService, SubscriptionReads, SubscriptionsData, SubscriptionsService],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
