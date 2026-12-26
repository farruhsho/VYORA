'use client';

import type { AdminSuspendUserRequest } from '@platform/contracts';
import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { reasonOptions } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';

type Duration = AdminSuspendUserRequest['duration'];
const DURATIONS: readonly Duration[] = ['DAYS_7', 'DAYS_30', 'INDEFINITE'];
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 500;
const REASON_MIN = 10;
const REASON_MAX = 1000;

/**
 * Suspension with what the person reads (the message) and what colleagues read (reason code and explanation for the
 * audit log). The button works only when every field is filled as the API wants it.
 */
export function SuspendDialog({
  name,
  onClose,
  onConfirm,
  loading,
  failure,
}: {
  name: string;
  onClose: () => void;
  onConfirm: (body: AdminSuspendUserRequest) => void;
  loading: boolean;
  failure?: React.ReactNode;
}) {
  const { t } = useI18n();
  const e = useEconomyText();
  const [duration, setDuration] = useState<Duration>('DAYS_7');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const ready =
    message.trim().length >= MESSAGE_MIN && code !== '' && text.trim().length >= REASON_MIN;
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!loading}
      title={t('people.suspendTitle', { name })}
      description={t('people.suspendBody')}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: loading }}
      primaryAction={{
        label: t('people.actionSuspend'),
        variant: 'danger',
        disabled: !ready,
        loading,
        onClick: () =>
          onConfirm({
            duration,
            userMessage: message.trim(),
            reasonCode: code as AdminSuspendUserRequest['reasonCode'],
            reasonText: text.trim(),
          }),
      }}
      testId="app-people-suspend"
    >
      <div className="grid gap-4">
        <FormField label={t('people.duration')} required>
          <Select
            value={duration}
            onChange={(next) => setDuration(next as Duration)}
            options={DURATIONS.map((value) => ({ value, label: t(`people.duration_${value}`) }))}
          />
        </FormField>
        <FormField
          label={t('people.userMessage')}
          required
          helper={t('people.userMessageHelper', { min: MESSAGE_MIN, max: MESSAGE_MAX })}
          counter={{ current: message.length, max: MESSAGE_MAX }}
        >
          <Input multiline value={message} onChange={setMessage} maxLength={MESSAGE_MAX} />
        </FormField>
        <FormField label={t('people.reasonCode')} required>
          <Select options={reasonOptions(e)} value={code} onChange={setCode} placeholder={t('people.reasonCode')} />
        </FormField>
        <FormField
          label={t('people.reasonText')}
          required
          helper={t('people.reasonHelper', { n: REASON_MIN })}
          counter={{ current: text.length, max: REASON_MAX }}
        >
          <Input multiline value={text} onChange={setText} maxLength={REASON_MAX} />
        </FormField>
        {failure}
      </div>
    </Dialog>
  );
}

export interface ReasonBody {
  reasonCode: AdminSuspendUserRequest['reasonCode'];
  reasonText: string;
}

/**
 * Restore, erase or mark as test: a reason code and an explanation for the audit log, an optional name to type for
 * what cannot be undone, and the refusal of the API inside the dialog, where the person still is.
 */
export function ReasonActionDialog({
  title,
  body,
  confirmLabel,
  danger,
  typeToConfirm,
  onClose,
  onConfirm,
  loading,
  failure,
  testId,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  typeToConfirm?: string;
  onClose: () => void;
  onConfirm: (body: ReasonBody) => void;
  loading: boolean;
  failure?: React.ReactNode;
  testId: string;
}) {
  const { t } = useI18n();
  const e = useEconomyText();
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const [typed, setTyped] = useState('');
  const ready =
    code !== '' &&
    text.trim().length >= REASON_MIN &&
    (typeToConfirm === undefined || typed.trim() === typeToConfirm.trim());
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!loading}
      title={title}
      description={body}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: loading }}
      primaryAction={{
        label: confirmLabel,
        variant: danger ? 'danger' : 'primary',
        disabled: !ready,
        loading,
        onClick: () =>
          onConfirm({ reasonCode: code as ReasonBody['reasonCode'], reasonText: text.trim() }),
      }}
      testId={testId}
    >
      <div className="grid gap-4">
        <FormField label={t('people.reasonCode')} required>
          <Select options={reasonOptions(e)} value={code} onChange={setCode} placeholder={t('people.reasonCode')} />
        </FormField>
        <FormField
          label={t('people.reasonText')}
          required
          helper={t('people.reasonHelper', { n: REASON_MIN })}
          counter={{ current: text.length, max: REASON_MAX }}
        >
          <Input multiline value={text} onChange={setText} maxLength={REASON_MAX} />
        </FormField>
        {typeToConfirm !== undefined && (
          <FormField label={t('people.markTestType')} required helper={typeToConfirm}>
            <Input value={typed} onChange={setTyped} />
          </FormField>
        )}
        {failure}
      </div>
    </Dialog>
  );
}
