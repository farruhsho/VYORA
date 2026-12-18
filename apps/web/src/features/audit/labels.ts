import type { AdminAuditRecord } from '@platform/contracts';
import type { BadgeVariant } from '@/components/ui/Badge';
import type { EconomyText } from '@/features/economy/text';

export type AuditResult = AdminAuditRecord['result'];

export const RESULT: Record<
  AuditResult,
  { variant: BadgeVariant; text: 'staff.success' | 'staff.denied' | 'staff.failed' }
> = {
  SUCCESS: { variant: 'success', text: 'staff.success' },
  DENIED: { variant: 'warning', text: 'staff.denied' },
  FAILED: { variant: 'danger', text: 'staff.failed' },
};

export const isResult = (value: string): value is AuditResult => value in RESULT;

/** `Other: Fewer ads in the launch week`. A code without words of its own stays as it is. */
export function reasonLine(
  e: EconomyText,
  { reasonCode, reasonText }: Pick<AdminAuditRecord, 'reasonCode' | 'reasonText'>,
): string {
  const key = `reason_${reasonCode}`;
  const code = reasonCode && e.has(key) ? e(key) : reasonCode;
  return [code, reasonText].filter(Boolean).join(': ');
}
