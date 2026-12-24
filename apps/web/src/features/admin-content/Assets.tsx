'use client';

import type { MediaAssetSummary, MediaKind, MediaStatus, UploadSession } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Switch } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, CardList, keys, MEDIA_STATES, StateBadge, Thumb, useLabel, wholeSeconds } from './parts';

const KINDS: readonly MediaKind[] = [
  'VIDEO',
  'AUDIO',
  'IMAGE',
  'SUBTITLE',
  'DOCUMENT',
  'ARCHIVE',
  'JSON',
  'OTHER',
];
const isKind = (value: string): value is MediaKind => (KINDS as readonly string[]).includes(value);
const isStatus = (value: string): value is MediaStatus => (MEDIA_STATES as string[]).includes(value);

/** "12.4 MB" */
function useBytes() {
  const { format } = useI18n();
  return (bytes: number | null) => {
    if (bytes === null) return null;
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${format.number(value, { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
  };
}

/** Who may list their own uploads: the permissions of `media.listUploads` (FILE_WRITERS in media.routes.ts). */
const UPLOADERS = [
  'studio.project.edit',
  'content.edit',
  'brand.production.manage',
  'brand.corporate.edit',
  'marketing.campaign.edit',
] as const;

/** A15: stored files with their validation, malware scan and rights, and the uploads that are not finished. */
export function Assets() {
  const { t } = useI18n();
  const { values, set } = useUrlFilters(['tab', 'q', 'kind', 'status', 'orphaned']);
  const { can } = useSession();
  // A reader of files only would get a refusal from the uploads route, so the tab is not offered to them.
  const uploads = can([...UPLOADERS]);
  const tab = uploads && values.tab === 'uploads' ? 'uploads' : 'files';
  return (
    <>
      <PageHeader title={t('content.assetsTitle')} body={t('content.assetsBody')} />
      <div className="mb-4 overflow-x-auto">
        <Tabs
          label={t('content.assetsTitle')}
          variant="pill"
          value={tab}
          onChange={(next) => set({ tab: next === 'files' ? '' : next })}
          items={[
            { id: 'files', label: t('content.tab_files') },
            ...(uploads ? [{ id: 'uploads', label: t('content.tab_uploads') }] : []),
          ]}
        />
      </div>
      {tab === 'files' ? <Files values={values} set={set} /> : <Uploads />}
    </>
  );
}

function Files({
  values,
  set,
}: {
  values: Record<'q' | 'kind' | 'status' | 'orphaned', string>;
  set: (changes: Partial<Record<'q' | 'kind' | 'status' | 'orphaned', string>>) => void;
}) {
  const { t, format } = useI18n();
  const label = useLabel();
  const bytes = useBytes();
  const filters = { q: values.q, kind: values.kind, status: values.status, orphaned: values.orphaned };
  const pages = useCursorPages(JSON.stringify(filters));
  const query = useQuery({
    queryKey: [...keys.assets, filters, pages.cursor],
    queryFn: ({ signal }) =>
      api.media.listAssets(
        {
          query: {
            q: filters.q.trim() || undefined,
            kind: isKind(filters.kind) ? [filters.kind] : undefined,
            status: isStatus(filters.status) ? [filters.status] : undefined,
            orphaned: filters.orphaned === '1' ? true : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items;
  const filtered = Boolean(filters.q || filters.kind || filters.status || filters.orphaned);
  const size = (row: MediaAssetSummary) =>
    [
      row.width && row.height && `${row.width}×${row.height}`,
      row.durationMs && format.duration(wholeSeconds(row.durationMs)),
      bytes(row.sizeBytes),
    ]
      .filter(Boolean)
      .join(' · ');

  const columns: Column<MediaAssetSummary>[] = [
    {
      id: 'file',
      header: t('content.file'),
      width: '20rem',
      cell: (row) => (
        <span className="flex items-center gap-3">
          <Thumb url={row.thumbnailUrl} alt="" shape={row.kind === 'VIDEO' ? 'wide' : 'poster'} />
          <span className="min-w-0 break-all">
            {row.originalFilename ?? t('content.unnamedFile', { id: row.id.slice(0, 8) })}
          </span>
        </span>
      ),
    },
    { id: 'kind', header: t('content.kind'), cell: (row) => label('mediaKind', row.kind) },
    {
      id: 'status',
      header: t('content.status'),
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <StateBadge group="mediaStatus" value={row.status} />
          {row.isTest && <Badge variant="neutral" label={t('content.testFile')} />}
        </span>
      ),
    },
    { id: 'scan', header: t('content.scan'), cell: (row) => label('scan', row.scanStatus) },
    { id: 'rights', header: t('content.rights'), cell: (row) => label('rightsType', row.rightsType) },
    { id: 'size', header: t('content.size'), cell: (row) => size(row) },
    {
      id: 'created',
      header: t('content.created'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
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
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72">
          <SearchBar placeholder={t('content.searchFiles')} value={values.q} onChange={(q) => set({ q })} />
        </div>
        <div className="w-full sm:w-44">
          <Select
            dense
            ariaLabel={t('content.kind')}
            value={values.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { value: '', label: `${t('content.kind')}: ${t('content.any')}` },
              ...KINDS.map((value) => ({ value, label: label('mediaKind', value) })),
            ]}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            dense
            ariaLabel={t('content.status')}
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: `${t('content.status')}: ${t('content.any')}` },
              ...MEDIA_STATES.map((value) => ({ value, label: label('mediaStatus', value) })),
            ]}
          />
        </div>
        <Switch
          label={t('content.onlyUnused')}
          checked={values.orphaned === '1'}
          onChange={(on) => set({ orphaned: on ? '1' : '' })}
        />
      </div>
      <div className={rows && rows.length > 0 ? 'hidden md:block' : undefined}>
        <DataTable
          caption={t('content.tab_files')}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          rowLabel={(row) => row.originalFilename ?? t('content.unnamedFile', { id: row.id.slice(0, 8) })}
          loading={query.isFetching}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          empty={{
            title: filtered ? t('content.filesNoResultsTitle') : t('content.filesEmptyTitle'),
            body: filtered ? t('content.filesNoResultsBody') : t('content.filesEmptyBody'),
            variant: filtered ? 'no-results' : 'first-use',
            action: filtered
              ? {
                  label: t('content.clearFilters'),
                  variant: 'secondary',
                  onClick: () => set({ q: '', kind: '', status: '', orphaned: '' }),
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
          <div className="flex gap-3 rounded-card border border-line-subtle bg-surface-1 p-3">
            <Thumb url={row.thumbnailUrl} alt="" shape={row.kind === 'VIDEO' ? 'wide' : 'poster'} />
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="break-all text-label-md">
                {row.originalFilename ?? t('content.unnamedFile', { id: row.id.slice(0, 8) })}
              </span>
              <span className="flex flex-wrap gap-1">
                <Badge variant="neutral" label={label('mediaKind', row.kind)} />
                <StateBadge group="mediaStatus" value={row.status} />
              </span>
              <span className="text-caption text-fg-muted">{size(row)}</span>
            </div>
          </div>
        )}
      />
      {rows && rows.length > 0 && <div className="mt-3 md:hidden">{pager}</div>}
    </>
  );
}

/** The caller's own unfinished uploads: the API keeps them per person, to resume after a reload. */
function Uploads() {
  const { t, format } = useI18n();
  const label = useLabel();
  const bytes = useBytes();
  const pages = useCursorPages('uploads');
  const query = useQuery({
    queryKey: [...keys.assets, 'uploads', pages.cursor],
    queryFn: ({ signal }) => api.media.listUploads({ query: { cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<UploadSession>[] = [
    {
      id: 'file',
      header: t('content.file'),
      cell: (row) => <span className="break-all">{row.filename}</span>,
    },
    {
      id: 'status',
      header: t('content.status'),
      cell: (row) => <StateBadge group="mediaStatus" value={row.status} />,
    },
    { id: 'kind', header: t('content.kind'), cell: (row) => label('mediaKind', row.kind) },
    { id: 'size', header: t('content.size'), cell: (row) => bytes(row.sizeBytes) },
    {
      id: 'progress',
      header: t('content.progress'),
      align: 'end',
      cell: (row) => t('content.partsOf', { done: row.uploadedParts.length, total: row.partCount }),
    },
    {
      id: 'expires',
      header: t('content.expires'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.expiresAt, 'dateTime')}</span>,
    },
  ];
  return (
    <DataTable
      caption={t('content.tab_uploads')}
      columns={columns}
      rows={query.data?.items}
      rowKey={(row) => row.uploadId}
      rowLabel={(row) => row.filename}
      loading={query.isFetching}
      error={query.isError ? query.error : undefined}
      onRetry={() => void query.refetch()}
      empty={{
        title: t('content.uploadsEmptyTitle'),
        body: t('content.uploadsEmptyBody'),
        variant: 'cleared',
      }}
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
  );
}
