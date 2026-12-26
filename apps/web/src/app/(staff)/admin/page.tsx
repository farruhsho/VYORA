import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { hasPermission } from '@platform/contracts/dist/permissions';
import { EmptyState } from '@/components/ui/EmptyState';
import { ADMIN_NAV, visibleGroups } from '@/config/nav';
import { OwnerText } from '@/features/economy/OwnerText';
import { OwnerOverview } from '@/features/finance/OwnerOverview';
import { financeText } from '@/features/finance/text';
import { InsightsHome } from '@/features/insights/InsightsHome';
import { getI18n } from '@/i18n/server';
import { staffLocale } from '@/i18n/staff-locale';
import { readSession } from '@/lib/session/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: financeText((await staffLocale()).code)('dashboardTitle') };
}

/**
 * A01. The owner sees the money block (finance.report.read) and, with analytics.platform.read, the viewer block under it.
 * Staff with only the viewer reports see the viewer block; everyone else opens the first area they may use.
 */
export default async function AdminHome() {
  const session = await readSession();
  // The layout draws the state of a missing session.
  if (session.status !== 'user') return null;
  const { permissions } = session.me;
  const viewers = hasPermission(permissions, 'analytics.platform.read');
  if (hasPermission(permissions, 'finance.report.read')) {
    return (
      <OwnerText>
        <OwnerOverview />
        {viewers && (
          <div className="mt-8">
            <InsightsHome standalone={false} />
          </div>
        )}
      </OwnerText>
    );
  }
  if (viewers) return <InsightsHome standalone />;
  const groups = visibleGroups(ADMIN_NAV, (permission) => hasPermission(permissions, permission));
  const money = groups.find(
    (group) => group.label === 'nav.groupMonetization' || group.label === 'nav.groupFinance',
  );
  // The dashboard itself is in the first group; skip it, or this page would open itself again.
  const first = (money ?? groups[0])?.items.find((item) => item.href !== '/admin') ??
    groups.flatMap((group) => group.items).find((item) => item.href !== '/admin');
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
