'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { VIEWER_EXTRA, VIEWER_FOOTER, VIEWER_TABS } from '@/config/nav';
import { routes } from '@/config/routes';
import { ConsentPrompt } from '@/features/legal/ConsentPrompt';
import { CoinChip } from '@/features/wallet/CoinChip';
import { splitLocale } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { ScreenViews } from '@/lib/analytics/ScreenViews';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import Link from 'next/link';
import { LanguageMenu } from './LanguageMenu';
import { LanguageSuggestion } from './LanguageSuggestion';
import { OfflineBanner } from './OfflineBanner';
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
      <CoinChip />
      {status === 'guest' && <Button size="sm" label={t('nav.signIn')} href={path(routes.login(pathname))} />}
      {me && (
        <Link href={path('/profile')} className="grid size-11 place-items-center rounded-full">
          {/* The initials are decoration. A name in aria-label would not contain the letters people see (WCAG 2.5.3). */}
          <span className="sr-only">{t('nav.account')}</span>
          <Avatar name={me.displayName} />
        </Link>
      )}
    </>
  );
}

/**
 * The viewer shell wired to the address, the session and the screens that exist. `offline`: the frame says "You're
 * offline" above the page. The account pages say it in their own words.
 */
export function ViewerFrame({ children, offline = false }: { children: ReactNode; offline?: boolean }) {
  const { path } = splitLocale(usePathname());
  const { error } = useSession();
  const isRefused = error instanceof ApiError && error.is('REGION_NOT_SERVED');
  const isPlayer = /\/ep\/\d+$/.test(path);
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
      {/* The feed and the player say it inside of their frame, where a banner above would push the picture away. */}
      {offline && !isPlayer && path !== '/feed' && <OfflineBanner className="px-4 pt-3 md:px-8 md:pt-4" />}
      {isRefused ? <RegionNotServed /> : children}
      {/*
        On a phone the question waits for a page without a player: it would lie on the controls. Elsewhere it sticks
        to the bottom but keeps its place at the end of the page, so the last row can be scrolled above it and no
        focused control is hidden behind it (WCAG 2.4.11).
      */}
      <div
        className={
          isPlayer ? 'max-md:hidden' : 'max-md:contents max-md:*:sticky! max-md:in-data-immersive:hidden'
        }
      >
        <ConsentPrompt />
      </div>
    </ViewerShell>
  );
}
