import type { FinanceReconciliationRun, FinanceWalletHealth } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { ReconciliationRun } from '@prisma/client';
import { Clock } from '../../kernel/clock/clock';
import { DAY, addMs, iso, isoOrNull } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { DirectoryService } from '../users/directory.service';

export const runView = (run: ReconciliationRun): FinanceReconciliationRun => ({
  id: run.id,
  kind: run.kind,
  periodStart: isoOrNull(run.periodStart),
  periodEnd: isoOrNull(run.periodEnd),
  status: run.status,
  checkedCount: run.checkedCount,
  mismatchCount: run.mismatchCount,
  startedAt: iso(run.startedAt),
  finishedAt: isoOrNull(run.finishedAt),
});

/** Coins the platform owes, debt, mismatches and frozen wallets (A18, BR-358). Test lots are left out. */
@Injectable()
export class WalletHealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: DirectoryService,
    private readonly clock: Clock,
  ) {}

  async health(): Promise<FinanceWalletHealth> {
    const now = this.clock.now();
    const db = this.prisma;
    const [[lots], [debt], lastRun, openMismatches, frozen] = await Promise.all([
      this.prisma.replica.$queryRaw<{ purchased: bigint | null; liability: bigint | null; bonus: bigint | null; expiring: bigint | null }[]>`
        SELECT sum(remaining) FILTER (WHERE bucket = 'PURCHASED')::bigint AS purchased,
               sum(remaining::bigint * usd_unit_value_micros) FILTER (WHERE bucket = 'PURCHASED')::bigint AS liability,
               sum(remaining) FILTER (WHERE bucket = 'BONUS')::bigint AS bonus,
               sum(remaining) FILTER (WHERE bucket = 'BONUS' AND expires_at > ${now} AND expires_at <= ${addMs(now, 30 * DAY)})::bigint AS expiring
        FROM coin_lots WHERE remaining > 0 AND NOT is_test`,
      this.prisma.replica.$queryRaw<{ debt: bigint | null }[]>`
        SELECT sum(w.coin_debt)::bigint AS debt FROM coin_wallets w
        JOIN users u ON u.id = w.user_id WHERE NOT u.is_test_account`,
      db.reconciliationRun.findFirst({
        where: { kind: { in: ['WALLET_HOURLY', 'WALLET_NIGHTLY'] } },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      }),
      db.reconciliationItem.count({ where: { status: 'OPEN' } }),
      db.coinWallet.findMany({
        where: { status: 'FROZEN' },
        orderBy: [{ frozenAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: { userId: true, frozenReason: true, frozenAt: true, updatedAt: true },
      }),
    ]);
    const users = await this.directory.refs(frozen.map((wallet) => wallet.userId));
    return {
      asOf: iso(now),
      purchasedOutstanding: Number(lots?.purchased ?? 0),
      purchasedLiabilityMicrosUsd: Number(lots?.liability ?? 0),
      bonusOutstanding: Number(lots?.bonus ?? 0),
      bonusExpiringSoon: Number(lots?.expiring ?? 0),
      totalDebt: Number(debt?.debt ?? 0),
      lastRun: lastRun ? runView(lastRun) : null,
      openMismatches,
      frozenWallets: frozen.map((wallet) => ({
        user: users.get(wallet.userId) ?? { id: wallet.userId, displayName: `#${wallet.userId.slice(-8)}`, isTestAccount: false },
        reason: wallet.frozenReason,
        frozenAt: iso(wallet.frozenAt ?? wallet.updatedAt),
      })),
    };
  }
}
