'use client';

import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { authPaths } from '@/features/auth/addresses';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { ContinueList } from './ContinueList';
import { Favorites } from './Favorites';
import { Following } from './Following';
import { History } from './History';
import { LIBRARY_TABS, libraryPath, type LibraryTab } from './tabs';

const LABEL = {
  continue: 'account.tabContinue',
  favorites: 'account.tabFavorites',
  following: 'account.tabFollowing',
  history: 'account.tabHistory',
} as const satisfies Record<LibraryTab, string>;

const CONTENT = {
  continue: ContinueList,
  favorites: Favorites,
  following: Following,
  history: History,
} as const satisfies Record<LibraryTab, () => React.ReactNode>;

/** My List: V19 to V21. Guests have one too, it ends with this browser. */
export function Library({ tab }: { tab: LibraryTab }) {
  const { t, path } = useI18n();
  const { status } = useSession();
  const Content = CONTENT[tab];
  const here = path(libraryPath(tab));
  return (
    <>
      <h1 className="mb-4 type-display-md">{t('nav.myList')}</h1>
      <Tabs
        label={t('nav.myList')}
        value={tab}
        items={[
          ...LIBRARY_TABS.map((id) => ({ id, label: t(LABEL[id]), href: path(libraryPath(id)) })),
          // V19: the fifth tab of My List lives in features/wallet, with the same bar.
          { id: 'unlocked', label: t('account.tabUnlocked'), href: path(routes.unlocked) },
        ]}
      />
      <div className="mt-8">
        <OfflineNotice />
        {status === 'guest' && tab !== 'following' && (
          <p className="mb-8 text-body-md text-fg-muted">
            {t.rich(
              'account.guestKeeps',
              {},
              {
                a: (children, key) => (
                  <a
                    key={key}
                    href={path(authPaths.register(here, 'library'))}
                    className="text-link underline underline-offset-4"
                  >
                    {children}
                  </a>
                ),
              },
            )}
          </p>
        )}
        <Content />
      </div>
    </>
  );
}
