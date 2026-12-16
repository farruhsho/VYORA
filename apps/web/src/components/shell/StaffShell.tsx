'use client';

import { LogOut, Menu } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { LogoSymbol } from '@/components/brand/Logo';
import { Avatar } from '@/components/ui/Avatar';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { activeHref, type NavGroup } from '@/config/nav';
import { useI18n } from '@/i18n/provider';
import { SkipLink } from './SkipLink';

export type Environment = 'PRODUCTION' | 'STAGING' | 'DEV';

const ENVIRONMENT: Record<
  Environment,
  { className: string; text: 'nav.envProduction' | 'nav.envStaging' | 'nav.envDev' }
> = {
  PRODUCTION: { className: 'bg-danger-subtle text-danger', text: 'nav.envProduction' },
  STAGING: { className: 'bg-warning-subtle text-warning', text: 'nav.envStaging' },
  DEV: { className: 'bg-info-subtle text-info', text: 'nav.envDev' },
};

export interface StaffShellProps {
  /** Name of the app: Creator Studio or Admin. */
  title: string;
  home: string;
  /** Already reduced to what this person may open. */
  groups: readonly NavGroup[];
  /** The other staff app and the viewer site. */
  links?: readonly { href: string; label: string }[];
  path: string;
  environment: Environment;
  userName: string;
  onSignOut: () => void;
  contained?: boolean;
  children: ReactNode;
}

/** Shell of Studio and Admin. The environment is always on screen, so nobody edits production by mistake (BR-806). */
export function StaffShell({
  title,
  home,
  groups,
  links = [],
  path,
  environment,
  userName,
  onSignOut,
  contained,
  children,
}: StaffShellProps) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const active = activeHref(
    groups.flatMap((group) => group.items),
    path,
  );
  const env = ENVIRONMENT[environment];

  /** `rail`: words are hidden between 840 and 1200 px and stay available to screen readers. */
  const nav = (rail: boolean) => (
    <nav aria-label={title} className="grid gap-5 py-4">
      {groups.map((group, index) => (
        <div key={group.label ?? index}>
          {group.label && (
            <p
              className={clsx(
                'mb-1 px-3 text-label-sm text-fg-subtle',
                rail &&
                  'md:max-lg:mx-3 md:max-lg:h-px md:max-lg:overflow-hidden md:max-lg:bg-line-subtle md:max-lg:p-0 md:max-lg:indent-[-100vw]',
              )}
            >
              {t(group.label)}
            </p>
          )}
          <ul className="grid gap-0.5">
            {group.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={item.href === active ? 'page' : undefined}
                  title={rail ? t(item.label) : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={clsx(
                    'flex min-h-10 items-center gap-3 rounded-control px-3 text-label-lg outline-offset-[-2px]!',
                    rail && 'md:max-lg:justify-center',
                    item.href === active
                      ? 'bg-surface-3 text-fg'
                      : 'text-fg-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  <item.icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
                  <span className={clsx(rail && 'md:max-lg:sr-only')}>{t(item.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
  const others = links.length > 0 && (
    <ul className="grid gap-0.5 border-t border-line-subtle py-3">
      {links.map((link) => (
        <li key={link.href}>
          <Link
            href={link.href}
            className="flex min-h-10 items-center rounded-control px-3 text-label-lg text-fg-muted hover:bg-hover hover:text-fg"
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={clsx('flex flex-col', contained ? 'relative h-full overflow-hidden' : 'min-h-dvh')}>
      {!contained && <SkipLink label={t('common.skipToContent')} />}
      <p
        className={clsx(
          'z-(--vy-z-header) px-4 py-1 text-center text-label-md',
          !contained && 'sticky top-0',
          env.className,
        )}
        role="note"
      >
        {t(env.text)}
      </p>
      <div className={clsx('flex flex-1', contained && 'min-h-0')}>
        <aside
          className={clsx(
            'hidden shrink-0 flex-col overflow-y-auto border-e border-line-subtle bg-surface-1 px-3 md:flex',
            'md:w-(--vy-size-sidebar-collapsed) lg:w-(--vy-size-sidebar-width)',
            !contained && 'sticky top-7 h-[calc(100dvh-1.75rem)]',
          )}
        >
          <Link
            href={home}
            className="mt-3 flex min-h-12 items-center gap-3 rounded-control px-2 md:max-lg:justify-center"
          >
            <LogoSymbol size={24} />
            <span className="type-title-sm md:max-lg:sr-only">{title}</span>
          </Link>
          <div className="flex-1">{nav(true)}</div>
          <div className="md:max-lg:hidden">{others}</div>
        </aside>
        <div className={clsx('flex min-w-0 flex-1 flex-col', contained && 'overflow-y-auto')}>
          <header className="flex h-(--vy-size-topbar-height) shrink-0 items-center gap-2 border-b border-line-subtle px-4 md:px-8">
            <span className="md:hidden">
              <IconButton
                icon={Menu}
                label={t('nav.openMenu')}
                hasPopup="dialog"
                expanded={menuOpen}
                onClick={() => setMenuOpen(true)}
              />
            </span>
            <span className="type-title-sm md:hidden">{title}</span>
            <div className="ms-auto flex min-w-0 items-center gap-3">
              <Avatar name={userName} />
              <bdi className="hidden truncate text-label-lg sm:block">{userName}</bdi>
              <IconButton icon={LogOut} size="sm" directional label={t('nav.signOut')} onClick={onSignOut} />
            </div>
          </header>
          <main
            id={contained ? undefined : 'main'}
            tabIndex={-1}
            className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8"
          >
            {children}
          </main>
        </div>
      </div>
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={title} variant="side">
        {nav(false)}
        {others}
      </Sheet>
    </div>
  );
}

/** Title row of a staff screen. */
export function PageHeader({ title, body, actions }: { title: string; body?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="type-headline-lg">{title}</h1>
        {body && <p className="mt-1 max-w-reading text-body-md text-fg-muted">{body}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </header>
  );
}
