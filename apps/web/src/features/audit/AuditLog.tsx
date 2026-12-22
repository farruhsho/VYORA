'use client';

import type { AdminAuditRecord } from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FormField, useField } from '@/components/ui/FormField';
import { fieldFrame } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { PageHeader } from '@/components/shell/StaffShell';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { AuditDetail } from './AuditDetail';
import { ChainStatus } from './ChainStatus';
import {
  ACTION_GROUPS,
  ENTITY_TYPES,
  RESULT,
  actionLabel,
  entityLabel,
  groupLabel,
  hasReason,
  isResult,
  reasonLine,
  rolesShort,
  shortId,
} from './labels';

const api = apiFor({ admin: adminRoutes });

const FILTERS = ['group', 'action', 'result', 'entityType', 'entityId', 'actorId', 'requestId', 'from', 'to'] as const;
type Filter = (typeof FILTERS)[number];
/** Filters behind "More filters": the panel opens by itself when a link carries one of them. */
const MORE: readonly Filter[] = ['action', 'entityType', 'entityId', 'actorId', 'requestId', 'from', 'to'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The API takes a person by full UUID only; the table shows the first 8 characters of it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The names the API accepts as a time zone (TimeZoneSchema). */
const ZONE = /^(UTC|[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+)$/;

/**
 * The zone of the browser, so "From" and "To" are the days of the person's own calendar: in Bishkek the 21st starts at
 * 18:00 UTC on the 20th. A name the API would refuse, and the server render, fall back to UTC days.
 */
function browserZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && ZONE.test(zone) ? zone : 'UTC';
}
const noSubscribe = () => () => {};

/**
 * The action filter of the API takes an exact key or a group that ends with a dot. A word without a dot, such as
 * `roles`, is read as a group, so the owner finds records without knowing the keys.
 */
function actionQuery(values: Record<Filter, string>): string | undefined {
  const typed = values.action.trim();
  if (typed) return typed.includes('.') ? typed : `${typed}.`;
  return values.group ? `${values.group}.` : undefined;
}

/** The known object types, plus one that a shared link carries and the list does not know yet. */
const entityTypeOptions = (current: string): readonly string[] =>
  current && !(ENTITY_TYPES as readonly string[]).includes(current) ? [...ENTITY_TYPES, current] : ENTITY_TYPES;

/** A31. Read only: the log has no edit and no delete anywhere in the product. */
export function AuditLog() {
  const { t, format } = useI18n();
  const e = useEconomyText();
  const { values, set } = useUrlFilters(FILTERS);
  const zone = useSyncExternalStore(noSubscribe, browserZone, () => 'UTC');
  const actorId = values.actorId.trim();
  const actorInvalid = actorId !== '' && !UUID.test(actorId);
  const from = DAY.test(values.from) ? values.from : undefined;
  const to = DAY.test(values.to) ? values.to : undefined;
  const pages = useCursorPages(JSON.stringify(values));
  const query = useQuery({
    queryKey: ['admin', 'audit', values, zone, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listAuditLogs(
        {
          query: {
            action: actionQuery(values),
            result: isResult(values.result) ? values.result : undefined,
            entityType: values.entityType || undefined,
            entityId: values.entityId.trim() || undefined,
            actorId: actorId && !actorInvalid ? actorId : undefined,
            requestId: values.requestId.trim() || undefined,
            from,
            to,
            timeZone: (from || to) && zone !== 'UTC' ? zone : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
    // A part of a person ID would only answer 400: the field says what is missing and the log keeps its rows.
    enabled: !actorInvalid,
  });
  const filtered = Object.values(values).some(Boolean);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(() => MORE.some((name) => values[name]));
  const zoneHelper =
    zone === 'UTC' ? t('staff.filterDaysUtc') : t('staff.filterDaysZone', { zone: zone.replaceAll('_', ' ') });
  const clearAll = () => set(Object.fromEntries(FILTERS.map((name) => [name, ''])));

  const who = (row: AdminAuditRecord) =>
    row.actor.displayName ?? (row.actor.type === 'SYSTEM' ? t('staff.systemActor') : row.actor.type);
  const what = (row: AdminAuditRecord) =>
    row.entityId
      ? `${entityLabel(t, row.entityType)} ${shortId(row.entityId)}`
      : entityLabel(t, row.entityType);

  const columns: Column<AdminAuditRecord>[] = [
    {
      id: 'time',
      header: t('staff.time'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.occurredAt, 'dateTime')}</span>,
    },
    {
      id: 'actor',
      header: t('staff.actor'),
      width: '12rem',
      cell: (row) => (
        <>
          <bdi>{who(row)}</bdi>
          {row.actor.roles.length > 0 && (
            <span className="block text-caption text-fg-subtle">{rolesShort(t, row.actor.roles)}</span>
          )}
        </>
      ),
    },
    {
      id: 'action',
      header: t('staff.action'),
      cell: (row) => (
        <>
          <span className="block">{actionLabel(t, row.action)}</span>
          <span className="type-mono-md block text-caption text-fg-subtle">{row.action}</span>
        </>
      ),
    },
    {
      id: 'entity',
      header: t('staff.entity'),
      cell: (row) => <span title={row.entityId ?? undefined}>{what(row)}</span>,
    },
    {
      id: 'result',
      header: t('staff.result'),
      width: '8rem',
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={RESULT[row.result].variant} label={t(RESULT[row.result].text)} />
          {row.flagged && <Badge variant="warning" label={t('staff.selfApproved')} />}
        </span>
      ),
    },
    {
      id: 'reason',
      header: t('staff.reason'),
      width: '14rem',
      // Most records need no reason: an empty cell instead of "None" on every row.
      cell: (row) =>
        hasReason(row) ? reasonLine(e, row) : <span className="sr-only">{t('common.none')}</span>,
    },
  ];

  const card = (row: AdminAuditRecord) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">{actionLabel(t, row.action)}</span>
        <Badge variant={RESULT[row.result].variant} label={t(RESULT[row.result].text)} />
      </span>
      <span className="text-body-sm text-fg-muted">
        <bdi>{who(row)}</bdi>
        {' · '}
        {what(row)}
      </span>
      <span className="type-mono-md text-caption text-fg-subtle">
        {format.date(row.occurredAt, 'dateTime')}
      </span>
    </span>
  );

  return (
    <>
      <PageHeader title={t('staff.auditTitle')} body={t('staff.auditBody')} actions={<ChainStatus />} />
      <div className="mb-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-64">
            <Select
              ariaLabel={t('staff.filterGroup')}
              value={values.group}
              onChange={(group) => set({ group, action: '' })}
              options={[
                { value: '', label: t('staff.filterGroupAll') },
                ...ACTION_GROUPS.map((group) => ({ value: group, label: groupLabel(t, group) })),
              ]}
              testId="app-audit-group"
            />
          </div>
          <div className="w-full sm:w-56">
            <Select
              ariaLabel={t('staff.filterResult')}
              value={values.result}
              onChange={(result) => set({ result })}
              options={[
                { value: '', label: t('staff.anyResult') },
                ...Object.entries(RESULT).map(([value, { text }]) => ({ value, label: t(text) })),
              ]}
            />
          </div>
          <Button
            variant="ghost"
            iconStart={SlidersHorizontal}
            label={t('staff.moreFilters')}
            onClick={() => setMore(!more)}
          />
          {filtered && <Button variant="ghost" label={t('staff.clearFilters')} onClick={clearAll} />}
        </div>
        {more && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="app-audit-more">
            <FormField label={t('staff.filterActionExact')}>
              <SearchBar
                variant="filter"
                placeholder={t('staff.filterActionExactHint')}
                value={values.action}
                // A typed action replaces the area, so the area select never shows a filter that is not applied.
                onChange={(action) => set(action.trim() ? { action, group: '' } : { action })}
              />
            </FormField>
            <FormField label={t('staff.filterEntityType')}>
              <Select
                value={values.entityType}
                onChange={(entityType) => set({ entityType })}
                options={[
                  { value: '', label: t('staff.filterEntityTypeAll') },
                  ...entityTypeOptions(values.entityType).map((type) => ({ value: type, label: entityLabel(t, type) })),
                ]}
              />
            </FormField>
            <FormField label={t('staff.filterEntityId')}>
              <SearchBar
                variant="filter"
                placeholder={t('staff.filterEntityId')}
                value={values.entityId}
                onChange={(entityId) => set({ entityId })}
              />
            </FormField>
            <FormField
              label={t('staff.filterActorId')}
              helper={t('staff.filterActorIdHelper')}
              error={actorInvalid ? t('staff.filterActorIdInvalid') : undefined}
            >
              <SearchBar
                variant="filter"
                placeholder={t('staff.filterActorId')}
                value={values.actorId}
                onChange={(actorId) => set({ actorId })}
              />
            </FormField>
            <FormField label={t('staff.filterRequestId')}>
              <SearchBar
                variant="filter"
                placeholder={t('staff.filterRequestId')}
                value={values.requestId}
                onChange={(requestId) => set({ requestId })}
              />
            </FormField>
            <DateFilter
              label={t('staff.filterFrom')}
              helper={zoneHelper}
              value={values.from}
              onChange={(next) => set({ from: next })}
            />
            <DateFilter
              label={t('staff.filterTo')}
              helper={zoneHelper}
              value={values.to}
              onChange={(next) => set({ to: next })}
            />
          </div>
        )}
      </div>
      <DataTable
        caption={t('staff.auditTitle')}
        columns={columns}
        // A link that opens with half a person ID has no earlier rows to keep: an empty table that says why.
        rows={query.data?.items ?? (actorInvalid ? [] : undefined)}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${actionLabel(t, row.action)} ${row.seq}`}
        onRowOpen={(row) => setOpen(row.id)}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: actorInvalid ? t('staff.filterActorIdInvalidTitle') : t('staff.auditEmptyTitle'),
          body: actorInvalid ? t('staff.filterActorIdInvalid') : t('staff.auditEmptyBody'),
          variant: 'no-results',
          action: filtered
            ? { label: t('staff.clearFilters'), variant: 'secondary', onClick: clearAll }
            : undefined,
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
      <AuditDetail id={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** A day as `2026-12-18`. The API reads it in the zone the query names, so the helper says which calendar it is. */
function DateFilter({
  label,
  helper,
  value,
  onChange,
}: {
  label: string;
  helper: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <FormField label={label} helper={helper}>
      <DateInput value={value} onChange={onChange} />
    </FormField>
  );
}

function DateInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const field = useField();
  return (
    <div className={`${fieldFrame(false, false)} min-h-11`}>
      <input
        id={field.id}
        type="date"
        value={value}
        max="9999-12-31"
        onChange={(event) => onChange(event.target.value)}
        className="h-full w-full min-w-0 bg-transparent py-2 text-(--vy-input-fg) outline-none"
      />
    </div>
  );
}
