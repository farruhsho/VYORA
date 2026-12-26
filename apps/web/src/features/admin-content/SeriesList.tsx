'use client';

import type { AdminSeriesListItem, ContentType, SeriesStatus } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, CardList, keys, LanguageList, SERIES_STATUSES, StateBadge, Thumb, useLabel } from './parts';

const TYPES: readonly ContentType[] = ['SERIES', 'FILM'];
const isStatus = (value: string): value is SeriesStatus => (SERIES_STATUSES as string[]).includes(value);
const isType = (value: string): value is ContentType => (TYPES as readonly string[]).includes(value);

/** A05: every series and film in every state, with search and filters in the address. */
export function SeriesList() {
  const { t, format } = useI18n();
  const label = useLabel();
  const router = useRouter();
  const { values, set } = useUrlFilters(['q', 'status', 'type', 'sort']);
  const pages = useCursorPages(JSON.stringify(values));
  const query = useQuery({
    queryKey: [...keys.series, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listSeries(
        {
          query: {
            q: values.q.trim() || undefined,
            status: isStatus(values.status) ? [values.status] : undefined,
            contentType: isType(values.type) ? values.type : undefined,
            sort: (values.sort || undefined) as never,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items;
  const filtered = Boolean(values.q || values.status || values.type);
  const open = (row: AdminSeriesListItem) => router.push(`/admin/series/${row.id}`);

  const columns: Column<AdminSeriesListItem>[] = [
    {
      id: 'title',
      header: t('content.title'),
      sortKey: 'title',
      width: '18rem',
      cell: (row) => (
        <span className="flex items-center gap-3">
          <Thumb url={row.poster?.url} alt="" />
          <bdi className="line-clamp-2">{row.title}</bdi>
        </span>
      ),
    },
    {
      id: 'type',
      header: t('content.type'),
      wide: true,
      cell: (row) => label('contentType', row.contentType),
    },
    {
      id: 'status',
      header: t('content.status'),
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <StateBadge group="seriesStatus" value={row.status} />
          {row.nextPublishAt && (
            <Badge
              variant="info"
              label={t('content.scheduledFor', { when: format.date(row.nextPublishAt, 'dateTime') })}
            />
          )}
        </span>
      ),
    },
    {
      id: 'episodes',
      header: t('content.episodesPublished'),
      align: 'end',
      cell: (row) =>
        t('content.publishedOfTotal', { published: row.publishedEpisodeCount, total: row.episodeCount }),
    },
    {
      id: 'languages',
      header: t('content.languages'),
      cell: (row) => <LanguageList codes={row.languages} />,
    },
    { id: 'rating', header: t('content.rating'), wide: true, cell: (row) => label('rating', row.rating) },
    {
      id: 'access',
      header: t('content.accessTier'),
      wide: true,
      cell: (row) => label('accessTier', row.accessTier),
    },
    {
      id: 'updated',
      header: t('content.updated'),
      sortKey: 'updatedAt',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.updatedAt, 'dateTime')}</span>,
    },
  ];

  const pager = (
    <CursorPager
      page={pages.page}
      hasPrevious={pages.hasPrevious}
      hasNext={Boolean(query.data?.nextCursor)}
      loading={query.isFetching}
      onPrevious={pages.previous}
      onNext={() => pages.next(query.data?.nextCursor)}
    />
  );

  return (
    <>
      <PageHeader title={t('content.seriesTitle')} body={t('content.seriesBody')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-80">
          <SearchBar placeholder={t('content.searchSeries')} value={values.q} onChange={(q) => set({ q })} />
        </div>
        <div className="w-full sm:w-48">
          <Select
            dense
            ariaLabel={t('content.status')}
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: `${t('content.status')}: ${t('content.any')}` },
              ...SERIES_STATUSES.map((value) => ({ value, label: label('seriesStatus', value) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            dense
            ariaLabel={t('content.type')}
            value={values.type}
            onChange={(type) => set({ type })}
            options={[
              { value: '', label: `${t('content.type')}: ${t('content.any')}` },
              ...TYPES.map((value) => ({ value, label: label('contentType', value) })),
            ]}
          />
        </div>
      </div>
      <div className={rows && rows.length > 0 ? 'hidden md:block' : undefined}>
        <DataTable
          caption={t('content.seriesTitle')}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          rowLabel={(row) => row.title}
          onRowOpen={open}
          sort={values.sort || '-updatedAt'}
          onSortChange={(sort) => set({ sort })}
          loading={query.isFetching}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          empty={{
            title: filtered ? t('content.seriesNoResultsTitle') : t('content.seriesEmptyTitle'),
            body: filtered ? t('content.seriesNoResultsBody') : t('content.seriesEmptyBody'),
            variant: filtered ? 'no-results' : 'first-use',
            action: filtered
              ? {
                  label: t('content.clearFilters'),
                  variant: 'secondary',
                  onClick: () => set({ q: '', status: '', type: '' }),
                }
              : undefined,
          }}
          footer={pager}
        />
      </div>
      <CardList
        rows={rows}
        rowKey={(row) => row.id}
        render={(row) => (
          <Link
            href={`/admin/series/${row.id}`}
            className="flex gap-3 rounded-card border border-line-subtle bg-surface-1 p-3 hover:bg-surface-2"
            data-testid="app-series-card"
          >
            <Thumb url={row.poster?.url} alt="" />
            <span className="grid min-w-0 flex-1 gap-1">
              <bdi className="line-clamp-2 text-label-lg">{row.title}</bdi>
              <span className="flex flex-wrap gap-1">
                <StateBadge group="seriesStatus" value={row.status} />
                <Badge variant="neutral" label={label('contentType', row.contentType)} />
                <Badge variant="neutral" label={label('rating', row.rating)} />
              </span>
              <span className="text-caption text-fg-muted">
                {t('content.publishedOfTotal', {
                  published: row.publishedEpisodeCount,
                  total: row.episodeCount,
                })}
                {row.languages.length > 0 && ' · '}
                <LanguageList codes={row.languages} />
              </span>
            </span>
          </Link>
        )}
      />
      {rows && rows.length > 0 && <div className="mt-3 md:hidden">{pager}</div>}
    </>
  );
}
