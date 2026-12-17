'use client';

import { clsx } from 'clsx';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { VIEWER_EXTRA, VIEWER_FOOTER, VIEWER_TABS } from '@/config/nav';
import { routes } from '@/config/routes';
import { ConsentPrompt } from '@/features/legal/ConsentPrompt';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { ScreenViews } from '@/lib/analytics/ScreenViews';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import Link from 'next/link';
import { LanguageMenu } from './LanguageMenu';
import { LanguageSuggestion } from './LanguageSuggestion';
import { RegionNotServed } from './RegionNotServed';
import { ViewerShell } from './ViewerShell';

const ready = <Item extends { ready: boolean }>(items: readonly Item[]) => items.filter((item) => item.ready);

/** Account corner of the viewer site. */
export function AccountActions() {
  const { t, path } = useI18n();
  const { status, me } = useSession();
  const pathname = usePathname();
  return (
    <>
      <LanguageMenu />
      {status === 'guest' && <Button size="sm" label={t('nav.signIn')} href={path(routes.login(pathname))} />}
      {me && (
        <Link
          href={path('/profile')}
          className="grid size-11 place-items-center rounded-full"
          aria-label={t('nav.account')}
        >
          <Avatar name={me.displayName} />
        </Link>
      )}
    </>
  );
}

/** The viewer shell wired to the address, the session and the screens that exist. */
export function ViewerFrame({ children }: { children: ReactNode }) {
  const { path } = splitLocale(usePathname());
  const { error } = useSession();
  const isRefused = error instanceof ApiError && error.is('REGION_NOT_SERVED');
  return (
    <ViewerShell
      tabs={ready(VIEWER_TABS)}
      extra={ready(VIEWER_EXTRA)}
      footer={ready(VIEWER_FOOTER)}
      path={path}
      actions={<AccountActions />}
    >
      <ScreenViews />
      <LanguageSuggestion />
      {isRefused ? <RegionNotServed /> : children}
      {/* On a phone the question waits for a page without a player: it would lie on the controls. */}
      <div className={clsx('max-md:in-data-immersive:hidden', /\/ep\/\d+$/.test(path) && 'max-md:hidden')}>
        <ConsentPrompt />
      </div>
    </ViewerShell>
  );
}
