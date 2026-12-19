import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';
import { AccountsService } from '../auth/accounts.service';

/**
 * The reward country of an account (BR-217): whose limits apply. Set from the request at the first attempt and moved by
 * a request from another country at most once per `rewards.unlock.country_change_min_days`, so a VPN never brings a
 * larger limit. The columns belong to `auth`; this class keeps the rule.
 */
@Injectable()
export class RewardCountries {
  constructor(
    private readonly settings: SettingsService,
    private readonly accounts: AccountsService,
  ) {}

  of(db: Tx, userId: string): Promise<{ code: string | null; changedAt: Date | null }> {
    return this.accounts.rewardCountry(db, userId);
  }

  /** When an active account was made, read on `db` (the minimum age of BR-217). Null for any other account. */
  createdAt(db: Tx, userId: string): Promise<Date | null> {
    return this.accounts.activeSince(db, userId);
  }

  /** Inside the transaction of an attempt, under the lock of the reward counter. */
  async follow(tx: Tx, userId: string, requestCountry: string | null, at: Date): Promise<void> {
    if (requestCountry === null) return;
    const { code, changedAt } = await this.of(tx, userId);
    if (code === requestCountry) return;
    if (code !== null && changedAt !== null) {
      const minDays = await this.settings.getInTx(tx, 'rewards.unlock.country_change_min_days');
      if (at.getTime() - changedAt.getTime() < minDays * DAY) return;
    }
    await this.accounts.setRewardCountry(tx, userId, requestCountry, at);
  }
}
