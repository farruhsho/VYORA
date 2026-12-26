'use client';

import { clsx } from 'clsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoSymbol, Wordmark } from '@/components/brand/Logo';
import { activeHref, type NavItem } from '@/config/nav';
import { useI18n } from '@/i18n/provider';
import { SkipLink } from './SkipLink';

export interface ViewerShellProps {
  tabs: readonly NavItem[];
  /** Desktop rail only. */
  extra?: readonly NavItem[];
  footer?: readonly NavItem[];
  /** Path without the locale. */
  path: string;
  /** Items with something to collect or to fix: a dot, never a number (NAVIGATION 3). */
  dots?: readonly string[];
  /** End of the top bar: language, coins, account. */
  actions?: ReactNode;
  /** The player fills the screen on phones: no top bar and no tabs, from the first paint. */
  immersive?: boolean;
  /** In the component kit: the bars stay inside their frame instead of the window. */
  contained?: boolean;
  children: ReactNode;
}

/** Phone: top bar and bottom tabs. From 840 px: a rail of icons. From 1200 px: a rail with words (NAVIGATION 4). */
export function ViewerShell({
  tabs,
  extra = [],
  footer = [],
  path,
  dots = [],
  actions,
  immersive,
  contained,
  children,
}: ViewerShellProps) {
  const { t, path: localized } = useI18n();
  const active = activeHref([...tabs, ...extra, ...footer], path);
  // One tab is no choice. The bar appears as soon as a second screen exists.
  const showTabs = tabs.length > 1 && !immersive;
  const pin = contained ? 'absolute' : 'fixed';

  const railItem = (item: NavItem) => (
    <li key={item.href}>
      <Link
        href={localized(item.href)}
        aria-current={item.href === active ? 'page' : undefined}
        className={clsx(
          'relative flex items-center rounded-control transition-colors duration-(--vy-duration-fast)',
          'flex-col gap-1 px-1 py-2 text-center text-caption',
          'lg:min-h-12 lg:flex-row lg:gap-4 lg:px-4 lg:py-2 lg:text-start lg:text-label-lg',
          item.href === active ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg',
        )}
      >
        <item.icon
          size={24}
          strokeWidth={1.75}
          className={clsx('shrink-0', item.href === active && 'fill-current/20')}
          aria-hidden
        />
        <span className="max-w-full break-words">{t(item.label)}</span>
        {dots.includes(item.href) && (
          <span className="absolute end-3 top-2 size-2 rounded-full bg-accent lg:static lg:ms-auto" />
        )}
      </Link>
    </li>
  );

  return (
    <div className={clsx('flex flex-col', contained ? 'relative h-full overflow-hidden' : 'min-h-dvh')}>
      {!contained && <SkipLink label={t('common.skipToContent')} />}

      <aside
        className={clsx(
          pin,
          'inset-y-0 start-0 z-(--vy-z-header) hidden w-(--vy-size-sidebar-collapsed) flex-col gap-6 border-e border-line-subtle bg-base px-1 py-5 md:flex',
          'lg:w-(--vy-size-sidebar-width) lg:px-3',
        )}
      >
        <Link
          href={localized('/')}
          className="mx-auto grid min-h-11 place-items-center rounded-control lg:mx-4 lg:justify-items-start"
          aria-label={t('nav.home')}
        >
          <span className="lg:hidden">
            <LogoSymbol size={30} />
          </span>
          <span className="hidden lg:block">
            <Wordmark width={142} />
          </span>
        </Link>
        <nav aria-label={t('nav.main')} className="flex-1 overflow-y-auto">
          <ul className="grid gap-1">{[...tabs, ...extra].map(railItem)}</ul>
        </nav>
        {footer.length > 0 && <ul className="grid gap-1">{footer.map(railItem)}</ul>}
      </aside>

      <div
        className={clsx(
          'flex min-h-0 flex-1 flex-col md:ps-(--vy-size-sidebar-collapsed) lg:ps-(--vy-size-sidebar-width)',
          contained && 'overflow-y-auto',
        )}
      >
        <header
          className={clsx(
            // Opaque: the page scrolled under it showed through the logo. In an installed app it starts below the notch.
            'sticky top-0 z-(--vy-z-sticky) flex h-[calc(var(--vy-size-topbar-height)+env(safe-area-inset-top))] shrink-0 items-center gap-3 bg-base px-4 pt-[env(safe-area-inset-top)] md:px-8',
            immersive ? 'max-md:hidden' : 'max-md:in-data-immersive:hidden',
          )}
        >
          <Link
            href={localized('/')}
            className="grid min-h-11 place-items-center rounded-control md:hidden"
            aria-label={t('nav.home')}
          >
            {/* Below 360 px the wordmark and the account corner (language, coins, avatar) don't fit side by side. */}
            <span className="contents max-[22.5em]:hidden">
              <Wordmark width={118} />
            </span>
            <span className="contents min-[22.5em]:hidden">
              <LogoSymbol size={30} />
            </span>
          </Link>
          <div className="ms-auto flex items-center gap-2">{actions}</div>
        </header>
        <main
          id={contained ? undefined : 'main'}
          tabIndex={-1}
          className={clsx('mx-auto w-full max-w-content flex-1', showTabs && 'max-md:pb-20')}
        >
          {children}
        </main>
      </div>

      {showTabs && (
        <nav
          aria-label={t('nav.sections')}
          className={clsx(
            pin,
            'inset-x-0 bottom-0 z-(--vy-z-header) border-t border-line-subtle bg-surface-1 pb-safe md:hidden',
            'in-data-immersive:hidden',
          )}
          data-testid="app-tabbar"
        >
          <ul className="grid auto-cols-fr grid-flow-col">
            {tabs.map((item) => (
              <li key={item.href}>
                <Link
                  href={localized(item.href)}
                  aria-current={item.href === active ? 'page' : undefined}
                  className={clsx(
                    'relative flex min-h-(--vy-size-tabbar-height) flex-col items-center justify-center gap-0.5 px-1 py-1 text-center text-label-sm outline-offset-[-2px]!',
                    item.href === active ? 'text-fg' : 'text-fg-subtle',
                  )}
                >
                  <span className="relative">
                    <item.icon
                      size={24}
                      strokeWidth={1.75}
                      className={clsx(item.href === active && 'fill-current/24')}
                      aria-hidden
                    />
                    {dots.includes(item.href) && (
                      <span className="absolute -end-1 -top-0.5 size-2 rounded-full bg-accent ring-2 ring-surface-1" />
                    )}
                  </span>
                  <span className="max-w-full break-words">{t(item.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
