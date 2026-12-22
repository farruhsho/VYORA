'use client';

import type {
  DeadLetterStatus,
  HealthStatus,
  RiskFlagStatus,
  SecuritySeverity,
  WebhookProcessingStatus,
} from '@platform/contracts';
import { useState, type ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Failure } from '@/features/economy/parts';
import type { SystemKey, SystemText } from './text';
import { useSystemText } from './useSystemText';

/** A value of the API in words; an unknown value (a newer API) stays as it is. */
export const word = (s: SystemText, prefix: string, value: string): string => {
  const key = `${prefix}${value}`;
  return s.has(key) ? s(key as SystemKey) : value;
};

export const SEVERITY_VARIANT: Record<SecuritySeverity, BadgeVariant> = {
  INFO: 'neutral',
  WARNING: 'warning',
  HIGH: 'danger',
  CRITICAL: 'danger',
};
export const FLAG_VARIANT: Record<RiskFlagStatus, BadgeVariant> = {
  OPEN: 'warning',
  CONFIRMED: 'danger',
  CLEARED: 'success',
};
export const WEBHOOK_VARIANT: Record<WebhookProcessingStatus, BadgeVariant> = {
  RECEIVED: 'neutral',
  PROCESSING: 'info',
  PROCESSED: 'success',
  IGNORED: 'neutral',
  FAILED: 'warning',
  DEAD: 'danger',
};
export const HEALTH_VARIANT: Record<HealthStatus, BadgeVariant> = {
  OK: 'success',
  DEGRADED: 'warning',
  DOWN: 'danger',
  UNKNOWN: 'neutral',
  AWAITING_CONFIGURATION: 'neutral',
};
export const DEAD_VARIANT: Record<DeadLetterStatus, BadgeVariant> = {
  OPEN: 'warning',
  REPLAYED: 'success',
  DISCARDED: 'neutral',
};

export function SeverityBadge({ value }: { value: SecuritySeverity }) {
  const s = useSystemText();
  return <Badge variant={SEVERITY_VARIANT[value]} label={word(s, 'severity_', value)} />;
}

/** `8f2c1a9e…` for a long id: the full one is in the title and in the detail. */
export const shortId = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}…` : id);

/** Label and value rows of a detail sheet. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(10rem,auto)_1fr]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-label-md text-fg-muted">{label}</dt>
          <dd className="min-w-0 text-body-md break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Asks for the note a staff action needs (at least 10 characters, into the audit log) and shows the refusal of the
 * server in place. Nothing is sent before the note is long enough.
 */
export function NoteDialog({
  title,
  body,
  label,
  helper,
  confirmLabel,
  danger,
  loading,
  error,
  explain,
  onConfirm,
  onClose,
  children,
  extraReady = true,
  testId,
}: {
  title: string;
  body: ReactNode;
  label: string;
  helper: string;
  confirmLabel: string;
  danger?: boolean;
  loading: boolean;
  error: unknown;
  explain?: Readonly<Record<string, string>>;
  onConfirm: (note: string) => void;
  onClose: () => void;
  children?: ReactNode;
  extraReady?: boolean;
  testId?: string;
}) {
  const s = useSystemText();
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const ready = note.trim().length >= 10;
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!loading}
      title={title}
      description={body}
      secondaryAction={{ label: s('cancel'), onClick: onClose, disabled: loading }}
      primaryAction={{
        label: confirmLabel,
        variant: danger ? 'danger' : 'primary',
        loading,
        disabled: !extraReady,
        onClick: () => {
          setChecked(true);
          if (ready && extraReady) onConfirm(note.trim());
        },
      }}
      testId={testId ?? 'app-system-note-dialog'}
    >
      <div className="grid gap-4">
        {children}
        <FormField
          label={label}
          required
          helper={helper}
          error={checked && !ready ? helper : undefined}
          counter={{ current: note.length, max: 1000 }}
        >
          <Input multiline value={note} onChange={setNote} maxLength={1000} />
        </FormField>
        <Failure error={error} explain={explain} />
      </div>
    </Dialog>
  );
}
