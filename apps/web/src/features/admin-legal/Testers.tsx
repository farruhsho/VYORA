'use client';

import type { AdminAddTesterRequest, AdminTester, BillingStore } from '@platform/contracts';
import { EmailSchema } from '@platform/contracts/dist/auth';
import { BillingStoreSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { shortId } from '@/features/audit/labels';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { api, keys } from './api';

const NOTE_MAX = 500;

/** BR-804: the people whose store sandbox purchases are accepted, always as test data. */
export function Testers() {
  const { t, format } = useI18n();
  const e = useEconomyText();
  const { can } = useSession();
  const manage = can('testing.account.manage');
  const pages = useCursorPages('testers');
  const query = useQuery({
    queryKey: [...keys.testers, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listTesters({ query: { cursor: pages.cursor, limit: 50 } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<AdminTester | null>(null);
  const remove = useOwnerChange({
    run: (testerId: string) => api.admin.removeTester({ params: { testerId } }),
    invalidate: keys.testers,
    done: () => t('legalAdmin.removed'),
  });
  const name = (row: AdminTester) =>
    row.user?.displayName || row.email || t('legalAdmin.testerUnknown', { id: shortId(row.id) });
  const store = (value: BillingStore | null) =>
    value ? e(`store_${value}`) : t('legalAdmin.testerStoreAll');
  const removeButton = (row: AdminTester) =>
    manage ? (
      <Button
        size="sm"
        variant="ghost"
        iconStart={UserMinus}
        label={t('legalAdmin.remove')}
        ariaLabel={`${t('legalAdmin.remove')}: ${name(row)}`}
        onClick={() => {
          remove.mutation.reset();
          setRemoving(row);
        }}
      />
    ) : null;

  const columns: Column<AdminTester>[] = [
    {
      id: 'person',
      header: t('legalAdmin.testerPerson'),
      cell: (row) => (
        <span className="grid gap-1">
          <bdi>{name(row)}</bdi>
          {row.user && row.email && <span className="text-body-sm text-fg-muted">{row.email}</span>}
        </span>
      ),
    },
    { id: 'store', header: t('legalAdmin.testerStore'), cell: (row) => store(row.store) },
    { id: 'note', header: t('legalAdmin.testerNote'), cell: (row) => row.note },
    { id: 'by', header: t('legalAdmin.testerAddedBy'), cell: (row) => row.addedBy?.displayName },
    {
      id: 'added',
      header: t('legalAdmin.testerAdded'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.createdAt, 'dateTime')}</span>,
    },
    ...(manage ? [{ id: 'actions', header: '', align: 'end' as const, cell: removeButton }] : []),
  ];

  const card = (row: AdminTester) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <bdi className="text-label-lg">{name(row)}</bdi>
        <span className="text-body-sm text-fg-muted">{store(row.store)}</span>
      </span>
      {row.note && <span className="text-body-sm">{row.note}</span>}
      <span className="text-caption text-fg-muted">
        {row.addedBy?.displayName ? `${row.addedBy.displayName} · ` : ''}
        {format.date(row.createdAt, 'dateTime')}
      </span>
      {removeButton(row)}
    </span>
  );

  return (
    <div className="grid gap-3" data-testid="app-testers">
      {manage && (
        <div>
          <Button
            variant="secondary"
            iconStart={Plus}
            label={t('legalAdmin.addTester')}
            onClick={() => setAdding(true)}
            testId="app-testers-add"
          />
        </div>
      )}
      <DataTable
        caption={t('legalAdmin.testersTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={name}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t('legalAdmin.testersEmptyTitle'),
          body: t('legalAdmin.testersEmptyBody'),
          variant: 'first-use',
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
      {adding && <AddTester onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing && remove.mutation.mutate(removing.id, { onSuccess: () => setRemoving(null) })
        }
        title={removing ? t('legalAdmin.removeTitle', { name: name(removing) }) : ''}
        body={t('legalAdmin.removeBody')}
        confirmLabel={t('legalAdmin.remove')}
        danger
        loading={remove.mutation.isPending}
      >
        <Failure error={remove.failure} />
      </ConfirmDialog>
      {remove.dialog}
    </div>
  );
}

function AddTester({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const e = useEconomyText();
  const [email, setEmail] = useState('');
  const [store, setStore] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const add = useOwnerChange({
    run: (request: AdminAddTesterRequest) => api.admin.addTester({ body: request }),
    invalidate: keys.testers,
    done: () => t('legalAdmin.added'),
  });
  const emailOk = EmailSchema.safeParse(email.trim()).success;
  const submit = () => {
    setTried(true);
    if (!emailOk) return;
    add.mutation.mutate(
      {
        email: email.trim(),
        store: BillingStoreSchema.safeParse(store).data ?? null,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      { onSuccess: onClose },
    );
  };
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!add.mutation.isPending}
        size="sm"
        title={t('legalAdmin.addTester')}
        description={t('legalAdmin.addTesterBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: add.mutation.isPending }}
        primaryAction={{
          label: t('legalAdmin.add'),
          onClick: submit,
          loading: add.mutation.isPending,
          testId: 'app-testers-add-confirm',
        }}
        testId="app-testers-add-dialog"
      >
        <div className="grid gap-4">
          <FormField
            label={t('legalAdmin.fieldEmail')}
            required
            error={tried && !emailOk ? t('legalAdmin.fieldEmailInvalid') : undefined}
          >
            <Input
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="off"
              testId="app-testers-email"
            />
          </FormField>
          <FormField label={t('legalAdmin.fieldStore')}>
            <Select
              value={store}
              onChange={setStore}
              options={[
                { value: '', label: t('legalAdmin.testerStoreAll') },
                ...BillingStoreSchema.options.map((value) => ({ value, label: e(`store_${value}`) })),
              ]}
            />
          </FormField>
          <FormField label={t('legalAdmin.fieldNote')} counter={{ current: note.length, max: NOTE_MAX }}>
            <Input multiline value={note} onChange={setNote} maxLength={NOTE_MAX} />
          </FormField>
          <Failure error={add.failure} explain={{ UNIQUE_CONSTRAINT: t('legalAdmin.errDuplicate') }} />
        </div>
      </Dialog>
      {add.dialog}
    </>
  );
}
