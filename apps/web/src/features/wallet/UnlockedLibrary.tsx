'use client';

import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { LIBRARY_TABS, libraryPath, type LibraryTab } from '@/features/library/tabs';
import { useI18n } from '@/i18n/provider';
import { UnlockedList } from './UnlockedList';

const LABEL = {
  continue: 'account.tabContinue',
  favorites: 'account.tabFavorites',
  following: 'account.tabFollowing',
  history: 'account.tabHistory',
} as const satisfies Record<LibraryTab, string>;

/** My List on its "Unlocked" tab (V19), with the same heading and tabs as the other tabs of the list. */
export function UnlockedLibrary() {
  const { t, path } = useI18n();
  return (
    <>
      <h1 className="mb-4 type-display-md">{t('nav.myList')}</h1>
      <Tabs
        label={t('nav.myList')}
        value="unlocked"
        items={[
          ...LIBRARY_TABS.map((id) => ({ id, label: t(LABEL[id]), href: path(libraryPath(id)) })),
          { id: 'unlocked', label: t('account.tabUnlocked'), href: path(routes.unlocked) },
        ]}
      />
      <div className="mt-8">
        <OfflineNotice />
        <UnlockedList />
      </div>
    </>
  );
}
