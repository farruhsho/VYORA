'use client';

import { PageHeader } from '@/components/shell/StaffShell';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { RoleMatrix } from './RoleMatrix';
import { StaffList } from './StaffList';

/** A04: the staff list and the read-only matrix of roles, as two tabs whose choice lives in the address. */
export function StaffRoles() {
  const { t } = useI18n();
  const { values, set } = useUrlFilters(['tab']);
  const tab = values.tab === 'matrix' ? 'matrix' : 'staff';
  return (
    <>
      <PageHeader title={t('staffRoles.title')} body={t('staffRoles.body')} />
      <Tabs
        label={t('staffRoles.tabsLabel')}
        value={tab}
        onChange={(next) => set({ tab: next === 'matrix' ? 'matrix' : '' })}
        items={[
          { id: 'staff', label: t('staffRoles.tabStaff') },
          { id: 'matrix', label: t('staffRoles.tabMatrix') },
        ]}
        className="mb-6"
      >
        {tab === 'matrix' ? <RoleMatrix /> : <StaffList />}
      </Tabs>
    </>
  );
}
