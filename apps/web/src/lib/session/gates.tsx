import type { PermissionName } from '@platform/contracts/dist/permissions';
import { hasPermission } from '@platform/contracts/dist/permissions';
import type { Me } from '@platform/contracts';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { routes } from '@/config/routes';
import { localizePath } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import type { Locale } from '@/i18n/locales';
import { SecondFactorNeeded } from './SecondFactorNeeded';
import { SessionRecovery } from './SessionRecovery';
import { SessionUnavailable } from './SessionUnavailable';
import { currentPath, isStaff, needsSecondFactor, readSession } from './server';

/**
 * Guards of NAVIGATION 8 for layouts and pages. They decide what is drawn, never what is allowed: the API checks every
 * call. A layout is not rendered again on a click inside it, so a page with its own permission uses its own gate.
 */
async function withSession(locale: Locale, render: (me: Me) => ReactNode): Promise<ReactNode> {
  const session = await readSession();
  switch (session.status) {
    case 'anonymous':
      return redirect(localizePath(routes.login(await currentPath()), locale));
    case 'expired':
      return <SessionRecovery />;
    case 'unavailable':
      return <SessionUnavailable />;
    case 'user':
      return render(session.me);
  }
}

/** G-ACCOUNT. */
export function AccountGate({ locale, children }: { locale: Locale; children: ReactNode }) {
  return withSession(locale, () => children);
}

/** G-STAFF. Other people get a 404: they must not learn that the area exists. */
export async function StaffGate({ children }: { children: ReactNode }) {
  return withSession(await staffLocale(), (me) => {
    if (!isStaff(me)) notFound();
    if (needsSecondFactor(me)) return <SecondFactorNeeded enrolled={me.mfa.enabled} />;
    return children;
  });
}

/** G-PERM. Shows which permission is missing instead of the page. Use it inside of a StaffGate. */
export async function PermissionGate({
  permission,
  children,
}: {
  permission: PermissionName | readonly PermissionName[];
  children: ReactNode;
}) {
  const locale = await staffLocale();
  return withSession(locale, (me) => {
    if (hasPermission(me.permissions, permission)) return children;
    const { t } = getI18n(locale);
    const names = typeof permission === 'string' ? [permission] : permission;
    return (
      <EmptyState
        variant="permission"
        level={1}
        title={t('common.forbiddenTitle')}
        body={t('common.forbiddenBody', { permission: names.join(' / ') })}
      />
    );
  });
}
