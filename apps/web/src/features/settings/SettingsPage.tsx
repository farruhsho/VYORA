'use client';

import { ArrowLeft } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { OfflineNotice } from '@/features/account/OfflineNotice';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { SETTINGS, type SettingsEntry } from './pages';

/** Frame of one settings page: a way back on a phone, the list of the other pages beside it on a computer. */
export function SettingsPage({
  current,
  title,
  body,
  children,
}: {
  current?: SettingsEntry['id'];
  title: string;
  body?: string;
  children: ReactNode;
}) {
  const { t, path } = useI18n();
  const { status } = useSession();
  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14">
      <Link
        href={path('/settings')}
        className="-ms-2 mb-2 inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-label-lg text-fg-muted hover:text-fg lg:hidden"
      >
        <ArrowLeft size={20} strokeWidth={1.75} className="flip-rtl" aria-hidden />
        {t('nav.settings')}
      </Link>
      <nav aria-label={t('nav.settings')} className="max-lg:hidden">
        <ul className="sticky top-8 grid gap-1">
          {SETTINGS.filter((entry) => !entry.needsAccount || status !== 'guest').map(
            ({ id, href, label, icon: Icon }) => (
              <li key={id}>
                <Link
                  href={path(href)}
                  aria-current={id === current ? 'page' : undefined}
                  className={clsx(
                    'flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-label-lg',
                    id === current ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  <Icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
                  {t(label)}
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>
      <div className="max-w-160 min-w-0">
        <h1 className="type-display-md">{title}</h1>
        {body && <p className="mt-2 text-body-md text-fg-muted">{body}</p>}
        <div className="mt-8">
          <OfflineNotice />
          <div className="grid gap-12">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** One subject of a settings page. */
export function SettingsSection({
  id,
  title,
  body,
  children,
}: {
  id?: string;
  title: string;
  body?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="type-title-lg">{title}</h2>
      {body && <div className="mt-1 text-body-md text-fg-muted">{body}</div>}
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}
