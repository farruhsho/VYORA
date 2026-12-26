'use client';

import type { AdminCreateLegalDocumentRequest, AdminLegalDocument, LegalDocType } from '@platform/contracts';
import { LegalDocTypeSchema } from '@platform/contracts/dist/generated/enums';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useLanguageName } from '@/features/admin-content/parts';
import { Failure } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { api, keys } from './api';
import { DateTimeField, toLocalInput } from './DateTimeField';
import { LAUNCH_CODES, StateBadge, useDocTypeName, useDocTypeOptions, useLocaleOptions } from './parts';

type Row = AdminLegalDocument;

export const VERSION_PATTERN = /^\d+\.\d+$/;
const TITLE_MAX = 200;
const BODY_MAX = 200_000;

/** A32: every version and draft of the legal texts, by document, language and state. */
export function LegalDocuments() {
  const { t, format } = useI18n();
  const router = useRouter();
  const docName = useDocTypeName();
  const language = useLanguageName();
  const docOptions = useDocTypeOptions();
  const localeOptions = useLocaleOptions();
  const { values, set } = useUrlFilters(['type', 'locale', 'status']);
  const pages = useCursorPages(JSON.stringify(values));
  const docType = LegalDocTypeSchema.safeParse(values.type).data;
  const locale = LAUNCH_CODES.includes(values.locale) ? values.locale : undefined;
  const isPublished = values.status === 'published' ? true : values.status === 'draft' ? false : undefined;
  const query = useQuery({
    queryKey: [...keys.documents, 'list', values, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listLegalDocuments(
        { query: { docType, locale, isPublished, cursor: pages.cursor, limit: 50 } },
        { signal },
      ),
    placeholderData: keepPreviousData,
  });
  const [creating, setCreating] = useState(false);
  const filtered = Boolean(values.type || values.locale || values.status);
  const clear = () => set({ type: '', locale: '', status: '' });
  const open = (row: Row) => router.push(`/admin/legal/${row.id}`);

  const columns: Column<Row>[] = [
    {
      id: 'document',
      header: t('legalAdmin.colDocument'),
      cell: (row) => (
        <span className="grid gap-1">
          <span>{docName(row.docType)}</span>
          <bdi className="text-body-sm text-fg-muted">{row.title}</bdi>
        </span>
      ),
    },
    {
      id: 'version',
      header: t('legalAdmin.colVersion'),
      cell: (row) => (
        <span className="grid gap-1">
          <span className="type-mono-md">{row.version}</span>
          {row.isMajorChange && (
            <span>
              <Badge variant="neutral" label={t('legalAdmin.major')} />
            </span>
          )}
        </span>
      ),
    },
    { id: 'language', header: t('legalAdmin.colLanguage'), cell: (row) => language(row.locale) },
    { id: 'status', header: t('legalAdmin.colStatus'), cell: (row) => <StateBadge row={row} /> },
    {
      id: 'effective',
      header: t('legalAdmin.colEffective'),
      cell: (row) => <span className="whitespace-nowrap">{format.date(row.effectiveAt, 'dateTime')}</span>,
    },
    {
      id: 'acceptances',
      header: t('legalAdmin.colAcceptances'),
      align: 'end',
      cell: (row) => format.number(row.acceptances),
    },
    { id: 'author', header: t('legalAdmin.colAuthor'), cell: (row) => row.createdBy?.displayName },
  ];

  const card = (row: Row) => (
    <span className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-lg">
          {docName(row.docType)} <span className="type-mono-md">{row.version}</span>
        </span>
        <StateBadge row={row} />
      </span>
      <bdi className="text-body-sm">{row.title}</bdi>
      <span className="text-caption text-fg-muted">
        {language(row.locale)} · {t('legalAdmin.colEffective')}: {format.date(row.effectiveAt, 'dateTime')}
      </span>
      {row.publishedAt && (
        <span className="text-caption text-fg-muted">
          {t('legalAdmin.acceptances', { n: row.acceptances })}
        </span>
      )}
    </span>
  );

  return (
    <>
      <PageHeader
        title={t('legalAdmin.title')}
        body={t('legalAdmin.body')}
        bodyVisible
        actions={
          <Button
            label={t('legalAdmin.newDraft')}
            iconStart={Plus}
            onClick={() => setCreating(true)}
            testId="app-legal-new"
          />
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-64">
          <Select
            ariaLabel={t('legalAdmin.filterType')}
            value={values.type}
            onChange={(next) => set({ type: next })}
            options={[{ value: '', label: t('legalAdmin.filterTypeAll') }, ...docOptions]}
            testId="app-legal-filter-type"
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            ariaLabel={t('legalAdmin.filterLocale')}
            value={values.locale}
            onChange={(next) => set({ locale: next })}
            options={[{ value: '', label: t('legalAdmin.filterLocaleAll') }, ...localeOptions]}
            searchable
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            ariaLabel={t('legalAdmin.filterStatus')}
            value={values.status}
            onChange={(next) => set({ status: next })}
            options={[
              { value: '', label: t('legalAdmin.statusAll') },
              { value: 'draft', label: t('legalAdmin.statusDraft') },
              { value: 'published', label: t('legalAdmin.statusPublished') },
            ]}
            testId="app-legal-filter-status"
          />
        </div>
        {filtered && <Button variant="ghost" label={t('staff.clearFilters')} onClick={clear} />}
      </div>
      <DataTable
        caption={t('legalAdmin.title')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => `${docName(row.docType)} ${row.version}, ${language(row.locale)}`}
        onRowOpen={open}
        renderCard={card}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{
          title: t('legalAdmin.emptyTitle'),
          body: t(filtered ? 'legalAdmin.emptyFilteredBody' : 'legalAdmin.emptyBody'),
          variant: filtered ? 'no-results' : 'first-use',
          action: filtered
            ? { label: t('staff.clearFilters'), variant: 'secondary', onClick: clear }
            : { label: t('legalAdmin.newDraft'), variant: 'secondary', onClick: () => setCreating(true) },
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
      {creating && (
        <CreateDraft
          initialType={docType}
          initialLocale={locale}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            router.push(`/admin/legal/${id}`);
          }}
        />
      )}
    </>
  );
}

/** One new draft: a version of a document in one language. */
export function CreateDraft({
  initialType,
  initialLocale,
  initialVersion,
  onClose,
  onCreated,
}: {
  initialType?: LegalDocType | undefined;
  initialLocale?: string | undefined;
  initialVersion?: string | undefined;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const docOptions = useDocTypeOptions();
  const localeOptions = useLocaleOptions();
  const [docType, setDocType] = useState<LegalDocType>(initialType ?? 'TERMS');
  const [version, setVersion] = useState(initialVersion ?? '');
  const [locale, setLocale] = useState(initialLocale ?? 'ru');
  const [title, setTitle] = useState('');
  const [effective, setEffective] = useState(() => toLocalInput(new Date()));
  const [body, setBody] = useState('');
  const [tried, setTried] = useState(false);
  const mutation = useMutation({
    mutationFn: (request: AdminCreateLegalDocumentRequest) =>
      api.admin.createLegalDocument({ body: request }),
    onSuccess: async (created) => {
      await client.invalidateQueries({ queryKey: keys.documents });
      toast.show({ message: t('legalAdmin.created'), variant: 'success' });
      onCreated(created.id);
    },
  });
  const versionOk = VERSION_PATTERN.test(version.trim());
  const effectiveAt = effective ? new Date(effective) : null;
  const ready =
    versionOk &&
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    effectiveAt !== null &&
    !isNaN(+effectiveAt);
  const submit = () => {
    setTried(true);
    if (!ready || !effectiveAt) return;
    mutation.mutate({
      docType,
      version: version.trim(),
      locale,
      title: title.trim(),
      bodyMarkdown: body,
      effectiveAt: effectiveAt.toISOString(),
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!mutation.isPending}
      size="lg"
      title={t('legalAdmin.createTitle')}
      description={t('legalAdmin.createBody')}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: mutation.isPending }}
      primaryAction={{
        label: t('legalAdmin.create'),
        onClick: submit,
        loading: mutation.isPending,
        testId: 'app-legal-create',
      }}
      testId="app-legal-create-dialog"
    >
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('legalAdmin.fieldType')} required>
            <Select
              value={docType}
              onChange={(next) => setDocType(next as LegalDocType)}
              options={docOptions}
            />
          </FormField>
          <FormField label={t('legalAdmin.fieldLocale')} required>
            <Select value={locale} onChange={setLocale} options={localeOptions} searchable />
          </FormField>
          <FormField
            label={t('legalAdmin.fieldVersion')}
            required
            helper={t('legalAdmin.fieldVersionHelper')}
            error={tried && !versionOk ? t('legalAdmin.fieldVersionInvalid') : undefined}
          >
            <Input
              value={version}
              onChange={setVersion}
              maxLength={16}
              placeholder="2.0"
              testId="app-legal-version"
            />
          </FormField>
          <DateTimeField
            label={t('legalAdmin.fieldEffective')}
            helper={t('legalAdmin.fieldEffectiveHelper')}
            value={effective}
            onChange={setEffective}
          />
        </div>
        <FormField
          label={t('legalAdmin.fieldTitle')}
          required
          counter={{ current: title.length, max: TITLE_MAX }}
        >
          <Input value={title} onChange={setTitle} maxLength={TITLE_MAX} testId="app-legal-title" />
        </FormField>
        <FormField label={t('legalAdmin.fieldBody')} required helper={t('legalAdmin.fieldBodyHelper')}>
          <Input multiline value={body} onChange={setBody} maxLength={BODY_MAX} testId="app-legal-body" />
        </FormField>
        <Failure
          error={mutation.error}
          explain={{
            UNIQUE_CONSTRAINT: t('legalAdmin.errUnique'),
            INVALID_STATE: t('legalAdmin.errPublished'),
          }}
        />
      </div>
    </Dialog>
  );
}
