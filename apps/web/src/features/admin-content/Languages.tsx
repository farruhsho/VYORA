'use client';

import type { LanguageSettings, UpdateLanguageRequest } from '@platform/contracts';
import { localizationRoutes } from '@platform/contracts/dist/routes/localization.routes';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Switch } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ReasonDialog } from '@/components/ui/Dialog';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { reasonOptions, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { ApiError, describeError } from '@/lib/api/errors';
import { apiFor } from '@/lib/api/client';
import { newId as newIdempotencyKey } from '@/lib/utils/id';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { CardList } from './parts';

const api = apiFor({ localization: localizationRoutes });
const KEY = ['admin', 'content', 'languages'] as const;

type Switchable = 'enabled' | 'isContentLanguage';
interface Change {
  language: LanguageSettings;
  name: Switchable;
  value: boolean;
  /** Made when the person starts the change, so a retry after the password is the same request. */
  key: string;
}

const STATES = ['on', 'off', 'used'] as const;
type StateFilter = (typeof STATES)[number];
const isUsed = (row: LanguageSettings) => row.originalSeriesCount > 0 || row.publishedTrackCount > 0;
/** The languages every text falls back to; the server keeps them on (LanguagesAdminService). */
const FALLBACK_LANGUAGES: ReadonlySet<string> = new Set(['ru', 'en-US']);

/** Why a switch that is on cannot be turned off here, as the server would answer; null when it can. */
function lockOf(
  row: LanguageSettings,
  name: Switchable,
): 'content.languageLockedFallback' | 'content.languageLockedInUse' | null {
  if (!row[name]) return null;
  if (FALLBACK_LANGUAGES.has(row.code)) return 'content.languageLockedFallback';
  if (isUsed(row)) return 'content.languageLockedInUse';
  return null;
}

/** Refusals of the server that this screen can explain in words (INVALID_STATE carries the reason). */
const STATE_TEXT = {
  IN_USE: 'content.languageInUse',
  FALLBACK_LANGUAGE: 'content.languageFallback',
  UNCHANGED: 'content.languageUnchanged',
} as const;

/**
 * A08, the language half: every language of the platform with the titles that use it, and its switches. Switching off
 * needs a reason for the audit log and a fresh sign-in. Adding a language and the interface languages wait for the founder
 * (U-12).
 * The list is short and complete (one row per language), so search and the filter work on the rows that came.
 */
export function Languages() {
  const { t } = useI18n();
  const e = useEconomyText();
  const { values, set } = useUrlFilters(['q', 'state']);
  const query = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => api.localization.listLanguages(undefined, { signal }),
  });
  const [asking, setAsking] = useState<Change | null>(null);
  const change = useOwnerChange({
    run: ({ language, name, value, key, reason }: Change & { reason?: { code: string; text: string } }) =>
      api.localization.updateLanguage({
        params: { languageCode: language.code },
        idempotencyKey: key,
        body: {
          [name]: value,
          ...(reason ? { reasonCode: reason.code as never, reasonText: reason.text } : {}),
        } as UpdateLanguageRequest,
      }),
    invalidate: KEY,
    done: () => t('content.saved'),
  });
  const toggle = (language: LanguageSettings, name: Switchable, value: boolean) => {
    const key = newIdempotencyKey();
    if (value) change.mutation.mutate({ language, name, value, key });
    else setAsking({ language, name, value, key });
  };

  const state = (STATES as readonly string[]).includes(values.state) ? (values.state as StateFilter) : null;
  const needle = values.q.trim().toLowerCase();
  const all = query.data?.items;
  const rows = all?.filter(
    (row) =>
      (!needle ||
        [row.code, row.englishName, row.nativeName].some((text) => text.toLowerCase().includes(needle))) &&
      (state === null ||
        (state === 'on' && row.enabled) ||
        (state === 'off' && !row.enabled) ||
        (state === 'used' && isUsed(row))),
  );
  const filtered = Boolean(needle || state);
  const busy = change.mutation.isPending;

  // A switch the server would refuse to turn off is locked, with the reason under it, before anyone writes a reason.
  const toggleSwitch = (
    row: LanguageSettings,
    name: Switchable,
    label: string,
    testId: string,
    inTable: boolean,
  ) => {
    const lock = lockOf(row, name);
    const hint = lock ? t(lock) : undefined;
    return (
      <div className="grid">
        <Switch
          label={label}
          hideLabel={inTable}
          description={hint}
          checked={row[name]}
          disabled={busy || lock !== null}
          onChange={(value) => toggle(row, name, value)}
          testId={testId}
        />
        {inTable && hint && (
          <span className="max-w-48 text-caption text-fg-muted" aria-hidden>
            {hint}
          </span>
        )}
      </div>
    );
  };
  const switches = (row: LanguageSettings, inTable: boolean) =>
    toggleSwitch(row, 'enabled', t('content.languageEnabled'), `app-language-${row.code}-enabled`, inTable);
  const contentSwitch = (row: LanguageSettings, inTable: boolean) =>
    toggleSwitch(
      row,
      'isContentLanguage',
      t('content.languageContent'),
      `app-language-${row.code}-content`,
      inTable,
    );
  // The interface languages are the founder's decision (U-12): viewers keep the one they chose, so it is shown only.
  const uiSwitch = (row: LanguageSettings, inTable: boolean) => (
    <Switch
      label={t('content.languageUi')}
      hideLabel={inTable}
      description={inTable ? undefined : t('content.languageLockedUi')}
      checked={row.isUiLocale}
      disabled
      onChange={() => undefined}
      testId={`app-language-${row.code}-ui`}
    />
  );
  const usage = (row: LanguageSettings) =>
    t('content.languageUsage', {
      original: row.originalSeriesCount,
      audio: row.audioSeriesCount,
      subtitles: row.subtitleSeriesCount,
    });

  const columns: Column<LanguageSettings>[] = [
    {
      id: 'language',
      header: t('content.language'),
      width: '16rem',
      cell: (row) => (
        <span className="grid">
          <bdi dir={row.direction === 'RTL' ? 'rtl' : 'ltr'} className="justify-self-start text-body-md">
            {row.nativeName}
          </bdi>
          <span className="text-caption text-fg-muted">
            {row.englishName} · <span className="font-mono">{row.code}</span>
          </span>
        </span>
      ),
    },
    { id: 'enabled', header: t('content.languageEnabled'), cell: (row) => switches(row, true) },
    { id: 'content', header: t('content.languageContent'), cell: (row) => contentSwitch(row, true) },
    { id: 'ui', header: t('content.languageUi'), cell: (row) => uiSwitch(row, true) },
    {
      id: 'titles',
      header: t('content.languageTitles'),
      cell: (row) => <span className="text-body-sm">{usage(row)}</span>,
    },
    {
      id: 'tracks',
      header: t('content.languageTracks'),
      align: 'end',
      cell: (row) => row.publishedTrackCount,
    },
  ];

  const askingText = asking
    ? {
        title: t(`content.languageOffTitle_${asking.name}`, { name: asking.language.nativeName }),
        body: t(`content.languageOffBody_${asking.name}`),
      }
    : null;

  return (
    <>
      <PageHeader title={t('content.languagesTitle')} body={t('content.languagesBody')} />
      <Banner variant="info" body={t('content.languagesDecision')} />
      <div className="my-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72">
          <SearchBar
            placeholder={t('content.searchLanguages')}
            value={values.q}
            onChange={(q) => set({ q })}
          />
        </div>
        <div className="w-full sm:w-56">
          <Select
            dense
            ariaLabel={t('content.status')}
            value={values.state}
            onChange={(next) => set({ state: next })}
            options={[
              { value: '', label: `${t('content.status')}: ${t('content.any')}` },
              ...STATES.map((value) => ({ value, label: t(`content.languageState_${value}`) })),
            ]}
          />
        </div>
      </div>
      <ChangeFailure error={change.failure} />
      <div className={rows && rows.length > 0 ? 'hidden md:block' : undefined}>
        <DataTable
          caption={t('content.languagesTitle')}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.code}
          rowLabel={(row) => row.nativeName}
          loading={query.isFetching}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          empty={{
            title: filtered ? t('content.languagesNoResultsTitle') : t('content.languagesEmptyTitle'),
            body: filtered ? t('content.languagesNoResultsBody') : t('content.languagesEmptyBody'),
            variant: filtered ? 'no-results' : 'first-use',
            action: filtered
              ? {
                  label: t('content.clearFilters'),
                  variant: 'secondary',
                  onClick: () => set({ q: '', state: '' }),
                }
              : undefined,
          }}
        />
      </div>
      <CardList
        rows={rows}
        rowKey={(row) => row.code}
        render={(row) => (
          <div
            className="grid gap-1 rounded-card border border-line-subtle bg-surface-1 p-3"
            data-testid="app-language-card"
          >
            <div className="flex flex-wrap items-baseline gap-x-2">
              <bdi dir={row.direction === 'RTL' ? 'rtl' : 'ltr'} className="text-label-lg">
                {row.nativeName}
              </bdi>
              <span className="text-caption text-fg-muted">
                {row.englishName} · <span className="font-mono">{row.code}</span>
              </span>
              {!row.enabled && <Badge variant="warning" label={t('content.languageState_off')} />}
            </div>
            <p className="text-caption text-fg-muted">
              {usage(row)} · {t('content.languageTracksCount', { n: row.publishedTrackCount })}
            </p>
            {switches(row, false)}
            {contentSwitch(row, false)}
            {uiSwitch(row, false)}
          </div>
        )}
      />
      <ReasonDialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={(reason) =>
          asking && change.mutation.mutate({ ...asking, reason }, { onSettled: () => setAsking(null) })
        }
        loading={busy}
        danger
        title={askingText?.title ?? ''}
        body={askingText?.body}
        confirmLabel={t('content.languageTurnOff')}
        reasons={reasonOptions(e)}
      />
      {change.dialog}
    </>
  );
}

function ChangeFailure({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (error === null || error === undefined) return null;
  const state =
    error instanceof ApiError && error.code === 'INVALID_STATE'
      ? (error.details as { currentState?: string } | null)?.currentState
      : undefined;
  const own = state && state in STATE_TEXT ? t(STATE_TEXT[state as keyof typeof STATE_TEXT]) : undefined;
  return (
    <div className="mb-4">
      <Banner variant="danger" body={own ?? describeError(t, error).message} />
    </div>
  );
}
