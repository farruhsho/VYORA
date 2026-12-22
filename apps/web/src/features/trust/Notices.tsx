'use client';

import type { CopyrightNotice, CopyrightNoticeStatus } from '@platform/contracts';
import { CopyrightNoticeStatusSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, trustKeys } from './api';
import { noticeStatusText } from './labels';

const FILTERS = ['status', 'due'] as const;

/** A17. Copyright notices with their deadlines (BR-1320, BR-1321). Deciding them waits for the founder's rules. */
export function Notices() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(FILTERS);
  const pages = useCursorPages(JSON.stringify(values));
  const [open, setOpen] = useState<CopyrightNotice | null>(null);
  const status = CopyrightNoticeStatusSchema.safeParse(values.status);
  const query = useQuery({
    queryKey: [...trustKeys.notices, values, pages.cursor],
    queryFn: ({ signal }) =>
      api.moderation.listNotices(
        {
          query: {
            status: status.success ? [status.data] : undefined,
            overdue: values.due === 'overdue' ? true : undefined,
            sort: '-receivedAt',
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const [now] = useState(Date.now);
  const filtered = Boolean(values.status || values.due);
  const clear = () => set({ status: '', due: '' });
  const late = (row: CopyrightNotice) =>
    row.actionDueAt !== null && row.actionedAt === null && Date.parse(row.actionDueAt) < now && waiting(row.status);
  const due = (row: CopyrightNotice) =>
    row.actionDueAt ? (
      <span className="grid gap-1">
        <span className={late(row) ? 'text-danger' : undefined}>{format.date(row.actionDueAt, 'dateTime')}</span>
        {late(row) && (
          <span>
            <Badge variant="danger" label={t('trust.overdue')} />
          </span>
        )}
      </span>
    ) : (
      t('trust.noticeIncomplete')
    );

  const columns: Column<CopyrightNotice>[] = [
    { id: 'reference', header: t('trust.reference'), mono: true, cell: (row) => row.reference },
    { id: 'claimant', header: t('trust.claimant'), cell: (row) => <bdi>{row.claimantName}</bdi> },
    {
      id: 'kind',
      header: t('trust.noticeKind'),
      cell: (row) => t(`trust.noticeKind_${row.kind}` as MessageKey),
    },
    {
      id: 'status',
      header: t('trust.status'),
      cell: (row) => <Badge variant={waiting(row.status) ? 'warning' : 'neutral'} label={noticeStatusText(t, row.status)} />,
    },
    {
      id: 'received',
      header: t('trust.received'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.receivedAt, 'dateTime')}</span>,
    },
    { id: 'due', header: t('trust.actionDue'), cell: due },
  ];

  const card = (row: CopyrightNotice) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-mono-md text-caption text-fg-muted">{row.reference}</span>
        <Badge variant={waiting(row.status) ? 'warning' : 'neutral'} label={noticeStatusText(t, row.status)} />
      </span>
      <bdi className="text-label-lg">{row.claimantName}</bdi>
      <span className="text-caption text-fg-muted">
        {t('trust.actionDue')}: {due(row)}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('trust.noticesTitle')} body={t('trust.noticesBody')} />
      <div className="mb-4">
        <Banner variant="info" body={t('trust.noticesAwaiting')} />
      </div>
      <div className="mb-4 grid gap-3 sm:flex sm:flex-wrap sm:items-center">
        <div className="sm:w-56">
          <Select
            dense
            ariaLabel={t('trust.status')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('trust.statusAll') },
              ...CopyrightNoticeStatusSchema.options.map((value) => ({ value, label: noticeStatusText(t, value) })),
            ]}
          />
        </div>
        <div className="sm:w-48">
          <Select
            dense
            ariaLabel={t('trust.actionDue')}
            value={values.due}
            onChange={(next) => set({ due: next })}
            options={[
              { value: '', label: t('trust.dueAny') },
              { value: 'overdue', label: t('trust.dueOverdue') },
            ]}
          />
        </div>
        {filtered && <Button variant="ghost" label={t('trust.clearFilters')} onClick={clear} />}
      </div>
      <DataTable
        caption={t('trust.noticesTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${row.reference}, ${row.claimantName}`}
        onRowOpen={setOpen}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t(filtered ? 'trust.queueEmptyFilteredTitle' : 'trust.noticesEmptyTitle'),
          body: t(filtered ? 'trust.queueEmptyFilteredBody' : 'trust.noticesEmptyBody'),
          variant: filtered ? 'no-results' : 'cleared',
          action: filtered ? { label: t('trust.clearFilters'), variant: 'secondary', onClick: clear } : undefined,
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
      {open && <NoticeDetail notice={open} onClose={() => setOpen(null)} />}
    </>
  );
}

const waiting = (status: CopyrightNoticeStatus) => status === 'RECEIVED' || status === 'VALID';

function NoticeDetail({ notice, onClose }: { notice: CopyrightNotice; onClose: () => void }) {
  const { t, format } = useI18n();
  const query = useQuery({
    queryKey: trustKeys.notice(notice.id),
    queryFn: ({ signal }) => api.moderation.getNotice({ params: { noticeId: notice.id } }, { signal }),
  });
  const detail = query.data;
  const yes = (value: boolean) => t(value ? 'trust.yes' : 'trust.no');
  return (
    <Sheet open onClose={onClose} variant="side" title={t('trust.noticeTitle', { reference: notice.reference })} testId="app-notice-detail">
      {query.isError && !detail ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !detail ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          <dt className="text-fg-muted">{t('trust.status')}</dt>
          <dd>{noticeStatusText(t, detail.status)}</dd>
          <dt className="text-fg-muted">{t('trust.claimant')}</dt>
          <dd>
            <bdi>{detail.claimantName}</bdi>
          </dd>
          <dt className="text-fg-muted">{t('trust.contactEmail')}</dt>
          <dd className="break-all">{detail.claimantEmail}</dd>
          <dt className="text-fg-muted">{t('trust.claimantContact')}</dt>
          <dd className="whitespace-pre-wrap">{detail.claimantContact ?? t('common.none')}</dd>
          <dt className="text-fg-muted">{t('trust.work')}</dt>
          <dd className="whitespace-pre-wrap">{detail.workDescription}</dd>
          <dt className="text-fg-muted">{t('trust.material')}</dt>
          <dd>
            <ul className="grid gap-1">
              {detail.targetUrls.map((url) => (
                <li key={url} className="break-all" dir="ltr">
                  {url}
                </li>
              ))}
            </ul>
          </dd>
          <dt className="text-fg-muted">{t('trust.signature')}</dt>
          <dd>{detail.signature || t('common.none')}</dd>
          <dt className="text-fg-muted">{t('trust.goodFaith')}</dt>
          <dd>{yes(detail.goodFaithStatement)}</dd>
          <dt className="text-fg-muted">{t('trust.accuracy')}</dt>
          <dd>{yes(detail.accuracyStatement)}</dd>
          <dt className="text-fg-muted">{t('trust.missing')}</dt>
          <dd>
            {detail.missing.length === 0
              ? t('trust.complete')
              : detail.missing.map((element) => t(`trust.element_${element}` as MessageKey)).join(', ')}
          </dd>
          <dt className="text-fg-muted">{t('trust.received')}</dt>
          <dd>{format.date(detail.receivedAt, 'dateTime')}</dd>
          <dt className="text-fg-muted">{t('trust.actionDue')}</dt>
          <dd>{detail.actionDueAt ? format.date(detail.actionDueAt, 'dateTime') : t('trust.noticeIncomplete')}</dd>
          <dt className="text-fg-muted">{t('trust.respondent')}</dt>
          <dd>{detail.respondent?.displayName ?? t('trust.respondentUnknown')}</dd>
          <dt className="text-fg-muted">{t('trust.retainUntil')}</dt>
          <dd>{format.date(detail.retainUntil, 'date')}</dd>
        </dl>
      )}
    </Sheet>
  );
}
