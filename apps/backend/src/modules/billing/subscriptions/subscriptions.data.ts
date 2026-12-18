import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { jsonFile } from '../../users/users.data';
import { UserDataContributors, type ExportFile, type UserDataContributor } from '../../users/users.types';
import { LIVE_SUBSCRIPTION, SubscriptionsService } from './subscriptions.service';

/**
 * Plans as personal data (BR-1430, BR-1432). The rows stay as evidence of the payments; erasing stops every renewal, so a
 * deleted account is never charged again.
 */
@Injectable()
export class SubscriptionsData implements UserDataContributor, OnModuleInit {
  readonly key = 'billing-plans';

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly exports: UserDataContributors,
  ) {}

  onModuleInit(): void {
    this.exports.register(this.key, this);
  }

  async *export(userId: string): AsyncGenerator<ExportFile> {
    const plans = await this.prisma.subscription.findMany({
      where: { userId },
      select: {
        id: true,
        provider: true,
        status: true,
        autoRenew: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        graceUntil: true,
        holdUntil: true,
        renewalAmountMinor: true,
        renewalCurrency: true,
        renewalTermsVersion: true,
        cancelReason: true,
        createdAt: true,
        plan: { select: { code: true, tier: true, period: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    yield jsonFile('billing/plans.json', plans);
  }

  async erase(tx: Tx, userId: string): Promise<void> {
    const renewing = await tx.subscription.findMany({
      where: { userId, provider: 'GATEWAY', autoRenew: true, status: { in: [...LIVE_SUBSCRIPTION] } },
      select: { id: true },
    });
    for (const { id } of renewing) {
      await this.subscriptions.lock(tx, id);
      const saved = await tx.subscription.update({
        where: { id },
        data: { autoRenew: false, nextChargeAt: null, nextPlanId: null, cancelReason: 'ACCOUNT_DELETED', version: { increment: 1 } },
        include: { plan: { include: { translations: true } } },
      });
      if (saved.status === 'ACTIVE') {
        await this.subscriptions.entitle(tx, saved, 'ACTIVE', 'AUTO_RENEW_OFF', null, { type: 'SYSTEM', id: null });
      }
    }
  }
}
