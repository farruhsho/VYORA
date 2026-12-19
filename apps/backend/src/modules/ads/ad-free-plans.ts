import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../kernel/settings/settings.service';
import type { Tx } from '../../prisma/prisma.service';
import { EntitlementsService } from '../access/entitlements.service';

/** What a plan says about ads (BR-501, BR-530 to BR-532), in one place for the offer, the eligibility and the start. */
@Injectable()
export class AdFreePlans {
  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly settings: SettingsService,
  ) {}

  /** A live plan without ads. */
  async isAdFree(userId: string, at: Date, tx?: Tx): Promise<boolean> {
    const plan = await this.entitlements.effective(userId, at, tx);
    return plan.accessUntil !== null && plan.benefits.adExperience === 'AD_FREE';
  }

  /** BR-532: such a plan shows no rewarded prompt either, unless the owner allows it (`ads.rewarded.allow_premium`). */
  async refusesRewarded(userId: string, at: Date, tx?: Tx): Promise<boolean> {
    if (!(await this.isAdFree(userId, at, tx))) return false;
    return !(await this.allowsRewarded(tx));
  }

  allowsRewarded(tx?: Tx): Promise<boolean> {
    return tx
      ? this.settings.getInTx(tx, 'ads.rewarded.allow_premium')
      : this.settings.get('ads.rewarded.allow_premium');
  }
}
