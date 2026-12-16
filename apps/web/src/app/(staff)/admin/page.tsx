import { redirect } from 'next/navigation';
import { hasPermission } from '@platform/contracts/dist/permissions';
import { EmptyState } from '@/components/ui/EmptyState';
import { ADMIN_NAV, visibleGroups } from '@/config/nav';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { readSession } from '@/lib/session/server';

/** Opens the first area this person may use. The dashboard (A01) replaces this page. */
export default async function AdminHome() {
  const session = await readSession();
  // The layout draws the state of a missing session.
  if (session.status !== 'user') return null;
  const { permissions } = session.me;
  const first = visibleGroups(ADMIN_NAV, (permission) => hasPermission(permissions, permission))[0]?.items[0];
  if (first) redirect(first.href);
  const { t } = getI18n(await staffLocale());
  return (
    <EmptyState
      variant="permission"
      level={1}
      title={t('common.forbiddenTitle')}
      body={t('common.forbiddenBody', { permission: 'admin' })}
    />
  );
}
