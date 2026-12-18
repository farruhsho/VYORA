'use client';

import type { AdminReasonCode, IntegrationStatus } from '@platform/contracts';
import { AdminReasonCodeSchema } from '@platform/contracts/dist/generated/enums';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import type { SelectOption } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { ApiError, describeError } from '@/lib/api/errors';
import type { EconomyText } from './text';
import { useEconomyText } from './useEconomyText';

/**
 * A change of the owner: asks for a fresh confirmation when the API wants one and repeats the same call, then reloads
 * what it changed (`invalidate`, and `also` where the same rows are shown, such as the products inside the plans).
 * `dialog` must be rendered.
 */
export function useOwnerChange<A, R>({
  run,
  invalidate,
  also,
  done,
}: {
  run: (args: A) => Promise<R>;
  invalidate: QueryKey;
  also?: QueryKey;
  done?: (result: R, args: A) => string | undefined;
}) {
  const { confirmed, dialog } = useReauth();
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (args: A) => confirmed(() => run(args)),
    onSuccess: async (result, args) => {
      await Promise.all(
        [invalidate, ...(also ? [also] : [])].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
      const message = done?.(result, args);
      if (message) toast.show({ message, variant: 'success' });
    },
  });
  return { mutation, dialog, failure: visibleError(mutation.error) };
}

/**
 * The refusal of the last attempt in words; nothing after a cancelled confirmation. `explain` replaces the general text
 * of a code where this screen knows what the owner has to do.
 */
export function Failure({ error, explain }: { error: unknown; explain?: Readonly<Record<string, string>> }) {
  const { t } = useI18n();
  if (error === null || error === undefined) return null;
  const own = error instanceof ApiError && explain ? explain[error.code] : undefined;
  return <Banner variant="danger" body={own ?? describeError(t, error).message} />;
}

export const reasonOptions = (e: EconomyText): SelectOption[] =>
  AdminReasonCodeSchema.options.map((value: AdminReasonCode) => ({ value, label: e(`reason_${value}`) }));

const STATUS: Record<IntegrationStatus, BadgeVariant> = {
  AWAITING_CONFIGURATION: 'neutral',
  SANDBOX: 'info',
  ACTIVE: 'success',
  DISABLED: 'warning',
  ERROR: 'danger',
};

/** Connected, test mode, awaiting configuration, switched off or failing. */
export function StatusBadge({ status }: { status: IntegrationStatus }) {
  const e = useEconomyText();
  return <Badge variant={STATUS[status]} label={e(`status_${status}`)} />;
}

/** A titled group of a screen: one heading, an optional line under it and an action on the right. */
export function Section({
  id,
  title,
  body,
  action,
  children,
}: {
  id: string;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-3" data-testid={`app-section-${id}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="type-title-md">
            {title}
          </h2>
          {body && <p className="mt-1 max-w-reading text-body-sm text-fg-muted">{body}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
