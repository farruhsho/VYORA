'use client';

import type { AdminSetting, AdminSettingChange, AdminUpdateSettingsResult } from '@platform/contracts';
import { settingSpec, type SettingKey } from '@platform/contracts/dist/settings';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { History, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { BESIDE_HELP, HelpTip } from '@/components/ui/HelpTip';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { api, keys } from '@/features/economy/api';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { ApiError, describeError } from '@/lib/api/errors';
import { ValueEditor } from './ValueEditor';
import { displayValue, draftErrors, sameValue, settingLabel, settingShape } from './values';

/** A key kept in a table of its own: the page that edits that table leaves it out of its settings list. */
export const managedHere = (key: SettingKey): boolean => settingSpec(key).table !== undefined;

/** A subheading of a long list; a key goes under the first group that takes it. */
export interface SettingGroup {
  id: string;
  title: string;
  match: (key: SettingKey) => boolean;
}

export function useAdminSettings() {
  return useQuery({
    queryKey: keys.settings,
    queryFn: ({ signal }) => api.admin.listSettings({ query: {} }, { signal }),
  });
}

/**
 * A group of settings with their value, version and author. Each one is edited on its own: preview of the effect, then
 * a new version. Keys the person may not read are not listed; keys they may not change have no edit button.
 */
export function SettingsList({
  title,
  body,
  bodyVisible,
  include,
  testId,
  groups,
  searchable = false,
  find = '',
}: {
  title: string;
  body?: string;
  /** For a text that protects money or access: it stays in sight instead of waiting behind the «?». */
  bodyVisible?: boolean;
  include: (key: SettingKey) => boolean;
  testId?: string;
  /** Subheadings for a long list. Keys no group takes go under "Other". */
  groups?: readonly SettingGroup[];
  /** A filter by name or key, for a list too long to scan on a phone. */
  searchable?: boolean;
  /** What the filter starts with, for a link to one setting. */
  find?: string;
}) {
  const e = useEconomyText();
  const query = useAdminSettings();
  const [editing, setEditing] = useState<SettingKey | null>(null);
  const [history, setHistory] = useState<AdminSetting | null>(null);
  const [search, setSearch] = useState(find);
  const needle = search.trim().toLowerCase();
  const included = query.data?.items.filter(({ key }) => include(key));
  const items = included?.filter(
    (setting) =>
      !needle ||
      setting.key.toLowerCase().includes(needle) ||
      settingLabel(e, setting.key, setting.description).toLowerCase().includes(needle),
  );
  const sections = items && groupSettings(items, groups, e('settingsGroupOther'));
  const row = (setting: AdminSetting) => (
    <SettingRow
      key={setting.key}
      setting={setting}
      onEdit={() => setEditing(setting.key)}
      onHistory={() => setHistory(setting)}
    />
  );
  const current = editing ? query.data?.items.find(({ key }) => key === editing) : undefined;

  return (
    <section aria-labelledby={`${testId ?? title}-title`} data-testid={testId} className="grid gap-3">
      <header className="flex flex-wrap items-center gap-x-1">
        <h2
          id={`${testId ?? title}-title`}
          className={clsx('min-w-0 type-title-md', body && !bodyVisible && BESIDE_HELP)}
        >
          {title}
        </h2>
        {body && !bodyVisible && <HelpTip about={title}>{body}</HelpTip>}
        {body && bodyVisible && (
          <p className="mt-1 max-w-reading basis-full text-body-sm text-fg-muted">{body}</p>
        )}
      </header>
      {searchable && included && included.length > 0 && (
        <FormField label={e('settingsSearch')}>
          <Input type="search" value={search} onChange={setSearch} autoComplete="off" />
        </FormField>
      )}
      {query.isError && !query.data ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : !items ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : items.length === 0 ? (
        needle ? (
          <EmptyState compact title={e('settingsSearchNone')} body={e('settingsSearchNoneBody')} />
        ) : (
          <EmptyState
            compact
            variant="permission"
            title={e('settingsNoneTitle')}
            body={e('settingsNoneBody')}
          />
        )
      ) : sections ? (
        <div className="grid gap-6">
          {sections.map((group) => (
            <div key={group.id} className="grid gap-2" data-testid="app-setting-group">
              <h3 className="type-title-sm">{group.title}</h3>
              <ul className="divide-y divide-line-subtle border-y border-line-subtle">
                {group.items.map(row)}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">{items.map(row)}</ul>
      )}
      {current && <EditSetting key={current.key} setting={current} onClose={() => setEditing(null)} />}
      <VersionsSheet setting={history} onClose={() => setHistory(null)} />
    </section>
  );
}

function groupSettings(
  items: readonly AdminSetting[],
  groups: readonly SettingGroup[] | undefined,
  other: string,
): { id: string; title: string; items: AdminSetting[] }[] | null {
  if (!groups) return null;
  const sections = [...groups, { id: 'other', title: other, match: () => true }].map((group) => ({
    ...group,
    items: [] as AdminSetting[],
  }));
  for (const item of items) sections.find((group) => group.match(item.key))!.items.push(item);
  return sections.filter((group) => group.items.length > 0);
}

function SettingRow({
  setting,
  onEdit,
  onHistory,
}: {
  setting: AdminSetting;
  onEdit: () => void;
  onHistory: () => void;
}) {
  const e = useEconomyText();
  const { format } = useI18n();
  const shape = settingShape(setting.key);
  const label = settingLabel(e, setting.key, setting.description);
  return (
    <li
      className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
      data-testid="app-setting"
      data-key={setting.key}
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="text-body-md" title={setting.key}>
          {label}
        </p>
        <SettingHint settingKey={setting.key} />
      </div>
      <div className="min-w-0 flex-[1_1_12rem]">
        {setting.managedBy ? (
          // The API sends the default of the contract for these keys; the live value is in their own table.
          <p className="text-body-sm text-fg-muted" data-testid="app-setting-value">
            {e(`managedBy_${setting.managedBy}`)}
          </p>
        ) : (
          <>
            <p className="text-body-md tabular-nums [overflow-wrap:anywhere]" data-testid="app-setting-value">
              {displayValue(setting.value, shape, e, format)}
            </p>
            <p className="text-caption text-fg-muted">
              {setting.version === 0
                ? e('neverChanged')
                : e('versionBy', {
                    version: setting.version,
                    name: setting.updatedBy?.displayName ?? e('system'),
                    when: setting.updatedAt ? format.date(setting.updatedAt, 'dateTime') : '',
                  })}
            </p>
          </>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        {!setting.managedBy && setting.canEdit && (
          <Button
            variant="secondary"
            iconStart={Pencil}
            label={e('edit')}
            ariaLabel={e('editNamed', { name: label })}
            onClick={onEdit}
          />
        )}
        {setting.version > 0 && (
          <Button
            variant="ghost"
            iconStart={History}
            label={e('history')}
            ariaLabel={e('historyNamed', { name: label })}
            onClick={onHistory}
          />
        )}
      </div>
    </li>
  );
}

/** Where a setting is easy to confuse with another one, a line under its name that says which is which. */
const HINTS: Partial<
  Record<SettingKey, { text: 'hintAutoUnlockDaily'; link: string; linkText: 'hintAutoUnlockLink' }>
> = {
  'access.auto_unlock_daily_max': {
    text: 'hintAutoUnlockDaily',
    link: '/admin/rewards',
    linkText: 'hintAutoUnlockLink',
  },
};

function SettingHint({ settingKey }: { settingKey: SettingKey }) {
  const e = useEconomyText();
  const hint = HINTS[settingKey];
  if (!hint) return null;
  return (
    <p className="text-caption text-fg-muted" data-testid="app-setting-hint">
      {e(hint.text)}{' '}
      <Link href={hint.link} className="text-link underline underline-offset-4">
        {e(hint.linkText)}
      </Link>
    </p>
  );
}

type Step =
  | { name: 'edit' }
  | { name: 'preview'; result: AdminUpdateSettingsResult }
  | { name: 'conflict'; mine: unknown };

/**
 * Edit, preview, save. The preview is a real check by the server, so the save refuses nothing the preview accepted
 * (bounds, a time zone that the database does not know). When someone saved first, both values stay on screen.
 */
export function EditSetting({ setting, onClose }: { setting: AdminSetting; onClose: () => void }) {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const shape = settingShape(setting.key);
  const label = settingLabel(e, setting.key, setting.description);
  const [draft, setDraft] = useState<unknown>(setting.value);
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(setting.version);
  const [step, setStep] = useState<Step>({ name: 'edit' });
  const [checked, setChecked] = useState(false);
  const errors = checked ? draftErrors(setting.key, draft, e) : {};
  const unchanged = sameValue(draft, setting.value) && version === setting.version;

  const send = (dryRun: boolean) =>
    confirmed(() =>
      api.admin.updateSettings({
        body: {
          // Keys managed in their own tables have no edit button, so this key is editable here.
          changes: [
            { key: setting.key as AdminSettingChange['key'], value: draft, expectedVersion: version },
          ],
          dryRun,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      }),
    );
  const onConflict = async (error: unknown) => {
    if (!(error instanceof ApiError) || !error.is('VERSION_CONFLICT')) return;
    await client.invalidateQueries({ queryKey: keys.settings });
    setStep({ name: 'conflict', mine: draft });
  };
  const preview = useMutation({
    mutationFn: () => send(true),
    onSuccess: (outcome) => {
      if (outcome.outcome === 'EXECUTED') setStep({ name: 'preview', result: outcome.result });
    },
    onError: onConflict,
  });
  const save = useMutation({
    mutationFn: () => send(false),
    onSuccess: async (outcome) => {
      // Settings feed other answers too, such as the reset zone of the reward rules.
      await client.invalidateQueries({ queryKey: ['admin'] });
      toast.show(
        outcome.outcome === 'PENDING_APPROVAL'
          ? { message: e('sentForApproval') }
          : { message: e('savedSetting', { name: label }), variant: 'success' },
      );
      onClose();
    },
    onError: onConflict,
  });
  const failure = visibleError(save.error ?? preview.error);
  const conflictFree = failure instanceof ApiError && failure.is('VERSION_CONFLICT') ? null : failure;
  const latest = client
    .getQueryData<{ items: AdminSetting[] }>(keys.settings)
    ?.items.find(({ key }) => key === setting.key);

  const toPreview = () => {
    setChecked(true);
    if (Object.keys(draftErrors(setting.key, draft, e)).length === 0) preview.mutate();
  };

  const actions =
    step.name === 'preview'
      ? {
          primaryAction: { label: e('saveVersion'), loading: save.isPending, onClick: () => save.mutate() },
          secondaryAction: { label: t('common.back'), onClick: () => setStep({ name: 'edit' }) },
        }
      : step.name === 'conflict'
        ? {
            primaryAction: {
              label: e('checkMineAgain'),
              loading: preview.isPending,
              onClick: () => {
                setVersion(latest?.version ?? version);
                setStep({ name: 'edit' });
              },
            },
            secondaryAction: { label: e('takeTheirs'), onClick: onClose },
          }
        : {
            primaryAction: {
              label: e('previewEffect'),
              loading: preview.isPending,
              disabled: unchanged,
              onClick: toPreview,
            },
            secondaryAction: { label: t('common.cancel'), onClick: onClose },
          };

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!save.isPending}
        title={label}
        description={<span className="type-mono-md text-caption">{setting.key}</span>}
        testId="app-edit-setting"
        {...actions}
      >
        <div className="grid gap-4">
          {conflictFree !== null && conflictFree !== undefined && (
            <Banner variant="danger" body={describeError(t, conflictFree).message} />
          )}
          {step.name === 'conflict' && (
            <Banner
              variant="warning"
              title={e('conflictTitle')}
              body={
                <span data-testid="app-setting-conflict">
                  {e('conflictBody', {
                    theirs: latest ? displayValue(latest.value, shape, e, format) : e('notSet'),
                    name: latest?.updatedBy?.displayName ?? e('someoneElse'),
                    version: latest?.version ?? 0,
                    mine: displayValue(step.mine, shape, e, format),
                  })}
                </span>
              }
            />
          )}
          {step.name === 'preview' && <PreviewOf setting={setting} result={step.result} />}
          {step.name === 'edit' && (
            <>
              <ValueEditor
                shape={shape}
                value={draft}
                onChange={setDraft}
                label={e('newValue')}
                errors={errors}
                helper={e('nowValue', { value: displayValue(setting.value, shape, e, format) })}
              />
              <FormField
                label={e('note')}
                helper={e('noteHelper')}
                counter={{ current: note.length, max: 1000 }}
              >
                <Input multiline value={note} onChange={setNote} maxLength={1000} />
              </FormField>
            </>
          )}
        </div>
      </Dialog>
      {dialog}
    </>
  );
}

function PreviewOf({ setting, result }: { setting: AdminSetting; result: AdminUpdateSettingsResult }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const shape = settingShape(setting.key);
  const next = result.settings.find(({ key }) => key === setting.key);
  return (
    <div className="grid gap-3" data-testid="app-setting-preview">
      <p className="text-body-md">
        {e('previewLine', {
          before: displayValue(setting.value, shape, e, format),
          after: displayValue(next?.value, shape, e, format),
        })}
      </p>
      {result.affected.length > 0 ? (
        <ul className="grid gap-1 text-body-sm text-fg-muted">
          {result.affected.map(({ entity, count }) => (
            <li key={entity}>{e(`affected_${entity}`, { n: count })}</li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-fg-muted">{e('affectedNone')}</p>
      )}
      <p className="text-body-sm text-fg-muted">{e('previewVersion', { version: setting.version + 1 })}</p>
    </div>
  );
}

function VersionsSheet({ setting, onClose }: { setting: AdminSetting | null; onClose: () => void }) {
  const e = useEconomyText();
  const { format } = useI18n();
  const versions = useInfiniteQuery({
    queryKey: keys.versions(setting?.key ?? ''),
    enabled: setting !== null,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.admin.listSettingVersions(
        { params: { settingKey: setting!.key }, query: { cursor: pageParam, limit: 20 } },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  if (!setting) return null;
  const shape = settingShape(setting.key);
  const rows = versions.data?.pages.flatMap((page) => page.items);
  return (
    <Sheet
      open
      onClose={onClose}
      variant="side"
      title={e('historyOf', { name: settingLabel(e, setting.key, setting.description) })}
    >
      {versions.isError && !rows ? (
        <ErrorState error={versions.error} compact onRetry={() => void versions.refetch()} />
      ) : !rows ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : rows.length === 0 && setting.version >= 1 ? (
        // The value was set without a recorded change (the seed, version 1): show that version from the setting itself.
        <ol className="divide-y divide-line-subtle" data-testid="app-setting-versions">
          <li className="grid gap-1 py-3" data-testid="app-setting-version-initial">
            <p className="text-label-lg">{e('versionNumber', { version: setting.version })}</p>
            <p className="text-body-md break-words tabular-nums">
              {displayValue(setting.value, shape, e, format)}
            </p>
            <p className="text-caption text-fg-muted">
              {e('changedByAt', {
                name: setting.updatedBy?.displayName ?? e('system'),
                when: setting.updatedAt ? format.date(setting.updatedAt, 'dateTime') : '',
              })}
            </p>
            <p className="text-body-sm text-fg-muted">{e('historyInitialNote')}</p>
          </li>
        </ol>
      ) : rows.length === 0 ? (
        <EmptyState compact title={e('historyEmptyTitle')} body={e('historyEmptyBody')} />
      ) : (
        <ol className="divide-y divide-line-subtle" data-testid="app-setting-versions">
          {rows.map((row) => (
            <li key={row.auditId} className="grid gap-1 py-3">
              <p className="text-label-lg">{e('versionNumber', { version: row.version })}</p>
              <p className="text-body-md break-words tabular-nums">
                {displayValue(row.value, shape, e, format)}
              </p>
              <p className="text-caption text-fg-muted">
                {e('changedByAt', {
                  name: row.changedBy?.displayName ?? e('system'),
                  when: format.date(row.changedAt, 'dateTime'),
                })}
              </p>
              {row.note && <p className="text-body-sm text-fg-muted">{row.note}</p>}
            </li>
          ))}
        </ol>
      )}
      {versions.hasNextPage && (
        <div className="mt-4">
          <Button
            variant="secondary"
            label={e('showOlder')}
            loading={versions.isFetchingNextPage}
            onClick={() => void versions.fetchNextPage()}
          />
        </div>
      )}
    </Sheet>
  );
}
