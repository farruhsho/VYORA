'use client';

import type { FinanceSubscription } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { Section } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, financeKeys } from './api';
import { SUBSCRIPTION_STATUS_VARIANT, storeLabel, subscriptionStatusLabel } from './labels';

/** Subscribers of every store under the plans (ADM-013). Read only; shown to those who may read billing. */
export function Subscribers({ planLabel }: { planLabel: PlanLabel }) {
  const { can } = useSession();
  if (!can('finance.user_billing.read')) return null;
  return <SubscriberList planLabel={planLabel} />;
}

/** The plan's name as the plans list above shows it; undefined while that list has not loaded. */
type PlanLabel = (planId: string) => string | undefined;

function SubscriberList({ planLabel }: { planLabel: PlanLabel }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const pages = useCursorPages('subscribers');
  const query = useQuery({
    queryKey: [...financeKeys.subscriptions, pages.cursor],
    queryFn: ({ signal }) =>
      api.finance.listSubscriptions({ query: { includeTest: false, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const until = (row: FinanceSubscription) => format.date(row.currentPeriodEnd, 'date');
  // The plan's own name, never its internal code; the code only if the plan is missing from the list above.
  const plan = (row: FinanceSubscription) => planLabel(row.plan.id) ?? row.plan.code;
  const columns: Column<FinanceSubscription>[] = [
    { id: 'user', header: e('payUser'), cell: (row) => <bdi>{row.user.displayName}</bdi> },
    { id: 'plan', header: e('subPlan'), cell: plan },
    { id: 'provider', header: e('payProvider'), cell: (row) => storeLabel(e, row.provider) },
    { id: 'until', header: e('subUntil'), cell: until },
    {
      id: 'status',
      header: e('payStatus'),
      width: '9rem',
      cell: (row) => (
        <Badge
          variant={SUBSCRIPTION_STATUS_VARIANT[row.status]}
          label={subscriptionStatusLabel(e, row.status)}
        />
      ),
    },
  ];
  return (
    <Section id="subscribers" title={e('subscribersTitle')} body={e('subscribersBody')}>
      <DataTable
        caption={e('subscribersTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.user.displayName} ${plan(row)}`}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <bdi className="text-label-lg">{row.user.displayName}</bdi>
              <Badge
                variant={SUBSCRIPTION_STATUS_VARIANT[row.status]}
                label={subscriptionStatusLabel(e, row.status)}
              />
            </span>
            <span className="text-body-sm text-fg-muted">
              {plan(row)} · {storeLabel(e, row.provider)} · {e('subUntilShort', { date: until(row) })}
            </span>
          </span>
        )}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{ title: e('subscribersEmptyTitle'), body: e('subscribersEmptyBody'), variant: 'first-use' }}
        footer={
          pages.hasPrevious || query.data?.nextCursor ? (
            <CursorPager
              page={pages.page}
              hasPrevious={pages.hasPrevious}
              hasNext={Boolean(query.data?.nextCursor)}
              loading={query.isFetching}
              onPrevious={pages.previous}
              onNext={() => pages.next(query.data?.nextCursor)}
            />
          ) : undefined
        }
      />
    </Section>
  );
}
