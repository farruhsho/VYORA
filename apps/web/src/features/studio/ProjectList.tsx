'use client';

import type { ProjectSummary } from '@platform/contracts';
import { studioRoutes } from '@platform/contracts/dist/routes/studio.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { PageHeader } from '@/components/shell/StaffShell';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';

const api = apiFor({ studio: studioRoutes });

type Gate = NonNullable<ProjectSummary['nextGate']>;
const GATE_VARIANT: Record<Gate['state'], BadgeVariant> = {
  NOT_REQUIRED: 'neutral',
  NOT_READY: 'neutral',
  READY: 'info',
  IN_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'danger',
  APPROVED: 'success',
  INVALIDATED: 'warning',
};

/** S01 as a table. The board and the filters belong to the Studio screens. */
export function ProjectList() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(['sort']);
  const sort = ['title', '-title', 'updatedAt'].find((value) => value === values.sort) as
    'title' | '-title' | 'updatedAt' | undefined;
  const pages = useCursorPages(values.sort);
  const query = useQuery({
    queryKey: ['studio', 'projects', sort, pages.cursor],
    queryFn: ({ signal }) => api.studio.listProjects({ query: { sort, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<ProjectSummary>[] = [
    {
      id: 'project',
      header: t('staff.project'),
      sortKey: 'title',
      cell: (row) => (
        <>
          <span className="type-title-sm" dir="auto">
            {row.title}
          </span>
          <span className="block text-caption text-fg-subtle">
            <bdi>{row.owner.displayName}</bdi>
          </span>
        </>
      ),
    },
    { id: 'stage', header: t('staff.stage'), cell: (row) => t(`staff.stage${row.column}`) },
    {
      id: 'progress',
      header: t('staff.progress'),
      align: 'end',
      cell: (row) =>
        row.targetEpisodeCount === null
          ? format.number(row.publishedEpisodeCount)
          : t('staff.progressValue', { done: row.publishedEpisodeCount, total: row.targetEpisodeCount }),
    },
    {
      id: 'gate',
      header: t('staff.nextGate'),
      cell: (row) =>
        row.nextGate && (
          <Badge variant={GATE_VARIANT[row.nextGate.state]} label={t(`staff.gate${row.nextGate.gate}`)} />
        ),
    },
    {
      id: 'budget',
      header: t('staff.budget'),
      align: 'end',
      cell: (row) =>
        row.budget
          ? t('staff.budgetValue', {
              spent: format.usdMicros(row.budget.spentMicrosUsd),
              limit: format.usdMicros(row.budget.limitMicrosUsd),
            })
          : t('staff.budgetNotSet'),
    },
    {
      id: 'blockers',
      header: t('staff.blockersTitle'),
      cell: (row) => (
        <span className={row.blockerCount > 0 ? 'text-warning' : 'text-fg-subtle'}>
          {t('staff.blockers', { n: row.blockerCount })}
        </span>
      ),
    },
    {
      id: 'updated',
      header: t('staff.updated'),
      sortKey: 'updatedAt',
      cell: (row) => format.relative(row.updatedAt),
    },
  ];
  return (
    <>
      <PageHeader title={t('staff.projectsTitle')} body={t('staff.projectsBody')} />
      <DataTable
        caption={t('staff.projectsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => row.title}
        sort={sort ?? '-updatedAt'}
        onSortChange={(next) => set({ sort: next === '-updatedAt' ? '' : next })}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{ title: t('staff.projectsEmptyTitle'), body: t('staff.projectsEmptyBody') }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(query.data?.nextCursor)}
            loading={query.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(query.data?.nextCursor)}
          />
        }
      />
    </>
  );
}
