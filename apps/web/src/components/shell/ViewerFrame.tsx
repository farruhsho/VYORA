'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { VIEWER_EXTRA, VIEWER_FOOTER, VIEWER_TABS } from '@/config/nav';
import { routes } from '@/config/routes';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import Link from 'next/link';
import { LanguageMenu } from './LanguageMenu';
import { LanguageSuggestion } from './LanguageSuggestion';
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
          href={path(routes.security)}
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
  return (
    <ViewerShell
      tabs={ready(VIEWER_TABS)}
      extra={ready(VIEWER_EXTRA)}
      footer={ready(VIEWER_FOOTER)}
      path={path}
      actions={<AccountActions />}
    >
      <LanguageSuggestion />
      {children}
    </ViewerShell>
  );
}
