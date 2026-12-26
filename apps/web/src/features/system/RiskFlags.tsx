'use client';

import type { RiskFlagDetail, RiskFlagKind, RiskFlagStatus, RiskFlagSummary } from '@platform/contracts';
import { RiskFlagKindSchema, RiskFlagStatusSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { newId } from '@/lib/utils/id';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, systemKeys } from './api';
import { FLAG_VARIANT, Facts, NoteDialog, shortId, word } from './labels';
import type { SystemText } from './text';
import { useSystemText } from './useSystemText';

export const RISK_FILTERS = ['kind', 'status'] as const;
type Filter = (typeof RISK_FILTERS)[number];
const DAY_MS = 86_400_000;

const isKind = (value: string): value is RiskFlagKind =>
  (RiskFlagKindSchema.options as readonly string[]).includes(value);
const isStatus = (value: string): value is RiskFlagStatus =>
  (RiskFlagStatusSchema.options as readonly string[]).includes(value);

/** A45 risk flags: the review queue of the abuse rules. Deciding needs `security.risk.decide`. */
export function RiskFlags({
  values,
  set,
}: {
  values: Record<Filter, string>;
  set: (changes: Partial<Record<Filter, string>>) => void;
}) {
  const s = useSystemText();
  const { format } = useI18n();
  const filters = { kind: values.kind, status: values.status };
  const pages = useCursorPages(JSON.stringify(filters));
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...systemKeys.risk, filters, pages.cursor],
    queryFn: ({ signal }) =>
      api.security.listRiskFlags(
        {
          query: {
            kind: isKind(values.kind) ? [values.kind] : undefined,
            status: isStatus(values.status) ? [values.status] : undefined,
            cursor: pages.cursor,
          },
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const filtered = RISK_FILTERS.some((name) => values[name]);
  const clearAll = () => set({ kind: '', status: '' });
  const who = (row: RiskFlagSummary) =>
    row.user?.displayName ?? (row.deviceId ? `${s('device')} ${shortId(row.deviceId)}` : '—');

  const columns: Column<RiskFlagSummary>[] = [
    {
      id: 'raised',
      header: s('raised'),
      mono: true,
      width: '11rem',
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    { id: 'kind', header: s('kind'), cell: (row) => word(s, 'kind_', row.kind) },
    { id: 'who', header: s('person'), cell: (row) => <bdi>{who(row)}</bdi> },
    {
      id: 'score',
      header: s('score'),
      align: 'end',
      width: '6rem',
      cell: (row) => <span className="tabular-nums">{row.score ?? '—'}</span>,
    },
    {
      id: 'status',
      header: s('status'),
      width: '9rem',
      cell: (row) => <Badge variant={FLAG_VARIANT[row.status]} label={word(s, 'flag_', row.status)} />,
    },
  ];

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={s('kind')}>
          <Select
            value={values.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { value: '', label: s('anyKind') },
              ...RiskFlagKindSchema.options.map((value: RiskFlagKind) => ({ value, label: word(s, 'kind_', value) })),
            ]}
          />
        </FormField>
        <FormField label={s('status')}>
          <Select
            value={values.status}
            onChange={(status) => set({ status })}
            options={[
              { value: '', label: s('anyStatus') },
              ...RiskFlagStatusSchema.options.map((value: RiskFlagStatus) => ({
                value,
                label: word(s, 'flag_', value),
              })),
            ]}
            testId="app-risk-status"
          />
        </FormField>
        {filtered && (
          <div className="flex items-end">
            <Button variant="ghost" label={s('clearFilters')} onClick={clearAll} />
          </div>
        )}
      </div>
      <DataTable
        caption={s('tabRisk')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${word(s, 'kind_', row.kind)} ${who(row)}`}
        onRowOpen={(row) => setOpen(row.id)}
        renderCard={(row) => (
          <span className="grid gap-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label-lg">{word(s, 'kind_', row.kind)}</span>
              <Badge variant={FLAG_VARIANT[row.status]} label={word(s, 'flag_', row.status)} />
            </span>
            <span className="text-body-sm text-fg-muted">
              <bdi>{who(row)}</bdi>
              {row.score === null ? '' : ` · ${s('score')} ${row.score}`}
            </span>
            <span className="text-caption text-fg-subtle">{format.date(row.createdAt, 'dateTime')}</span>
          </span>
        )}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={
          filtered
            ? {
                title: s('riskEmptyTitle'),
                body: s('riskEmptyBody'),
                variant: 'no-results',
                action: { label: s('clearFilters'), variant: 'secondary', onClick: clearAll },
              }
            : { title: s('riskEmptyTitle'), body: s('riskEmptyBody'), variant: 'first-use' }
        }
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
      {open && <RiskFlagSheet id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** `HOLD_SET:<iso>` and the other stable codes of the server, in words. */
function timelineText(s: SystemText, text: string, date: (iso: string) => string): string {
  const at = text.indexOf(':');
  const code = at < 0 ? text : text.slice(0, at);
  const value = at < 0 ? '' : text.slice(at + 1);
  if (code === 'HOLD_SET' && value) return s('timeline_HOLD_SET', { until: date(value) });
  return word(s, 'timeline_', text);
}

/** The stored value of a signal in words: rules, stages and yes/no are codes of the server; dates are shown as dates. */
function signalText(s: SystemText, signal: RiskFlagDetail['signals'][number], date: (iso: string) => string): string {
  if (signal.points !== null) return s('riskPoints', { n: signal.points });
  const detail = signal.detail;
  if (detail === null) return '—';
  if (signal.code === 'rule') return word(s, 'rule_', detail.replaceAll('.', '_'));
  if (signal.code === 'stage') return word(s, 'stage_', detail);
  if (detail === 'true') return s('yes');
  if (detail === 'false') return s('no');
  if (signal.code === 'blockedUntil' && !Number.isNaN(Date.parse(detail))) return date(detail);
  return detail;
}

/** A hold whose date has passed blocks nothing: `RiskService` leaves the old date in place when its block ends. */
const holdActive = (until: string | null | undefined): until is string =>
  typeof until === 'string' && Date.parse(until) > Date.now();

function RiskFlagSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useSystemText();
  const { format } = useI18n();
  const { can } = useSession();
  const [action, setAction] = useState<'CONFIRMED' | 'CLEARED' | 'hold' | 'unhold' | null>(null);
  const query = useQuery({
    queryKey: systemKeys.riskFlag(id),
    queryFn: ({ signal }) => api.security.getRiskFlag({ params: { flagId: id } }, { signal }),
  });
  const flag = query.data;
  const mayDecide = can('security.risk.decide');
  const date = (value: string) => format.date(value, 'dateTime');
  return (
    <Sheet open onClose={onClose} variant="side" title={s('riskDetail')} testId="app-risk-detail">
      {query.isError && !flag ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !flag ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <div className="grid gap-6">
          <Facts
            rows={[
              [s('kind'), word(s, 'kind_', flag.kind)],
              [s('status'), <Badge key="status" variant={FLAG_VARIANT[flag.status]} label={word(s, 'flag_', flag.status)} />],
              [s('person'), flag.user?.displayName ?? '—'],
              [s('score'), flag.score ?? '—'],
              [s('raised'), date(flag.createdAt)],
              [s('riskReversible'), format.number(flag.reversibleRewardCoins)],
              ...(flag.resolution
                ? ([
                    [s('riskResolution'), flag.resolution],
                    [
                      s('riskResolvedBy', { name: flag.resolvedBy?.displayName ?? '—' }),
                      flag.resolvedAt ? date(flag.resolvedAt) : '—',
                    ],
                  ] as const)
                : []),
            ]}
          />
          <section className="grid gap-2">
            <h3 className="text-label-lg">{s('riskSignals')}</h3>
            <ul className="grid gap-1" data-testid="app-risk-signals">
              {flag.signals.map((signal) => (
                <li key={signal.code} className="flex flex-wrap justify-between gap-2 text-body-md">
                  <span>{word(s, 'signal_', signal.code)}</span>
                  <span className="type-mono-md text-fg-muted">
                    {signalText(s, signal, date)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="grid gap-2">
            <h3 className="text-label-lg">{s('riskDevice')}</h3>
            {flag.device ? (
              <Facts
                rows={[
                  [s('device'), <span key="device" title={flag.device.id}>{`${flag.device.platform} · ${shortId(flag.device.id)}`}</span>],
                  [s('riskDeviceScore'), flag.device.riskScore],
                  [s('riskAccounts'), format.number(flag.device.accountCount)],
                  [
                    s('riskHold'),
                    holdActive(flag.device.rewardsBlockedUntil) ? date(flag.device.rewardsBlockedUntil) : s('riskHoldNone'),
                  ],
                ]}
              />
            ) : (
              <p className="text-body-md text-fg-muted">{s('riskDeviceNone')}</p>
            )}
          </section>
          <section className="grid gap-2">
            <h3 className="text-label-lg">{s('riskTimeline')}</h3>
            <ol className="grid gap-1">
              {flag.timeline.map((step, index) => (
                <li key={`${step.at}-${index}`} className="flex flex-wrap justify-between gap-2 text-body-md">
                  <span>{timelineText(s, step.text, date)}</span>
                  <span className="type-mono-md text-caption text-fg-subtle">{date(step.at)}</span>
                </li>
              ))}
            </ol>
          </section>
          {flag.status === 'OPEN' &&
            (mayDecide ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="danger" label={s('confirmFlag')} onClick={() => setAction('CONFIRMED')} />
                <Button variant="secondary" label={s('clearFlag')} onClick={() => setAction('CLEARED')} />
                {flag.device && (
                  <Button
                    variant="secondary"
                    label={holdActive(flag.device.rewardsBlockedUntil) ? s('endHold') : s('holdRewards')}
                    onClick={() => setAction(holdActive(flag.device?.rewardsBlockedUntil) ? 'unhold' : 'hold')}
                  />
                )}
              </div>
            ) : (
              <p className="text-body-sm text-fg-muted">{s('notAllowedToAct')}</p>
            ))}
        </div>
      )}
      {flag && (action === 'CONFIRMED' || action === 'CLEARED') && (
        <DecideDialog flag={flag} status={action} onClose={() => setAction(null)} />
      )}
      {flag && (action === 'hold' || action === 'unhold') && (
        <HoldDialog flag={flag} end={action === 'unhold'} onClose={() => setAction(null)} />
      )}
    </Sheet>
  );
}

function DecideDialog({
  flag,
  status,
  onClose,
}: {
  flag: RiskFlagDetail;
  status: 'CONFIRMED' | 'CLEARED';
  onClose: () => void;
}) {
  const s = useSystemText();
  const toast = useToast();
  const client = useQueryClient();
  const key = useRef(newId());
  const decide = useMutation({
    mutationFn: (resolution: string) =>
      api.security.decideRiskFlag({
        params: { flagId: flag.id },
        body: { status, resolution, reverseRewards: false },
        idempotencyKey: key.current,
      }),
    onSettled: () => void client.invalidateQueries({ queryKey: systemKeys.risk }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: systemKeys.overview });
      toast.show({ message: s('decided'), variant: 'success' });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.is('INVALID_STATE')) key.current = newId();
    },
  });
  const confirm = status === 'CONFIRMED';
  return (
    <NoteDialog
      title={s(confirm ? 'confirmFlagTitle' : 'clearFlagTitle')}
      body={s(confirm ? 'confirmFlagBody' : 'clearFlagBody')}
      label={s('resolution')}
      helper={s('resolutionHelper')}
      confirmLabel={s(confirm ? 'confirmFlag' : 'clearFlag')}
      danger={confirm}
      loading={decide.isPending}
      error={decide.error}
      explain={{ INVALID_STATE: s('flagClosedAlready'), SELF_TARGET_FORBIDDEN: s('selfTarget') }}
      onConfirm={(resolution) => decide.mutate(resolution)}
      onClose={onClose}
      testId="app-risk-decide"
    />
  );
}

function HoldDialog({ flag, end, onClose }: { flag: RiskFlagDetail; end: boolean; onClose: () => void }) {
  const s = useSystemText();
  const toast = useToast();
  const client = useQueryClient();
  const [days, setDays] = useState('7');
  const count = Number(days);
  const daysOk = end || (Number.isInteger(count) && count >= 1 && count <= 30);
  const hold = useMutation({
    mutationFn: (reason: string) =>
      api.security.setRewardHold({
        params: { flagId: flag.id },
        // Counted from this clock; the server cuts a full 30 days to its own 30 when this clock runs a little ahead.
        body: { until: end ? null : new Date(Date.now() + count * DAY_MS).toISOString(), reason },
      }),
    onSuccess: (detail) => {
      client.setQueryData(systemKeys.riskFlag(flag.id), detail);
      void client.invalidateQueries({ queryKey: systemKeys.risk });
      toast.show({ message: s('holdSaved'), variant: 'success' });
      onClose();
    },
  });
  return (
    <NoteDialog
      title={s(end ? 'endHoldTitle' : 'holdTitle')}
      body={s(end ? 'endHoldBody' : 'holdBody')}
      label={s('reason')}
      helper={s('resolutionHelper')}
      confirmLabel={s(end ? 'endHold' : 'holdRewards')}
      loading={hold.isPending}
      error={hold.error}
      explain={{ INVALID_STATE: s('flagClosedAlready'), SELF_TARGET_FORBIDDEN: s('selfTarget') }}
      onConfirm={(reason) => hold.mutate(reason)}
      onClose={onClose}
      extraReady={daysOk}
      testId="app-risk-hold"
    >
      {!end && (
        <FormField label={s('holdDays')} helper={s('holdDaysHelper')} error={daysOk ? undefined : s('holdDaysHelper')}>
          <Input type="number" value={days} onChange={setDays} />
        </FormField>
      )}
    </NoteDialog>
  );
}
