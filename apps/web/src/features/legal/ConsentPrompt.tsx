'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { authPaths } from '@/features/auth/addresses';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';
import { hasAnswered, useConsents } from './useConsents';

/** Pages where the question would cover the answer to it. */
const QUIET = ['/legal', '/settings/privacy'];

/**
 * Asks once about optional data, where the law wants an answer first. Both answers weigh the same: one tap, the same
 * button, the same size. The page behind stays usable, and until there is an answer nothing optional is sent.
 *
 * The signal "Global Privacy Control" of a browser is an answer too, and it is written down without a question.
 */
export function ConsentPrompt() {
  const { t, path } = useI18n();
  const here = splitLocale(usePathname()).path;
  const { query, record } = useConsents();
  const state = query.data;

  const signalled = useRef(false);
  const { mutate } = record;
  useEffect(() => {
    const isOn = (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
    if (!isOn || !state || signalled.current || hasAnswered(state, 'DO_NOT_SELL_SHARE')) return;
    signalled.current = true;
    mutate({ source: 'GPC_SIGNAL', choices: [{ purpose: 'DO_NOT_SELL_SHARE', granted: true }] });
  }, [state, mutate]);

  if (!state?.cmpRequired || hasAnswered(state, 'ANALYTICS')) return null;
  if (QUIET.some((area) => here === area || here.startsWith(`${area}/`))) return null;

  const answer = (granted: boolean) =>
    !record.isPending &&
    mutate({
      choices: [
        { purpose: 'ANALYTICS', granted },
        { purpose: 'PERSONALIZED_ADS', granted },
      ],
    });
  const choice = record.variables?.choices[0]?.granted;
  return (
    <section
      aria-labelledby="app-consent-title"
      data-testid="app-consent"
      className="fixed inset-x-0 bottom-[calc(var(--vy-size-tabbar-height)+env(safe-area-inset-bottom))] z-(--vy-z-toast) border-t border-line bg-surface-2 shadow-e4 md:inset-x-auto md:start-6 md:bottom-6 md:max-w-md md:rounded-dialog md:border"
    >
      <div className="grid gap-4 p-6">
        <div>
          <h2 id="app-consent-title" className="type-title-lg">
            {t('account.consentTitle')}
          </h2>
          <p className="mt-2 text-body-sm text-fg-muted">
            {t('account.consentBody')}{' '}
            <a href={path(authPaths.legal('privacy'))} className="text-link underline underline-offset-4">
              {t('account.docPrivacy')}
            </a>
          </p>
        </div>
        {record.error && <Banner variant="danger" body={describeError(t, record.error).message} />}
        <div className="grid grid-cols-2 gap-3">
          <Button
            label={t('account.consentRefuse')}
            loading={record.isPending && choice === false}
            onClick={() => answer(false)}
          />
          <Button
            label={t('account.consentAllow')}
            loading={record.isPending && choice === true}
            onClick={() => answer(true)}
          />
        </div>
        <Button variant="link" label={t('account.consentChoose')} href={path('/settings/privacy')} />
      </div>
    </section>
  );
}
