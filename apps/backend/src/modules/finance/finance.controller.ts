import { routes } from '@platform/contracts';
import { Controller } from '@nestjs/common';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { ExpensesService } from './expenses.service';
import { OwnerReportsService } from './owner-reports.service';
import { RatesService } from './rates.service';
import { ReconciliationService } from './reconciliation.service';
import { WalletHealthService } from './wallet-health.service';

const { finance } = routes;

/**
 * Reports of the owner, booked costs, reconciliation and rates (W3-1). Settlements, imports and bank lines follow with
 * the import of provider and bank files; profitability and cash flow need those sources first.
 */
@Controller()
export class FinanceController {
  constructor(
    private readonly reports: OwnerReportsService,
    private readonly walletHealth: WalletHealthService,
    private readonly reconciliation: ReconciliationService,
    private readonly rates: RatesService,
    private readonly expenseRecords: ExpensesService,
  ) {}

  // ---- reports of the owner ----

  @Route(finance.getOwnerOverview)
  getOwnerOverview(@Input() { query }: RouteInput<typeof finance.getOwnerOverview>) {
    return this.reports.overview(query);
  }

  @Route(finance.getRevenue)
  getRevenue(@Input() { query }: RouteInput<typeof finance.getRevenue>) {
    return this.reports.revenue(query);
  }

  @Route(finance.getRevenueBreakdown)
  getRevenueBreakdown(@Input() { query }: RouteInput<typeof finance.getRevenueBreakdown>) {
    return this.reports.revenueBreakdown(query);
  }

  @Route(finance.getExpenses)
  getExpenses(@Input() { query }: RouteInput<typeof finance.getExpenses>) {
    return this.reports.expenses(query);
  }

  @Route(finance.getWalletHealth)
  getWalletHealth() {
    return this.walletHealth.health();
  }

  // ---- booked costs ----

  @Route(finance.listExpenseRecords)
  listExpenseRecords(@Input() { query }: RouteInput<typeof finance.listExpenseRecords>) {
    return this.expenseRecords.list(query);
  }

  @Route(finance.createExpenseRecord, { keyStore: 'staff_operations' })
  createExpenseRecord(@Input() { body }: RouteInput<typeof finance.createExpenseRecord>) {
    return this.expenseRecords.create(body);
  }

  @Route(finance.reverseExpenseRecord, { keyStore: 'staff_operations' })
  reverseExpenseRecord(@Input() { params, body }: RouteInput<typeof finance.reverseExpenseRecord>) {
    return this.expenseRecords.reverse(params.expenseId, body.reasonText);
  }

  // ---- reconciliation ----

  @Route(finance.listReconciliationRuns)
  listReconciliationRuns(@Input() { query }: RouteInput<typeof finance.listReconciliationRuns>) {
    return this.reconciliation.runs(query);
  }

  @Route(finance.startReconciliation, { keyStore: 'row-state' })
  startReconciliation(@Input() { body }: RouteInput<typeof finance.startReconciliation>) {
    return this.reconciliation.start(body);
  }

  @Route(finance.listReconciliationItems)
  listReconciliationItems(@Input() { query }: RouteInput<typeof finance.listReconciliationItems>) {
    return this.reconciliation.items(query);
  }

  @Route(finance.resolveReconciliationItem)
  resolveReconciliationItem(@Input() { params, body }: RouteInput<typeof finance.resolveReconciliationItem>) {
    return this.reconciliation.resolve(params.itemId, body);
  }

  // ---- rates ----

  @Route(finance.listTaxRates)
  listTaxRates() {
    return this.rates.taxRates();
  }

  @Route(finance.createTaxRate)
  createTaxRate(@Input() { body }: RouteInput<typeof finance.createTaxRate>) {
    return this.rates.createTaxRate(body);
  }

  @Route(finance.listFxRates)
  listFxRates(@Input() { query }: RouteInput<typeof finance.listFxRates>) {
    return this.rates.fxRates(query);
  }

  @Route(finance.createFxRate)
  createFxRate(@Input() { body }: RouteInput<typeof finance.createFxRate>) {
    return this.rates.createFxRate(body);
  }
}
