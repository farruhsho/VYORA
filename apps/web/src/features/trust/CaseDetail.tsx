'use client';

import type {
  ModerationActionRecord,
  ModerationCaseDetail,
  ModerationReverseRequest,
} from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { newId } from '@/lib/utils/id';
import { useSession } from '@/lib/session/provider';
import { api, trustKeys } from './api';
import { DecideDialog, FACTS } from './DecideDialog';
import {
  CASE_TONE,
  PRIORITY_TONE,
  actionText,
  caseStatusText,
  categoryText,
  priorityText,
  reportStatusText,
  targetText,
  targetTypeText,
} from './labels';

const isOpen = (detail: ModerationCaseDetail) => detail.status === 'OPEN' || detail.status === 'IN_REVIEW';

/** A16 detail. The target, the reports, the owner's record, the decision with its reasons and what was done. */
export function CaseDetail({ caseId }: { caseId: string }) {
  const { t, format } = useI18n();
  const { me } = useSession();
  const query = useQuery({
    queryKey: trustKeys.case(caseId),
    queryFn: ({ signal }) => api.moderation.getCase({ params: { caseId } }, { signal }),
  });
  const [deciding, setDeciding] = useState(false);
  const [reversing, setReversing] = useState<ModerationActionRecord | null>(null);
  const assign = useOwnerChange({
    run: (assigneeId: string | null) =>
      api.moderation.assignCase({ params: { caseId }, body: { assigneeId } }),
    invalidate: trustKeys.cases,
    done: (_, assigneeId) => t(assigneeId ? 'trust.taken' : 'trust.released'),
  });

  const back = (
    <Link
      href="/admin/moderation"
      className="mb-4 inline-flex min-h-11 items-center gap-2 text-body-sm text-fg-muted"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('trust.backToQueue')}
    </Link>
  );
  if (query.isError && !query.data) {
    return (
      <>
        {back}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  const detail = query.data;
  if (!detail) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const mine = detail.assignedTo?.id === me?.id;
  return (
    <>
      {back}
      <PageHeader
        title={targetText(t, detail.target)}
        body={`${targetTypeText(t, detail.target)} · ${t('trust.reportsN', { n: detail.reportCount })}`}
        bodyVisible
        actions={
          isOpen(detail) ? (
            <>
              {mine ? (
                <Button
                  variant="secondary"
                  label={t('trust.release')}
                  loading={assign.mutation.isPending}
                  onClick={() => assign.mutation.mutate(null)}
                />
              ) : (
                <Button
                  variant="secondary"
                  label={t('trust.take')}
                  loading={assign.mutation.isPending}
                  onClick={() => me && assign.mutation.mutate(me.id)}
                  testId="app-case-take"
                />
              )}
              <Button
                label={t('trust.decide')}
                onClick={() => setDeciding(true)}
                testId="app-case-decide-open"
              />
            </>
          ) : undefined
        }
      />
      <Failure error={assign.failure} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          {detail.isProtected && <Banner variant="danger" body={t('trust.protected')} />}
          {detail.statement && (
            <Card title={t('trust.statement')}>
              <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(7rem,auto)_1fr]">
                <dt className="text-fg-muted">{t('trust.measure')}</dt>
                <dd>{actionText(t, detail.statement.action)}</dd>
                <dt className="text-fg-muted">{t('trust.ground')}</dt>
                <dd>{detail.statement.ground}</dd>
                <dt className="text-fg-muted">{t('trust.facts')}</dt>
                <dd className="whitespace-pre-wrap">{detail.statement.facts}</dd>
                <dt className="text-fg-muted">{t('trust.decidedAt')}</dt>
                <dd>
                  {format.date(detail.statement.decidedAt, 'dateTime')}
                  {detail.decidedBy && ` · ${detail.decidedBy.displayName}`}
                </dd>
                {detail.statement.appealDeadlineAt && (
                  <>
                    <dt className="text-fg-muted">{t('trust.appealUntil')}</dt>
                    <dd>{format.date(detail.statement.appealDeadlineAt, 'dateTime')}</dd>
                  </>
                )}
              </dl>
            </Card>
          )}
          <Card title={t('trust.reportsTitle')}>
            {detail.reports.length === 0 ? (
              <p className="text-body-sm text-fg-muted">{t('trust.noReports')}</p>
            ) : (
              <ul className="grid gap-3" data-testid="app-case-reports">
                {detail.reports.map((report) => (
                  <li
                    key={report.id}
                    className="grid gap-1 border-b border-line-subtle pb-3 last:border-0 last:pb-0"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-label-md">{categoryText(t, report.category)}</span>
                      <Badge variant="neutral" label={reportStatusText(t, report.status)} />
                      {report.reporter.isDeprioritized && (
                        <Badge variant="warning" label={t('trust.deprioritized')} />
                      )}
                    </span>
                    {report.description && (
                      <p className="whitespace-pre-wrap text-body-sm">{report.description}</p>
                    )}
                    <span className="text-caption text-fg-muted">
                      {t(`trust.reporter_${report.reporter.kind}` as 'trust.reporter_USER')} ·{' '}
                      {format.date(report.createdAt, 'dateTime')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('trust.history')}>
            {detail.actions.length === 0 ? (
              <p className="text-body-sm text-fg-muted">{t('trust.noActions')}</p>
            ) : (
              <ul className="grid gap-3">
                {detail.actions.map((action) => (
                  <li key={action.id} className="flex flex-wrap items-start justify-between gap-2">
                    <span className="grid gap-0.5">
                      <span className="text-label-md">
                        {actionText(t, action.action)}
                        {action.reversedAt && ` · ${t('trust.reversed')}`}
                      </span>
                      <span className="text-caption text-fg-muted">
                        {format.date(action.effectiveAt, 'dateTime')}
                        {action.actor && ` · ${action.actor.displayName}`}
                      </span>
                      {action.notes && <span className="text-body-sm text-fg-muted">{action.notes}</span>}
                    </span>
                    {action.action === 'WARN' && !action.reversedAt && (
                      <Button
                        variant="ghost"
                        label={t('trust.reverse')}
                        onClick={() => setReversing(action)}
                        testId="app-case-reverse"
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card title={t('trust.facts_title')}>
          <dl className="grid gap-x-4 gap-y-2 text-body-sm sm:grid-cols-[minmax(7rem,auto)_1fr] lg:grid-cols-1">
            <dt className="text-fg-muted">{t('trust.status')}</dt>
            <dd>
              <Badge variant={CASE_TONE[detail.status]} label={caseStatusText(t, detail.status)} />
            </dd>
            <dt className="text-fg-muted">{t('trust.priority')}</dt>
            <dd>
              <Badge variant={PRIORITY_TONE[detail.priority]} label={priorityText(t, detail.priority)} />
            </dd>
            <dt className="text-fg-muted">{t('trust.due')}</dt>
            <dd className={detail.isOverdue ? 'text-danger' : undefined}>
              {format.date(detail.slaDueAt, 'dateTime')}
              {detail.isOverdue && ` · ${t('trust.overdue')}`}
            </dd>
            <dt className="text-fg-muted">{t('trust.assignee')}</dt>
            <dd>{detail.assignedTo?.displayName ?? t('trust.nobody')}</dd>
            <dt className="text-fg-muted">{t('trust.owner')}</dt>
            <dd>
              {detail.owner ? (
                <span className="grid gap-0.5">
                  <bdi>{detail.owner.user.displayName}</bdi>
                  <span className="text-caption text-fg-muted">
                    {t('trust.ownerRecord', {
                      decisions: detail.owner.priorDecisions,
                      strikes: detail.owner.activeStrikes,
                    })}
                  </span>
                </span>
              ) : (
                t('trust.noOwner')
              )}
            </dd>
            <dt className="text-fg-muted">{t('trust.opened')}</dt>
            <dd>{format.date(detail.createdAt, 'dateTime')}</dd>
            {detail.closedAt && (
              <>
                <dt className="text-fg-muted">{t('trust.closed')}</dt>
                <dd>{format.date(detail.closedAt, 'dateTime')}</dd>
              </>
            )}
          </dl>
        </Card>
      </div>
      {deciding && (
        <DecideDialog detail={detail} onClose={() => setDeciding(false)} onDone={() => setDeciding(false)} />
      )}
      {reversing && (
        <ReverseDialog caseId={detail.id} action={reversing} onClose={() => setReversing(null)} />
      )}
      {assign.dialog}
    </>
  );
}

/** Undo a warning after a mistake. The person receives the facts. */
function ReverseDialog({
  caseId,
  action,
  onClose,
}: {
  caseId: string;
  action: ModerationActionRecord;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [facts, setFacts] = useState('');
  const key = useRef(newId());
  const change = useOwnerChange({
    run: (body: ModerationReverseRequest) =>
      api.moderation.reverseAction({ params: { caseId }, body, idempotencyKey: key.current }),
    invalidate: trustKeys.cases,
    done: () => t('trust.reversedDone'),
  });
  const ready = facts.trim().length >= FACTS.min;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        size="sm"
        title={t('trust.reverseTitle', { action: actionText(t, action.action) })}
        description={t('trust.reverseBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('trust.reverse'),
          variant: 'danger',
          disabled: !ready,
          loading: change.mutation.isPending,
          onClick: () =>
            ready &&
            change.mutation.mutate({ actionId: action.id, facts: facts.trim() }, { onSuccess: onClose }),
        }}
        testId="app-case-reverse-dialog"
      >
        <div className="grid gap-3">
          <FormField
            label={t('trust.facts')}
            required
            helper={t('trust.factsHelper', { n: FACTS.min })}
            counter={{ current: facts.length, max: FACTS.max }}
          >
            <Input multiline value={facts} onChange={setFacts} maxLength={FACTS.max} />
          </FormField>
          <Failure error={change.failure} explain={{ INVALID_STATE: t('trust.decideInvalidState') }} />
        </div>
      </Dialog>
      {change.dialog}
    </>
  );
}
