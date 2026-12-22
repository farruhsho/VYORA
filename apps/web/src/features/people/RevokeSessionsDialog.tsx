'use client';

import type { AdminStaffMember, RevokeSecuritySessionsRequest } from '@platform/contracts';
import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { STAFF_KEY, peopleApi } from './staffApi';

const REASON_MIN = 10;
const REASON_MAX = 1000;

/** Ends every session of a staff member, with a reason for the audit log. An owner's sessions: only an owner. */
export function RevokeSessionsDialog({ member, onClose }: { member: AdminStaffMember; onClose: () => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const change = useOwnerChange({
    run: (body: RevokeSecuritySessionsRequest) => peopleApi.security.revokeStaffSessions({ body }),
    invalidate: STAFF_KEY,
    done: (result) => t('staffRoles.revokeDone', { n: result.revokedCount }),
  });
  const ready = reason.trim().length >= REASON_MIN;
  const confirm = () => {
    if (!ready) return;
    change.mutation.mutate(
      { scope: 'USER', userId: member.id, reason: reason.trim() },
      { onSuccess: onClose },
    );
  };
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        size="sm"
        title={t('staffRoles.revokeTitle', { name: member.displayName })}
        description={t('staffRoles.revokeBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('staffRoles.revokeConfirm'),
          variant: 'danger',
          disabled: !ready,
          loading: change.mutation.isPending,
          onClick: confirm,
        }}
        testId="app-staff-revoke-dialog"
      >
        <div className="grid gap-3">
          <FormField
            label={t('staffRoles.revokeReason')}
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
    </>
  );
}
