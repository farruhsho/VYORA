'use client';

import { ChevronDown, LogOut, Menu } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { LogoSymbol } from '@/components/brand/Logo';
import { Avatar } from '@/components/ui/Avatar';
import { BESIDE_HELP, HelpTip } from '@/components/ui/HelpTip';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { activeHref, type NavGroup } from '@/config/nav';
import { useI18n } from '@/i18n/provider';
import { SkipLink } from './SkipLink';
import { useMenuGroups } from './useMenuGroups';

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
  /** Already reduced to what this person may open. A group with a name opens and closes, one without stays open. */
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

  const activeGroup = groups.find((group) => group.items.some((item) => item.href === active))?.label;
  const menu = useMenuGroups(activeGroup, path);
  const menuId = useId();
  const side = useRef<HTMLDivElement>(null);
  // With several groups open the marked link can stand outside the picture. Only the menu moves, never the page, and one
  // frame later: the remembered groups open right after the first picture (`useMenuGroups`).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const box = side.current;
      const link = box?.querySelector('[aria-current="page"]');
      if (!box || !link) return;
      const [menuAt, linkAt] = [box.getBoundingClientRect(), link.getBoundingClientRect()];
      if (linkAt.top < menuAt.top || linkAt.bottom > menuAt.bottom)
        box.scrollTop += linkAt.top - menuAt.top - (menuAt.height - linkAt.height) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  const items = (group: NavGroup) =>
    group.items.map((item) => (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={item.href === active ? 'page' : undefined}
          onClick={() => setMenuOpen(false)}
          className={clsx(
            'flex min-h-10 items-center gap-3 rounded-control px-3 py-1.5 text-label-lg outline-offset-[-2px]!',
            item.href === active ? 'bg-surface-3 text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg',
          )}
        >
          <item.icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
          <span className="min-w-0">{t(item.label)}</span>
        </Link>
      </li>
    ));
  /** The menu stands twice in the page, at the side and in the sheet, so `place` keeps the ids apart. */
  const nav = (place: 'side' | 'sheet') => (
    <nav aria-label={title} className="grid gap-1 py-4">
      {groups.map((group, index) => {
        const { label } = group;
        if (!label) {
          return (
            <ul key={index} className="mb-2 grid gap-0.5">
              {items(group)}
            </ul>
          );
        }
        const open = menu.isOpen(label);
        const id = `${menuId}-${place}-${index}`;
        return (
          <div key={label}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              onClick={() => menu.toggle(label, !open)}
              className={clsx(
                'flex min-h-10 w-full items-center justify-between gap-2 rounded-control px-3 py-1.5 text-start text-label-lg outline-offset-[-2px]! hover:bg-hover hover:text-fg',
                // A closed group still shows that the open page is inside.
                label === activeGroup ? 'text-fg' : 'text-fg-muted',
              )}
            >
              <span className="min-w-0">{t(label)}</span>
              <ChevronDown
                size={18}
                strokeWidth={1.75}
                className={clsx(
                  'shrink-0 transition-transform duration-(--vy-duration-fast) motion-reduce:transition-none',
                  open && 'rotate-180',
                )}
                aria-hidden
              />
            </button>
            <ul id={id} hidden={!open} className="mb-2 grid gap-0.5">
              {items(group)}
            </ul>
          </div>
        );
      })}
    </nav>
  );
  const others = links.length > 0 && (
    <ul className="grid gap-0.5">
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
            // 200 px of words, never bare icons: a window of 1103 px keeps 840 px for the board of the studio.
            'hidden w-50 shrink-0 flex-col border-e border-line-subtle bg-surface-1 px-2 md:flex',
            !contained && 'sticky top-7 h-[calc(100dvh-1.75rem)]',
          )}
        >
          <Link
            href={home}
            className="mt-3 flex min-h-12 shrink-0 items-center gap-3 rounded-control px-3 outline-offset-[-2px]!"
          >
            <LogoSymbol size={24} />
            <span className="min-w-0 type-title-sm">{title}</span>
          </Link>
          <div ref={side} className="min-h-0 flex-1 overflow-y-auto">
            {nav('side')}
          </div>
          {others && <div className="shrink-0 border-t border-line-subtle py-3">{others}</div>}
        </aside>
        <div className={clsx('flex min-w-0 flex-1 flex-col', contained && 'overflow-y-auto')}>
          <header className="flex h-(--vy-size-topbar-height) shrink-0 items-center gap-2 border-b border-line-subtle px-4 md:px-6 lg:px-8">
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
            className="min-w-0 flex-1 px-4 py-6 md:px-6 md:py-8 lg:px-8"
          >
            {children}
          </main>
        </div>
      </div>
      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={title}
        variant="side"
        footer={others || undefined}
      >
        {nav('sheet')}
      </Sheet>
    </div>
  );
}

/**
 * Title row of a staff screen. `body` explains the screen and waits behind the «?» beside the title. `bodyVisible` keeps
 * it under the title: for facts about the open record, and for a text that protects money or data (SIMPLE_UI, rule 4).
 */
export function PageHeader({
  title,
  body,
  bodyVisible,
  actions,
}: {
  title: string;
  body?: string;
  bodyVisible?: boolean;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-1">
        <h1 className={clsx('min-w-0 type-headline-lg', body && !bodyVisible && BESIDE_HELP)}>{title}</h1>
        {body && !bodyVisible && <HelpTip about={title}>{body}</HelpTip>}
        {body && bodyVisible && (
          <p className="mt-1 max-w-reading basis-full text-body-md text-fg-muted">{body}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </header>
  );
}
