'use client';

import { useState } from 'react';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { PageHeader, StaffShell } from '@/components/shell/StaffShell';
import { AccountActions } from '@/components/shell/ViewerFrame';
import { ViewerShell } from '@/components/shell/ViewerShell';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { JobStatus } from '@/components/ui/JobStatus';
import { CursorPager } from '@/components/ui/Pagination';
import { StatCard } from '@/components/ui/StatCard';
import { Stepper } from '@/components/ui/Stepper';
import { ADMIN_NAV, VIEWER_EXTRA, VIEWER_FOOTER, VIEWER_TABS } from '@/config/nav';
import { useI18n } from '@/i18n/provider';
import { seriesCards } from './fixtures';
import { Row, Section } from './Section';
import type { KitText } from './strings';

export function Staff({ text }: { text: KitText }) {
  const { t, format } = useI18n();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(['2']));
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const rows = text.episodes.slice(0, 5).map((name, index) => ({
    id: String(index + 1),
    name,
    ok: index % 3 !== 1,
    minutes: 1.4 + index * 0.1,
    updated: `2026-12-${10 + index}T09:30:00.000Z`,
  }));
  if (sort.startsWith('-')) rows.reverse();

  return (
    <Section id="data" title={text.data}>
      <div className="grid gap-4 px-4 sm:grid-cols-2 md:px-8 lg:grid-cols-4">
        <StatCard
          label={text.statRevenue}
          value={format.money({ amountMinor: 1_245_000, currency: 'KGS' })}
          delta={{ value: format.percent(0.124, 1), direction: 'up', goodWhen: 'up', period: text.period }}
          sparkline={[3, 4, 3.6, 5, 5.4, 6.1, 7]}
          testData
        />
        <StatCard
          label={text.statViews}
          value={format.compact(184_200)}
          delta={{ value: format.percent(0.031, 1), direction: 'down', goodWhen: 'up', period: text.period }}
          sparkline={[7, 6.8, 7.2, 6.5, 6.6, 6.2, 6]}
          testData
        />
        <StatCard label={text.statErrors} value={format.percent(0.021, 1)} status="warning" testData />
        <StatCard label={text.statErrors} value="" loading />
      </div>
      <div className="min-w-0 px-4 md:px-8">
        <DataTable
          caption={text.table}
          rows={rows}
          rowKey={(row) => row.id}
          rowLabel={(row) => row.name}
          sort={sort}
          onSortChange={setSort}
          selected={selected}
          onSelectedChange={setSelected}
          bulkActions={[{ label: text.publish, size: 'sm' }]}
          onRowOpen={() => {}}
          columns={[
            { id: 'name', header: text.columns[0], sortKey: 'name', cell: (row) => row.name },
            {
              id: 'state',
              header: text.columns[1],
              cell: (row) => (
                <Badge
                  variant={row.ok ? 'success' : 'danger'}
                  label={t(row.ok ? 'common.stepDone' : 'common.stepFailed')}
                />
              ),
            },
            {
              id: 'minutes',
              header: text.columns[2],
              align: 'end',
              cell: (row) => format.number(row.minutes),
            },
            { id: 'updated', header: text.columns[3], cell: (row) => format.date(row.updated, 'dateTime') },
          ]}
          empty={{ title: t('staff.auditEmptyTitle'), body: t('staff.auditEmptyBody') }}
          footer={
            <CursorPager
              page={page}
              hasPrevious={page > 1}
              hasNext={page < 3}
              onPrevious={() => setPage(page - 1)}
              onNext={() => setPage(page + 1)}
            />
          }
        />
      </div>
      <div className="px-4 md:px-8">
        <Stepper
          label={text.table}
          steps={text.steps.map((label, index) => ({
            id: label,
            label,
            status: (['succeeded', 'succeeded', 'failed', 'running', 'pending'] as const)[index],
          }))}
          onSelect={() => {}}
        />
      </div>
      <Row>
        <JobStatus state="queued" />
        <JobStatus state="running" progress={0.62} />
        <JobStatus state="succeeded" />
        <JobStatus state="failed" attempt={{ n: 2, max: 3 }} />
      </Row>
      <div className="max-w-190 px-4 md:px-8">
        <Card title={text.series[0]} meta={<Badge variant="info" label={t('staff.stagePRODUCTION')} />}>
          <p className="text-body-md text-fg-muted">{text.confirmBody}</p>
        </Card>
      </div>
    </Section>
  );
}

/** Frames: the bars stay inside. Each shell follows the width of the window, as in the app. */
export function Shells({ text }: { text: KitText }) {
  const { t } = useI18n();
  const frame = 'mx-4 h-160 overflow-hidden rounded-dialog border border-line-subtle md:mx-8';
  return (
    <Section id="shells" title={text.shells}>
      <div className={frame} data-testid="viewer-shell">
        <ViewerShell
          contained
          tabs={VIEWER_TABS}
          extra={VIEWER_EXTRA}
          footer={VIEWER_FOOTER}
          path="/discover"
          dots={['/rewards']}
          actions={<AccountActions />}
        >
          <div className="grid grid-cols-3 gap-3 p-4 md:p-8 lg:grid-cols-5">
            {seriesCards(text).map((card) => (
              <SeriesPoster key={card.id} series={card} variant="grid" href="#shells" />
            ))}
          </div>
        </ViewerShell>
      </div>
      <div className={frame} data-testid="staff-shell">
        <StaffShell
          contained
          title={t('nav.admin')}
          home="#shells"
          groups={ADMIN_NAV}
          links={[{ href: '#shells', label: t('nav.studio') }]}
          path="/admin/audit"
          environment="STAGING"
          userName="Nadia Orlova"
          onSignOut={() => {}}
        >
          <PageHeader title={t('staff.auditTitle')} body={t('staff.auditBody')} />
        </StaffShell>
      </div>
    </Section>
  );
}
