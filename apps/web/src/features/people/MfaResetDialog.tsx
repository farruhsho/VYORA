'use client';

import type { AdminStaffMember, ResetSecurityMfaRequest, SecurityMfaReset } from '@platform/contracts';
import { useState } from 'react';
import { Dialog, ReasonDialog } from '@/components/ui/Dialog';
import { Failure, reasonOptions, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { STAFF_KEY, peopleApi } from './staffApi';

/**
 * Resets the second factor of a person on the list. A staff member keeps two steps: the answer carries one one-time
 * code, shown here once, which the owner hands over in person (BR-860). Every session ends.
 */
export function MfaResetDialog({ member, onClose }: { member: AdminStaffMember; onClose: () => void }) {
  const { t } = useI18n();
  const e = useEconomyText();
  const [code, setCode] = useState<string | null>(null);
  const change = useOwnerChange({
    run: (body: ResetSecurityMfaRequest) =>
      peopleApi.security.resetMfa({ params: { userId: member.id }, body }),
    invalidate: STAFF_KEY,
    done: (result: SecurityMfaReset) => t('staffRoles.mfaDone', { n: result.revokedCount }),
  });
  const isStaff = member.roles.length > 0;
  if (code) {
    return (
      <Dialog
        open
        onClose={onClose}
        size="sm"
        title={t('staffRoles.codeTitle')}
        description={t('staffRoles.codeBody')}
        primaryAction={{ label: t('staffRoles.codeClose'), onClick: onClose }}
        testId="app-staff-mfa-code"
      >
        <p className="type-mono-md rounded-control bg-surface-2 p-4 text-center text-title-lg tracking-widest select-all">
          {code}
        </p>
      </Dialog>
    );
  }
  return (
    <>
      <ReasonDialog
        open
        onClose={onClose}
        title={t('staffRoles.mfaTitle', { name: member.displayName })}
        body={
          <span className="grid gap-3">
            <span>{t(isStaff ? 'staffRoles.mfaBodyStaff' : 'staffRoles.mfaBodyViewer')}</span>
            <Failure error={change.failure} />
          </span>
        }
        confirmLabel={t('staffRoles.mfaConfirm')}
        reasons={reasonOptions(e)}
        danger
        loading={change.mutation.isPending}
        onConfirm={({ code: reasonCode, text }) =>
          change.mutation.mutate(
            { reasonCode: reasonCode as ResetSecurityMfaRequest['reasonCode'], reasonText: text },
            {
              onSuccess: (result) => {
                if (result.oneTimeCode) setCode(result.oneTimeCode);
                else onClose();
              },
            },
          )
        }
      />
      {change.dialog}
    </>
  );
}
