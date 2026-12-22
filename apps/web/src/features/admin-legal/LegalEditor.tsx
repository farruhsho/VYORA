'use client';

import type { AdminLegalDocumentDetail, AdminUpdateLegalDocumentRequest } from '@platform/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Send, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useLanguageName } from '@/features/admin-content/parts';
import { StaffNotFound } from '@/features/admin-content/StaffNotFound';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { LegalText } from '@/features/legal/LegalText';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { api, keys } from './api';
import { DateTimeField, toLocalInput } from './DateTimeField';
import { CreateDraft } from './LegalDocuments';
import { PublishDialog } from './PublishDialog';
import { StateBadge, useDocTypeName, useVersionTexts } from './parts';

type Detail = AdminLegalDocumentDetail;
const TITLE_MAX = 200;
const BODY_MAX = 200_000;

/** A32 detail: one legal text. A draft is edited with a preview, then published with its other languages. */
export function LegalEditor({ documentId }: { documentId: string }) {
  const { t } = useI18n();
  const docName = useDocTypeName();
  const query = useQuery({
    queryKey: keys.document(documentId),
    queryFn: ({ signal }) => api.admin.getLegalDocument({ params: { documentId } }, { signal }),
  });
  const back = (
    <Button variant="link" iconStart={ArrowLeft} label={t('legalAdmin.backToList')} href="/admin/legal" />
  );
  if (query.isError && !query.data) {
    if (
      query.error instanceof ApiError &&
      (query.error.status === 404 || query.error.code === 'VALIDATION_FAILED')
    ) {
      return <StaffNotFound app="admin" />;
    }
    return (
      <>
        {back}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!query.data) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const doc = query.data;
  return (
    <>
      {back}
      <PageHeader title={`${docName(doc.docType)} ${doc.version}`} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {doc.publishedAt ? (
            <PublishedText doc={doc} />
          ) : (
            <DraftForm key={`${doc.id}:${doc.updatedAt}`} doc={doc} />
          )}
        </div>
        <aside className="grid content-start gap-6">
          <Facts doc={doc} />
          <VersionLanguages doc={doc} />
        </aside>
      </div>
    </>
  );
}

function Facts({ doc }: { doc: Detail }) {
  const { t, format } = useI18n();
  const language = useLanguageName();
  return (
    <dl
      className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-body-sm"
      data-testid="app-legal-facts"
    >
      <dt className="text-fg-muted">{t('legalAdmin.factStatus')}</dt>
      <dd>
        <StateBadge row={doc} />
      </dd>
      <dt className="text-fg-muted">{t('legalAdmin.factChange')}</dt>
      <dd>{t(doc.isMajorChange ? 'legalAdmin.major' : 'legalAdmin.minor')}</dd>
      <dt className="text-fg-muted">{t('legalAdmin.factLanguage')}</dt>
      <dd>{language(doc.locale)}</dd>
      <dt className="text-fg-muted">{t('legalAdmin.factEffective')}</dt>
      <dd>{format.date(doc.effectiveAt, 'dateTime')}</dd>
      {doc.publishedAt && (
        <>
          <dt className="text-fg-muted">{t('legalAdmin.factPublished')}</dt>
          <dd>{format.date(doc.publishedAt, 'dateTime')}</dd>
          <dt className="text-fg-muted">{t('legalAdmin.factAcceptances')}</dt>
          <dd>{t('legalAdmin.acceptances', { n: doc.acceptances })}</dd>
        </>
      )}
      <dt className="text-fg-muted">{t('legalAdmin.factAuthor')}</dt>
      <dd>{doc.createdBy?.displayName ?? t('common.none')}</dd>
      <dt className="text-fg-muted">{t('legalAdmin.factUpdated')}</dt>
      <dd>{format.date(doc.updatedAt, 'dateTime')}</dd>
    </dl>
  );
}

/** The languages of this version; a draft version can get another one. */
function VersionLanguages({ doc }: { doc: Detail }) {
  const { t } = useI18n();
  const router = useRouter();
  const language = useLanguageName();
  const texts = useVersionTexts(doc);
  const [adding, setAdding] = useState(false);
  return (
    <section aria-labelledby="legal-languages" className="grid gap-2">
      <h2 id="legal-languages" className="type-title-sm">
        {t('legalAdmin.versionLanguages')}
      </h2>
      {texts.isError ? (
        <Failure error={texts.error} />
      ) : !texts.data ? (
        <Skeleton shape="row" />
      ) : (
        <ul className="flex flex-wrap gap-2">
          {texts.data.map((row) => (
            <li key={row.id}>
              {row.id === doc.id ? (
                <Badge variant="info" label={language(row.locale)} />
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  label={language(row.locale)}
                  href={`/admin/legal/${row.id}`}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {!doc.publishedAt && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            iconStart={Plus}
            label={t('legalAdmin.newDraft')}
            onClick={() => setAdding(true)}
          />
        </div>
      )}
      {adding && (
        <CreateDraft
          initialType={doc.docType}
          initialVersion={doc.version}
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false);
            router.push(`/admin/legal/${id}`);
          }}
        />
      )}
    </section>
  );
}

function PublishedText({ doc }: { doc: Detail }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4">
      <Banner variant="info" live={false} body={t('legalAdmin.publishedLocked')} />
      <h2 className="type-title-lg">
        <bdi>{doc.title}</bdi>
      </h2>
      <LegalText markdown={doc.bodyMarkdown} lang={doc.locale} />
    </div>
  );
}

function DraftForm({ doc }: { doc: Detail }) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const docName = useDocTypeName();
  const language = useLanguageName();
  const [title, setTitle] = useState(doc.title);
  const [body, setBody] = useState(doc.bodyMarkdown);
  const [effective, setEffective] = useState(() => toLocalInput(new Date(doc.effectiveAt)));
  const [tab, setTab] = useState('text');
  const [deleting, setDeleting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const savedEffective = toLocalInput(new Date(doc.effectiveAt));
  const dirty = title !== doc.title || body !== doc.bodyMarkdown || effective !== savedEffective;
  const effectiveAt = effective ? new Date(effective) : null;
  const valid =
    title.trim().length > 0 && body.trim().length > 0 && effectiveAt !== null && !isNaN(+effectiveAt);

  const save = useOwnerChange({
    run: (request: AdminUpdateLegalDocumentRequest) =>
      api.admin.updateLegalDocument({ params: { documentId: doc.id }, body: request }),
    invalidate: keys.documents,
    done: () => t('legalAdmin.saved'),
  });
  const remove = useMutation({
    mutationFn: () => api.admin.deleteLegalDocument({ params: { documentId: doc.id } }),
    onSuccess: async () => {
      setDeleting(false);
      toast.show({ message: t('legalAdmin.deleted'), variant: 'success' });
      client.removeQueries({ queryKey: keys.document(doc.id) });
      await client.invalidateQueries({ queryKey: keys.documents });
      router.push('/admin/legal');
    },
  });
  const submit = () => {
    if (!valid || !effectiveAt) return;
    save.mutation.mutate({
      ...(title !== doc.title ? { title: title.trim() } : {}),
      ...(body !== doc.bodyMarkdown ? { bodyMarkdown: body } : {}),
      ...(effective !== savedEffective ? { effectiveAt: effectiveAt.toISOString() } : {}),
    });
  };
  const explain = { INVALID_STATE: t('legalAdmin.errPublished') };

  return (
    <div className="grid gap-4">
      <FormField
        label={t('legalAdmin.fieldTitle')}
        required
        counter={{ current: title.length, max: TITLE_MAX }}
      >
        <Input value={title} onChange={setTitle} maxLength={TITLE_MAX} testId="app-legal-title" />
      </FormField>
      <div className="sm:max-w-80">
        <DateTimeField
          label={t('legalAdmin.fieldEffective')}
          helper={t('legalAdmin.fieldEffectiveHelper')}
          value={effective}
          onChange={setEffective}
        />
      </div>
      <Tabs
        label={t('legalAdmin.fieldBody')}
        items={[
          { id: 'text', label: t('legalAdmin.tabText') },
          { id: 'preview', label: t('legalAdmin.tabPreview') },
        ]}
        value={tab}
        onChange={setTab}
      >
        <div className="pt-3">
          {tab === 'text' ? (
            <FormField label={t('legalAdmin.fieldBody')} required helper={t('legalAdmin.fieldBodyHelper')}>
              <Input multiline value={body} onChange={setBody} maxLength={BODY_MAX} testId="app-legal-body" />
            </FormField>
          ) : body.trim() ? (
            <div className="rounded-card border border-line-subtle p-4" data-testid="app-legal-preview">
              <h2 className="mb-4 type-title-lg">
                <bdi>{title}</bdi>
              </h2>
              <LegalText markdown={body} lang={doc.locale} />
            </div>
          ) : (
            <p className="text-body-sm text-fg-muted">{t('legalAdmin.previewEmpty')}</p>
          )}
        </div>
      </Tabs>
      {dirty && <p className="text-body-sm text-warning">{t('legalAdmin.unsaved')}</p>}
      <Failure error={save.failure} explain={explain} />
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          label={t('legalAdmin.save')}
          disabled={!dirty || !valid}
          loading={save.mutation.isPending}
          onClick={submit}
          testId="app-legal-save"
        />
        <Button
          iconStart={Send}
          label={t('legalAdmin.publish')}
          disabled={dirty}
          onClick={() => setPublishing(true)}
          testId="app-legal-publish"
        />
        <Button
          variant="danger"
          iconStart={Trash2}
          label={t('legalAdmin.deleteDraft')}
          onClick={() => {
            remove.reset();
            setDeleting(true);
          }}
          testId="app-legal-delete"
        />
      </div>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate()}
        title={t('legalAdmin.deleteTitle')}
        body={t('legalAdmin.deleteBody', {
          document: docName(doc.docType),
          version: doc.version,
          language: language(doc.locale),
        })}
        confirmLabel={t('legalAdmin.deleteDraft')}
        danger
        loading={remove.isPending}
      >
        <Failure error={remove.error} explain={explain} />
      </ConfirmDialog>
      {publishing && <PublishDialog doc={doc} onClose={() => setPublishing(false)} />}
      {save.dialog}
    </div>
  );
}
