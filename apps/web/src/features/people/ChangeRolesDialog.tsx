'use client';

import type { AdminSetUserRolesRequest, AdminStaffMember } from '@platform/contracts';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Checkbox } from '@/components/ui/Choice';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { roleLabel } from '@/features/audit/labels';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { ROLES_KEY, STAFF_KEY, peopleApi, useRoleMatrix } from './staffApi';

const REASON_MIN = 10;
const REASON_MAX = 500;

/**
 * The whole new set of roles, as the API takes it. A role the person keeps keeps its end date; a new one has none. The
 * owner role goes through the four-eyes request ROLE_GRANT_OWNER, which an owner decides at once (BR-853, BR-859).
 */
export function rolesRequest(
  member: Pick<AdminStaffMember, 'roles'>,
  chosen: ReadonlySet<string>,
  reasonText: string,
): AdminSetUserRolesRequest {
  const held = new Map(member.roles.map((role) => [role.key, role.expiresAt]));
  return {
    roles: [...chosen].sort().map((key) => ({ key, expiresAt: held.get(key) ?? null })),
    reasonText: reasonText.trim(),
  };
}

export function ChangeRolesDialog({ member, onClose }: { member: AdminStaffMember; onClose: () => void }) {
  const { t, format } = useI18n();
  const { query: matrix, dialog } = useRoleMatrix();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(member.roles.map(({ key }) => key)),
  );
  const [reason, setReason] = useState('');
  const change = useOwnerChange({
    run: (body: AdminSetUserRolesRequest) =>
      peopleApi.admin.setUserRoles({ params: { userId: member.id }, body }),
    invalidate: STAFF_KEY,
    also: ROLES_KEY,
    done: (result) => t(result.outcome === 'EXECUTED' ? 'staffRoles.rolesDone' : 'staffRoles.rolesPending'),
  });
  const before = new Set(member.roles.map(({ key }) => key));
  const changed = chosen.size !== before.size || [...chosen].some((key) => !before.has(key));
  const ready = changed && reason.trim().length >= REASON_MIN;
  const addsOwner = chosen.has('owner') && !before.has('owner');
  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  };
  const confirm = () => {
    if (!ready) return;
    change.mutation.mutate(rolesRequest(member, chosen, reason), { onSuccess: onClose });
  };
  const until = (key: string) => member.roles.find((role) => role.key === key)?.expiresAt ?? null;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        size="md"
        title={t('staffRoles.rolesTitle', { name: member.displayName })}
        description={t('staffRoles.rolesBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('staffRoles.rolesSave'),
          disabled: !ready,
          loading: change.mutation.isPending,
          onClick: confirm,
        }}
        testId="app-staff-roles-dialog"
      >
        <div className="grid gap-4">
          {matrix.isError && !matrix.data ? (
            <ErrorState error={matrix.error} compact onRetry={() => void matrix.refetch()} />
          ) : !matrix.data ? (
            <Skeleton className="h-40" />
          ) : (
            <fieldset className="grid gap-2">
              <legend className="sr-only">{t('staffRoles.detailRoles')}</legend>
              {matrix.data.roles.map((role) => {
                const label = roleLabel(t, role.key);
                const end = until(role.key);
                return (
                  <Checkbox
                    key={role.key}
                    checked={chosen.has(role.key)}
                    onChange={(on) => toggle(role.key, on)}
                    label={label === role.key ? role.name : label}
                    description={
                      end && chosen.has(role.key)
                        ? t('staffRoles.rolesKeptUntil', { date: format.date(end, 'date') })
                        : (role.description ?? undefined)
                    }
                    testId={`app-staff-role-${role.key}`}
                  />
                );
              })}
            </fieldset>
          )}
          {chosen.size === 0 && <Banner variant="warning" body={t('staffRoles.rolesNone')} />}
          {addsOwner && <Banner variant="info" body={t('staffRoles.rolesOwnerNote')} />}
          <FormField
            label={t('staffRoles.rolesReason')}
            required
            helper={t('staffRoles.reasonHelper', { n: REASON_MIN })}
            counter={{ current: reason.length, max: REASON_MAX }}
          >
            <Input multiline value={reason} onChange={setReason} maxLength={REASON_MAX} />
          </FormField>
          <Failure error={change.failure} />
        </div>
      </Dialog>
      {change.dialog}
      {dialog}
    </>
  );
}
