import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../kernel/settings/settings.service';
import { DAY } from '../../kernel/util/time';
import type { Tx } from '../../prisma/prisma.service';

/**
 * The reward country of an account (BR-217): whose limits apply. Set from the request at the first attempt and moved by
 * a request from another country at most once per `rewards.unlock.country_change_min_days`, so a VPN never brings a
 * larger limit. `users` belongs to `auth`, which has no method for these two columns, nor a read of the account inside a
 * transaction, yet (change requests of W2-2); this class is the only place in `ads` that touches `users`.
 */
@Injectable()
export class RewardCountries {
  constructor(private readonly settings: SettingsService) {}

  async of(db: Tx, userId: string): Promise<{ code: string | null; changedAt: Date | null }> {
    const [row] = await db.$queryRaw<{ code: string | null; changedAt: Date | null }[]>`
      SELECT reward_country_code AS code, reward_country_changed_at AS "changedAt" FROM users WHERE id = ${userId}::uuid`;
    return row ?? { code: null, changedAt: null };
  }

  /** When an active account was made, read on `db` (the minimum age of BR-217). Null for any other account. */
  async createdAt(db: Tx, userId: string): Promise<Date | null> {
    const [row] = await db.$queryRaw<{ createdAt: Date }[]>`
      SELECT created_at AS "createdAt" FROM users WHERE id = ${userId}::uuid AND status = 'ACTIVE'`;
    return row?.createdAt ?? null;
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
    await tx.$executeRaw`
      UPDATE users SET reward_country_code = ${requestCountry}, reward_country_changed_at = ${at}::timestamptz
       WHERE id = ${userId}::uuid`;
  }
}
