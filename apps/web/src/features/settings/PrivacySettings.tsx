'use client';

import type { ConsentState } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { QueryView } from '@/features/account/QueryView';
import { asAction } from '@/features/account/request';
import { authPaths } from '@/features/auth/addresses';
import { REFUSAL_KEY } from '@/features/auth/refusal';
import { allows, useConsents } from '@/features/legal/useConsents';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { DataExport } from './DataExport';
import { Rows } from './Rows';
import { SettingsPage, SettingsSection } from './SettingsPage';

const api = apiFor({ auth: authRoutes });

/** V24, privacy: for guests and accounts. */
export function PrivacySettings() {
  const { t, path } = useI18n();
  const { status } = useSession();
  return (
    <SettingsPage current="privacy" title={t('account.privacyTitle')}>
      <SettingsSection title={t('account.choicesTitle')} body={t('account.choicesBody')}>
        <Choices />
      </SettingsSection>
      {status === 'user' && <DataExport />}
      {status === 'guest' && <ClearDevice />}
      <Rows
        label={t('account.documents')}
        rows={[
          { href: path(authPaths.legal('privacy')), label: t('account.docPrivacy') },
          { href: path(authPaths.legal('terms')), label: t('account.docTerms') },
        ]}
      />
    </SettingsPage>
  );
}

/** Why the switch for ads cannot be turned on (BR-1404). */
const NO_ADS_CHOICE = { MINOR: 'account.adsMinor', AGE_UNKNOWN: 'account.adsUnknown' } as const;

function Choices() {
  const { t } = useI18n();
  const { query, record } = useConsents();
  const sent = record.isPending ? record.variables.choices[0] : undefined;
  return (
    <QueryView
      query={query}
      compact
      skeleton={
        <LoadingRegion className="grid gap-4">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      }
    >
      {(state: ConsentState) => {
        const ads = state.personalizedAds;
        const closed = ads === 'MINOR' || ads === 'AGE_UNKNOWN';
        return (
          <div className="divide-y divide-line-subtle border-y border-line-subtle">
            <div className="py-2">
              <Switch
                label={t('account.usage')}
                description={t('account.usageHelp')}
                checked={sent?.purpose === 'ANALYTICS' ? sent.granted : allows(state, 'ANALYTICS')}
                onChange={(granted) => record.mutate({ choices: [{ purpose: 'ANALYTICS', granted }] })}
              />
            </div>
            <div className="py-2">
              <Switch
                label={t('account.ads')}
                description={t(closed ? NO_ADS_CHOICE[ads] : 'account.adsHelp')}
                disabled={closed}
                checked={sent?.purpose === 'PERSONALIZED_ADS' ? sent.granted : ads === 'ALLOWED'}
                onChange={(granted) =>
                  record.mutate({
                    choices: [
                      { purpose: 'PERSONALIZED_ADS', granted },
                      // The general refusal of a browser signal would win over the yes that was just given.
                      ...(granted ? [{ purpose: 'DO_NOT_SELL_SHARE', granted: false } as const] : []),
                    ],
                  })
                }
              />
            </div>
          </div>
        );
      }}
    </QueryView>
  );
}

/** What clearing leaves in place: the 24-hour block of the age gate (BR-1401) is a rule, not the visitor's data. */
const kept = (key: string) => !key.startsWith('app_') || key === REFUSAL_KEY;

/** GUEST-005: what a visitor without an account left behind, on the server and in this browser. */
function ClearDevice() {
  const { t, path } = useI18n();
  const [open, setOpen] = useState(false);
  const clear = useMutation({
    ...asAction,
    mutationFn: () => api.auth.deleteGuestSession(),
    onSuccess: () => {
      for (const store of [localStorage, sessionStorage]) {
        for (const key of Object.keys(store)) if (!kept(key)) store.removeItem(key);
      }
      window.location.assign(path('/'));
    },
  });
  return (
    <SettingsSection title={t('account.clearTitle')} body={t('account.clearBody')}>
      <Button label={t('account.clearSubmit')} onClick={() => setOpen(true)} />
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('account.clearConfirm')}
        body={t('account.clearConfirmBody')}
        confirmLabel={t('account.clearSubmit')}
        danger
        loading={clear.isPending || clear.isSuccess}
        onConfirm={() => clear.mutate()}
      />
    </SettingsSection>
  );
}
