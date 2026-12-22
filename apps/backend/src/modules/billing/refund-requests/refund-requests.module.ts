import { Module } from '@nestjs/common';
import { ModerationModule } from '../../moderation/moderation.module';
import { UsersModule } from '../../users/users.module';
import { BillingModule } from '../billing.module';
import { RefundRequestsController } from './refund-requests.controller';
import { RefundRequestsService } from './refund-requests.service';

/** Refund requests that people sent as support tickets (W3-6). The refund itself is RefundsService of W2-3. */
@Module({
  imports: [BillingModule, ModerationModule, UsersModule],
  controllers: [RefundRequestsController],
  providers: [RefundRequestsService],
})
export class RefundRequestsModule {}
