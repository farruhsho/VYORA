'use client';

import type { AdminFieldChange } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/economy/api';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { copyText } from '@/lib/clipboard';
import { RESULT, actionLabel, entityLabel, reasonLine, roleLabel } from './labels';

const shown = (value: unknown): string => (value === undefined ? '' : JSON.stringify(value));

/** Before and after of each changed field. A secret never reaches this list: the API stores only that it changed. */
export function DiffView({ changes }: { changes: readonly AdminFieldChange[] }) {
  const e = useEconomyText();
  if (changes.length === 0) return <p className="text-body-sm text-fg-muted">{e('auditNoChanges')}</p>;
  return (
    <dl className="grid gap-3" data-testid="app-audit-diff">
      {changes.map((change) => (
        <div key={change.path} className="grid gap-1">
          <dt className="type-mono-md text-caption text-fg-muted">{change.path || e('auditWhole')}</dt>
          <dd className="grid gap-1 text-body-sm">
            <span className="rounded-control bg-danger-subtle px-2 py-1 break-all">
              <span className="sr-only">{e('auditBefore')} </span>
              <span aria-hidden>− </span>
              <span className="type-mono-md">{shown(change.before) || e('auditNothing')}</span>
            </span>
            <span className="rounded-control bg-success-subtle px-2 py-1 break-all">
              <span className="sr-only">{e('auditAfter')} </span>
              <span aria-hidden>+ </span>
              <span className="type-mono-md">{shown(change.after) || e('auditNothing')}</span>
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A31 drawer: the record, what it changed and its links in the hash chain. */
export function AuditDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['admin', 'audit', 'record', id],
    enabled: id !== null,
    queryFn: ({ signal }) => api.admin.getAuditLog({ params: { auditLogId: id! } }, { signal }),
  });
  if (id === null) return null;
  const record = query.data;
  const copy = (value: string) =>
    copyText(value).then(
      () => toast.show({ variant: 'success', message: t('common.copied') }),
      () => toast.show({ variant: 'error', message: t('account.copyFailed') }),
    );
  return (
    <Sheet
      open
      onClose={onClose}
      variant="side"
      title={record ? actionLabel(t, record.action) : e('auditRecord')}
      testId="app-audit-detail"
    >
      {query.isError && !record ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !record ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="title" />
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <div className="grid gap-6">
          {/* The key for support and developers, under the words of the title. */}
          <p className="type-mono-md -mt-4 text-caption text-fg-subtle">
            {t('staff.rawKey', { key: record.action })}
          </p>
          <dl className="grid gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[minmax(7rem,auto)_1fr]">
            <dt className="text-fg-muted">{t('staff.time')}</dt>
            <dd>{format.date(record.occurredAt, 'dateTime')}</dd>
            <dt className="text-fg-muted">{t('staff.actor')}</dt>
            <dd>
              <bdi>
                {record.actor.displayName ??
                  (record.actor.type === 'SYSTEM' ? t('staff.systemActor') : record.actor.type)}
              </bdi>
              {record.actor.roles.length > 0 && (
                <span className="text-fg-muted">{` (${record.actor.roles.map((role) => roleLabel(t, role)).join(', ')})`}</span>
              )}
            </dd>
            <dt className="text-fg-muted">{t('staff.entity')}</dt>
            <dd>
              {entityLabel(t, record.entityType)}
              {record.entityId && (
                <span className="flex items-center gap-1">
                  <span className="type-mono-md text-caption break-all text-fg-muted">{record.entityId}</span>
                  <IconButton
                    icon={Copy}
                    size="sm"
                    label={t('staff.copyId', { id: record.entityId })}
                    onClick={() => void copy(record.entityId!)}
                  />
                </span>
              )}
            </dd>
            <dt className="text-fg-muted">{t('staff.result')}</dt>
            <dd>{t(RESULT[record.result].text)}</dd>
            {(record.reasonCode || record.reasonText) && (
              <>
                <dt className="text-fg-muted">{t('staff.reason')}</dt>
                <dd>{reasonLine(e, record)}</dd>
              </>
            )}
            {record.approvalId && (
              <>
                <dt className="text-fg-muted">{e('auditApproval')}</dt>
                <dd className="type-mono-md break-all">{record.approvalId}</dd>
              </>
            )}
            {record.requestId && (
              <>
                <dt className="text-fg-muted">{t('staff.requestId')}</dt>
                <dd className="type-mono-md break-all">{record.requestId}</dd>
              </>
            )}
          </dl>
          <section aria-labelledby="audit-changes" className="grid gap-3">
            <h3 id="audit-changes" className="type-title-sm">
              {e('auditChanges')}
            </h3>
            <DiffView changes={record.changes} />
          </section>
          <section aria-labelledby="audit-chain" className="grid gap-2">
            <h3 id="audit-chain" className="type-title-sm">
              {e('auditChainLinks', { seq: record.seq })}
            </h3>
            <dl className="grid gap-1 text-body-sm">
              <dt className="text-fg-muted">{e('auditPrevHash')}</dt>
              <dd className="type-mono-md break-all">{record.prevHash ?? e('auditNothing')}</dd>
              <dt className="text-fg-muted">{e('auditHash')}</dt>
              <dd className="type-mono-md break-all">{record.hash ?? e('auditNothing')}</dd>
            </dl>
          </section>
        </div>
      )}
    </Sheet>
  );
}
