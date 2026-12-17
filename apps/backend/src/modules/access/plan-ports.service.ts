import type { Me } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { isoOrNull } from '../../kernel/util/time';
import type { DeviceLimitPort, PremiumStatePort } from '../auth/auth.types';
import { EntitlementsService } from './entitlements.service';

/** What lower modules ask about the plan of a person: signed-in devices (auth) and the account page (users). */
@Injectable()
export class PlanPorts implements DeviceLimitPort, PremiumStatePort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly entitlements: EntitlementsService,
  ) {}

  async maxDevices(userId: string): Promise<number> {
    return (await this.entitlements.effective(userId, this.clock.now())).benefits.maxDevices;
  }

  /** The running plan, otherwise the state in which the last one ended. */
  async stateOf(userId: string): Promise<Me['premium']> {
    const now = this.clock.now();
    const [live, last] = await Promise.all([
      this.prisma.entitlement.findFirst({
        where: { userId, state: { in: ['ACTIVE', 'GRACE'] }, accessUntil: { gt: now } },
        orderBy: { accessUntil: 'desc' },
      }),
      this.prisma.entitlement.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' } }),
    ]);
    if (live) return { isActive: true, state: live.state, accessUntil: isoOrNull(live.accessUntil) };
    if (!last) return { isActive: false, state: null, accessUntil: null };
    // Between the end of the access and the next run of the job the row still says ACTIVE.
    const isOver = last.state === 'ACTIVE' || last.state === 'GRACE';
    return { isActive: false, state: isOver ? 'EXPIRED' : last.state, accessUntil: null };
  }
}
