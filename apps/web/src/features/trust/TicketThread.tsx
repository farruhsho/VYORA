'use client';

import type {
  AdminReplyTicketRequest,
  AdminTicketDetail,
  AdminUpdateTicketRequest,
  SupportTicketStatus,
} from '@platform/contracts';
import {
  ModerationPrioritySchema,
  SupportTicketStatusSchema,
} from '@platform/contracts/dist/generated/enums';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { clsx } from 'clsx';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { api, trustKeys } from './api';
import { PRIORITY_TONE, TICKET_TONE, priorityText, ticketCategoryText, ticketStatusText } from './labels';

const BODY_MAX = 8000;

/** One ticket: the person's text, the answers and internal notes, and the reply form. */
export function TicketThread({ ticketId }: { ticketId: string }) {
  const { t, format } = useI18n();
  const { me } = useSession();
  const query = useQuery({
    queryKey: trustKeys.ticket(ticketId),
    queryFn: ({ signal }) => api.admin.getTicket({ params: { ticketId } }, { signal }),
  });
  const update = useOwnerChange({
    run: (body: AdminUpdateTicketRequest) => api.admin.updateTicket({ params: { ticketId }, body }),
    invalidate: trustKeys.tickets,
    done: () => t('trust.ticketSaved'),
  });
  const [closing, setClosing] = useState(false);

  const back = (
    <Link
      href="/admin/support"
      className="mb-4 inline-flex min-h-11 items-center gap-2 text-body-sm text-fg-muted"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('trust.backToTickets')}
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
  const ticket = query.data;
  if (!ticket) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const closed = ticket.status === 'CLOSED';
  const mine = ticket.assignee?.id === me?.id;
  return (
    <>
      {back}
      <PageHeader
        title={ticket.subject}
        body={`${ticket.reference} · ${ticketCategoryText(t, ticket.category)}`}
        bodyVisible
        actions={
          closed ? (
            <Button
              variant="secondary"
              label={t('trust.reopen')}
              loading={update.mutation.isPending}
              onClick={() => update.mutation.mutate({ status: 'OPEN' })}
            />
          ) : (
            <>
              <Button
                variant="secondary"
                label={mine ? t('trust.release') : t('trust.take')}
                loading={update.mutation.isPending}
                onClick={() => update.mutation.mutate({ assigneeId: mine ? null : (me?.id ?? null) })}
              />
              <Button variant="danger" label={t('trust.closeTicket')} onClick={() => setClosing(true)} />
            </>
          )
        }
      />
      <Failure error={update.failure} explain={{ INVALID_STATE: t('trust.ticketClosedState') }} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <ol className="grid gap-3" data-testid="app-ticket-thread">
            <Message
              author={ticket.user?.displayName ?? ticket.contactEmail ?? t('trust.withoutAccount')}
              body={ticket.body}
              at={ticket.createdAt}
              tone="person"
            />
            {ticket.messages.map((message) => (
              <Message
                key={message.id}
                author={
                  message.author === 'STAFF'
                    ? (message.staff?.displayName ?? t('trust.staff'))
                    : message.author === 'SYSTEM'
                      ? t('trust.system')
                      : (ticket.user?.displayName ?? t('trust.withoutAccount'))
                }
                body={message.body}
                at={message.createdAt}
                tone={message.isInternal ? 'note' : message.author === 'USER' ? 'person' : 'staff'}
                badge={message.isInternal ? t('trust.internalNote') : undefined}
              />
            ))}
          </ol>
          {closed ? (
            <p className="text-body-sm text-fg-muted">{t('trust.ticketClosedState')}</p>
          ) : (
            <ReplyForm ticket={ticket} />
          )}
        </div>
        <Card title={t('trust.facts_title')}>
          <div className="grid gap-4">
            <FormField label={t('trust.status')}>
              <Select
                value={ticket.status}
                disabled={closed || update.mutation.isPending}
                onChange={(next) => {
                  if (next === 'CLOSED') setClosing(true);
                  else update.mutation.mutate({ status: next as SupportTicketStatus });
                }}
                options={SupportTicketStatusSchema.options.map((value) => ({
                  value,
                  label: ticketStatusText(t, value),
                }))}
                testId="app-ticket-status"
              />
            </FormField>
            <FormField label={t('trust.priority')}>
              <Select
                value={ticket.priority}
                disabled={closed || update.mutation.isPending}
                onChange={(next) =>
                  update.mutation.mutate({ priority: next as AdminTicketDetail['priority'] })
                }
                options={ModerationPrioritySchema.options.map((value) => ({
                  value,
                  label: priorityText(t, value),
                }))}
              />
            </FormField>
            <dl className="grid gap-x-4 gap-y-2 text-body-sm">
              <dt className="text-fg-muted">{t('trust.person')}</dt>
              <dd>
                <bdi>{ticket.user?.displayName ?? t('trust.withoutAccount')}</bdi>
                {ticket.user?.isTestAccount && ` (${t('trust.testAccount')})`}
              </dd>
              {ticket.contactEmail && (
                <>
                  <dt className="text-fg-muted">{t('trust.contactEmail')}</dt>
                  <dd className="break-all">{ticket.contactEmail}</dd>
                </>
              )}
              {ticket.storeTransactionId && (
                <>
                  <dt className="text-fg-muted">{t('trust.storeTransaction')}</dt>
                  <dd className="type-mono-md break-all">{ticket.storeTransactionId}</dd>
                </>
              )}
              {ticket.relatedEntity && (
                <>
                  <dt className="text-fg-muted">{t('trust.relatedTo')}</dt>
                  <dd className="type-mono-md break-all">
                    {ticket.relatedEntity.type} {ticket.relatedEntity.id}
                  </dd>
                </>
              )}
              <dt className="text-fg-muted">{t('trust.priority')}</dt>
              <dd>
                <Badge variant={PRIORITY_TONE[ticket.priority]} label={priorityText(t, ticket.priority)} />
              </dd>
              <dt className="text-fg-muted">{t('trust.status')}</dt>
              <dd>
                <Badge variant={TICKET_TONE[ticket.status]} label={ticketStatusText(t, ticket.status)} />
              </dd>
              <dt className="text-fg-muted">{t('trust.assignee')}</dt>
              <dd>{ticket.assignee?.displayName ?? t('trust.nobody')}</dd>
              <dt className="text-fg-muted">{t('trust.received')}</dt>
              <dd>{format.date(ticket.createdAt, 'dateTime')}</dd>
            </dl>
          </div>
        </Card>
      </div>
      {closing && (
        <Dialog
          open
          size="sm"
          onClose={() => setClosing(false)}
          title={t('trust.closeTitle')}
          description={t('trust.closeBody')}
          secondaryAction={{ label: t('common.cancel'), onClick: () => setClosing(false) }}
          primaryAction={{
            label: t('trust.closeTicket'),
            variant: 'danger',
            loading: update.mutation.isPending,
            onClick: () =>
              update.mutation.mutate({ status: 'CLOSED' }, { onSuccess: () => setClosing(false) }),
          }}
          testId="app-ticket-close"
        />
      )}
      {update.dialog}
    </>
  );
}

function Message({
  author,
  body,
  at,
  tone,
  badge,
}: {
  author: string;
  body: string;
  at: string;
  tone: 'person' | 'staff' | 'note';
  badge?: string;
}) {
  const { format } = useI18n();
  return (
    <li
      className={clsx(
        'grid gap-1 rounded-card border p-4',
        tone === 'person' && 'border-line-subtle bg-surface-1',
        tone === 'staff' && 'border-line-subtle bg-surface-2',
        tone === 'note' && 'border-line-subtle bg-warning-subtle',
      )}
    >
      <span className="flex flex-wrap items-center gap-2 text-caption text-fg-muted">
        <bdi className="text-label-md text-fg">{author}</bdi>
        <span>{format.date(at, 'dateTime')}</span>
        {badge && <Badge variant="warning" label={badge} />}
      </span>
      <p className="whitespace-pre-wrap text-body-md">{body}</p>
    </li>
  );
}

/** An answer goes to the person by e-mail; a note stays among staff. */
function ReplyForm({ ticket }: { ticket: AdminTicketDetail }) {
  const { t } = useI18n();
  const [body, setBody] = useState('');
  const [isInternal, setInternal] = useState(false);
  const [after, setAfter] = useState('');
  const reply = useOwnerChange({
    run: (request: AdminReplyTicketRequest) =>
      api.admin.replyTicket({ params: { ticketId: ticket.id }, body: request }),
    invalidate: trustKeys.tickets,
    done: (_, request) => t(request.isInternal ? 'trust.noteSaved' : 'trust.replySent'),
  });
  const ready = body.trim().length > 0;
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        reply.mutation.mutate(
          {
            body: body.trim(),
            isInternal,
            ...(after ? { status: after as SupportTicketStatus } : {}),
          },
          { onSuccess: () => setBody('') },
        );
      }}
      data-testid="app-ticket-reply"
    >
      <FormField
        label={t(isInternal ? 'trust.noteLabel' : 'trust.replyLabel')}
        helper={t(isInternal ? 'trust.noteHelper' : 'trust.replyHelper')}
        counter={{ current: body.length, max: BODY_MAX }}
      >
        <Input multiline value={body} onChange={setBody} maxLength={BODY_MAX} />
      </FormField>
      <Checkbox checked={isInternal} onChange={setInternal} label={t('trust.internalNote')} />
      <div className="grid gap-3 sm:flex sm:items-end">
        <div className="sm:w-64">
          <FormField label={t('trust.statusAfter')}>
            <Select
              value={after}
              onChange={setAfter}
              options={[
                { value: '', label: t(isInternal ? 'trust.statusUnchanged' : 'trust.statusWaitsForPerson') },
                ...(['IN_PROGRESS', 'RESOLVED'] as const).map((value) => ({
                  value,
                  label: ticketStatusText(t, value),
                })),
              ]}
            />
          </FormField>
        </div>
        <Button
          type="submit"
          label={t(isInternal ? 'trust.saveNote' : 'trust.sendReply')}
          disabled={!ready}
          loading={reply.mutation.isPending}
          testId="app-ticket-send"
        />
      </div>
      <Failure error={reply.failure} explain={{ INVALID_STATE: t('trust.ticketClosedState') }} />
      {reply.dialog}
    </form>
  );
}
