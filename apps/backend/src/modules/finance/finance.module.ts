import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { ExpensesService } from './expenses.service';
import { FinanceController } from './finance.controller';
import { FinanceData } from './finance.data';
import { OwnerReportsService } from './owner-reports.service';
import { RatesService } from './rates.service';
import { ReconciliationService } from './reconciliation.service';
import { WalletHealthService } from './wallet-health.service';

/** Money in, money out, money on the account: the owner's reports, costs, reconciliation and rates (W3-1). */
@Module({
  imports: [UsersModule],
  controllers: [FinanceController],
  providers: [FinanceData, OwnerReportsService, WalletHealthService, ReconciliationService, RatesService, ExpensesService],
  exports: [OwnerReportsService, WalletHealthService],
})
export class FinanceModule {}
