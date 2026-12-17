'use client';

import { OfflineNotice } from '@/features/account/OfflineNotice';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { SETTINGS } from './pages';
import { Rows } from './Rows';

export function SettingsIndex() {
  const { t, path } = useI18n();
  const { status } = useSession();
  return (
    <div className="max-w-160">
      <h1 className="mb-8 type-display-md">{t('nav.settings')}</h1>
      <OfflineNotice />
      <Rows
        rows={SETTINGS.filter((entry) => !entry.needsAccount || status === 'user').map((entry) => ({
          href: path(entry.href),
          label: t(entry.label),
          hint: t(entry.hint),
          icon: entry.icon,
        }))}
      />
    </div>
  );
}
