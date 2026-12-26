'use client';

import type { AdminEpisodeListItem, EpisodeStatus, VideoAssetStatus } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import {
  api,
  CardList,
  episodeCode,
  EPISODE_STATUSES,
  keys,
  LanguageList,
  PROCESSING_STATES,
  shortLanguages,
  StateBadge,
  useLabel,
  wholeSeconds,
} from './parts';

const isStatus = (value: string): value is EpisodeStatus => (EPISODE_STATUSES as string[]).includes(value);
const isProcessing = (value: string): value is VideoAssetStatus =>
  (PROCESSING_STATES as string[]).includes(value);

/** A06: episodes and trailers in every state, with their encode, checks and language tracks. */
export function EpisodeList() {
  const { t, format } = useI18n();
  const label = useLabel();
  const router = useRouter();
  const { values, set } = useUrlFilters(['q', 'seriesId', 'status', 'processing', 'sort']);
  const pages = useCursorPages(JSON.stringify(values));
  const query = useQuery({
    queryKey: [...keys.episodes, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listEpisodes(
        {
          query: {
            q: values.q.trim() || undefined,
            seriesId: values.seriesId || undefined,
            status: isStatus(values.status) ? [values.status] : undefined,
            processing: isProcessing(values.processing) ? [values.processing] : undefined,
            sort: (values.sort || undefined) as never,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items;
  const filtered = Boolean(values.q || values.status || values.processing || values.seriesId);
  const seriesTitle = values.seriesId ? rows?.[0]?.seriesTitle : undefined;

  const columns: Column<AdminEpisodeListItem>[] = [
    {
      id: 'episode',
      header: t('content.episode'),
      width: '16rem',
      cell: (row) => (
        <span className="grid">
          <span className="type-mono-md text-fg-subtle">
            {row.kind === 'TRAILER' ? t('content.trailer') : episodeCode(row)}
          </span>
          <bdi className="line-clamp-1">{row.title}</bdi>
        </span>
      ),
    },
    {
      id: 'series',
      header: t('content.series'),
      cell: (row) => (
        <Link className="text-link underline-offset-4 hover:underline" href={`/admin/series/${row.seriesId}`}>
          <bdi>{row.seriesTitle}</bdi>
        </Link>
      ),
    },
    {
      id: 'status',
      header: t('content.status'),
      cell: (row) => <StateBadge group="episodeStatus" value={row.status} />,
    },
    {
      id: 'processing',
      header: t('content.processing'),
      cell: (row) =>
        row.processing ? <StateBadge group="processing" value={row.processing} /> : t('content.noVideo'),
    },
    {
      id: 'qc',
      header: t('content.qc'),
      wide: true,
      cell: (row) => (row.qcResult ? <StateBadge group="qc" value={row.qcResult} /> : null),
    },
    {
      id: 'audio',
      header: t('content.audio'),
      wide: true,
      cell: (row) => <LanguageList codes={row.audioLanguages} />,
    },
    {
      id: 'subtitles',
      header: t('content.subtitles'),
      wide: true,
      cell: (row) => <LanguageList codes={row.subtitleLanguages} />,
    },
    {
      id: 'access',
      header: t('content.access'),
      cell: (row) => label('effectiveAccess', row.access.effectiveAccess),
    },
    {
      id: 'duration',
      header: t('content.duration'),
      wide: true,
      align: 'end',
      cell: (row) => (row.durationMs ? format.duration(wholeSeconds(row.durationMs)) : null),
    },
    {
      id: 'publish',
      header: t('content.publishedAt'),
      sortKey: 'publishAt',
      cell: (row) => {
        const when = row.publishedAt ?? row.publishAt;
        return when ? <span className="whitespace-nowrap">{format.date(when, 'dateTime')}</span> : null;
      },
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
      <PageHeader title={t('content.episodesTitle')} body={t('content.episodesBody')} />
      {values.seriesId && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge variant="info" label={t('content.ofSeries', { title: seriesTitle ?? values.seriesId })} />
          <Button
            size="sm"
            variant="ghost"
            iconStart={X}
            label={t('content.allSeries')}
            onClick={() => set({ seriesId: '' })}
          />
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-80">
          <SearchBar
            placeholder={t('content.searchEpisodes')}
            value={values.q}
            onChange={(q) => set({ q })}
          />
        </div>
        <div className="w-full sm:w-52">
          <Select
            dense
            ariaLabel={t('content.status')}
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: `${t('content.status')}: ${t('content.any')}` },
              ...EPISODE_STATUSES.map((value) => ({ value, label: label('episodeStatus', value) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-52">
          <Select
            dense
            ariaLabel={t('content.processing')}
            value={values.processing}
            onChange={(processing) => set({ processing })}
            options={[
              { value: '', label: `${t('content.processing')}: ${t('content.any')}` },
              ...PROCESSING_STATES.map((value) => ({ value, label: label('processing', value) })),
            ]}
          />
        </div>
      </div>
      <div className={rows && rows.length > 0 ? 'hidden md:block' : undefined}>
        <DataTable
          caption={t('content.episodesTitle')}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          rowLabel={(row) => `${row.seriesTitle} ${episodeCode(row)}`}
          onRowOpen={(row) => router.push(`/admin/episodes/${row.id}`)}
          sort={values.sort || '-updatedAt'}
          onSortChange={(sort) => set({ sort })}
          loading={query.isFetching}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          empty={{
            title: filtered ? t('content.episodesNoResultsTitle') : t('content.episodesEmptyTitle'),
            body: filtered ? t('content.episodesNoResultsBody') : t('content.episodesEmptyBody'),
            variant: filtered ? 'no-results' : 'first-use',
            action: filtered
              ? {
                  label: t('content.clearFilters'),
                  variant: 'secondary',
                  onClick: () => set({ q: '', status: '', processing: '', seriesId: '' }),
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
            href={`/admin/episodes/${row.id}`}
            className="grid gap-1 rounded-card border border-line-subtle bg-surface-1 p-3 hover:bg-surface-2"
            data-testid="app-episode-card"
          >
            <span className="text-caption text-fg-subtle">
              <bdi>{row.seriesTitle}</bdi> ·{' '}
              {row.kind === 'TRAILER' ? t('content.trailer') : episodeCode(row)}
            </span>
            <bdi className="line-clamp-2 text-label-lg">{row.title}</bdi>
            <span className="flex flex-wrap gap-1">
              <StateBadge group="episodeStatus" value={row.status} />
              {row.processing && <StateBadge group="processing" value={row.processing} />}
              {row.qcResult && <StateBadge group="qc" value={row.qcResult} />}
            </span>
            {(row.audioLanguages.length > 0 || row.subtitleLanguages.length > 0) && (
              <span className="text-caption text-fg-muted">
                {t('content.tracksLine', {
                  audio: shortLanguages(row.audioLanguages) || '—',
                  subtitles: shortLanguages(row.subtitleLanguages) || '—',
                })}
              </span>
            )}
          </Link>
        )}
      />
      {rows && rows.length > 0 && <div className="mt-3 md:hidden">{pager}</div>}
    </>
  );
}
