'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ADMIN_NAV, ADMIN_SHORTCUTS, STUDIO_NAV, visibleGroups } from '@/config/nav';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { StaffShell, type Environment } from './StaffShell';

/** Studio or Admin, with the entries this person may open. */
export function StaffFrame({
  app,
  environment,
  children,
}: {
  app: 'studio' | 'admin';
  environment: Environment;
  children: ReactNode;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const { me, can, signOut } = useSession();
  const studio = visibleGroups(STUDIO_NAV, can);
  const admin = visibleGroups(ADMIN_NAV, can);
  // The shortcuts come right after the overview, where they are seen without scrolling the menu.
  const [overview, ...rest] = ADMIN_NAV;
  const adminMenu = visibleGroups([overview!, ...ADMIN_SHORTCUTS, ...rest], can);
  const other = app === 'studio' ? admin : studio;
  const otherHome = other[0]?.items[0];
  return (
    <StaffShell
      title={t(app === 'studio' ? 'nav.studio' : 'nav.admin')}
      home={app === 'studio' ? '/studio' : '/admin'}
      groups={app === 'studio' ? studio : adminMenu}
      links={[
        ...(otherHome
          ? [{ href: otherHome.href, label: t(app === 'studio' ? 'nav.admin' : 'nav.studio') }]
          : []),
        // Their own two-step sign-in, sessions and devices: the same page as for viewers.
        { href: `/${locale.segment}/settings/security`, label: t('nav.security') },
        { href: `/${locale.segment}/discover`, label: t('nav.viewerSite') },
      ]}
      path={pathname}
      environment={environment}
      userName={me?.displayName ?? ''}
      onSignOut={() => void signOut()}
    >
      {children}
    </StaffShell>
  );
}
