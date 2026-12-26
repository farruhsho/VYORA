import { financeRoutes } from '@platform/contracts/dist/routes/finance.routes';
import { apiFor } from '@/lib/api/client';

export const api = apiFor({ finance: financeRoutes });

/** Query keys of the finance screens; a refund or a check invalidates the whole group. */
export const financeKeys = {
  all: ['admin', 'finance'] as const,
  payments: ['admin', 'finance', 'payments'] as const,
  payment: (id: string) => ['admin', 'finance', 'payments', id] as const,
  refundPreview: (id: string) => ['admin', 'finance', 'payments', id, 'refund-preview'] as const,
  refunds: ['admin', 'finance', 'refunds'] as const,
  subscriptions: ['admin', 'finance', 'subscriptions'] as const,
  overview: ['admin', 'finance', 'overview'] as const,
  revenue: ['admin', 'finance', 'revenue'] as const,
  breakdown: ['admin', 'finance', 'revenue', 'breakdown'] as const,
  expenseReport: ['admin', 'finance', 'expense-report'] as const,
  expenseRecords: ['admin', 'finance', 'expense-records'] as const,
  reconciliationItems: ['admin', 'finance', 'reconciliation-items'] as const,
  reconciliationRuns: ['admin', 'finance', 'reconciliation-runs'] as const,
  walletHealth: ['admin', 'finance', 'wallet-health'] as const,
  taxRates: ['admin', 'finance', 'tax-rates'] as const,
  fxRates: ['admin', 'finance', 'fx-rates'] as const,
  approvals: ['admin', 'approvals'] as const,
};
